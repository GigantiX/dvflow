-- Sistem 2 Tipe Follow-Up (`Welcome`, `Paid`, & `FU-1`–`FU-4` Terjadwal) + perbaikan `on conflict` trigger antrean.
--
-- 100% aman untuk shared-DB bersama `dvflow.pages.dev` lama:
--   * tabel `follow_up_auto_rules` hanya dipakai `divination` (0 baris pada DB produksi saat migrasi);
--   * trigger `orders_enqueue_follow_up()` tetap mempertahankan `exception when others` fail-safe;
--   * RLS dan grants pada `follow_up_auto_rules` tetap tertutup untuk `anon` & `authenticated`.
create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 114 $$;

-- ---------------------------------------------------------------------------
-- 1. Perluas `follow_up_auto_rules` untuk 2 tipe (Otomatis Instan vs Terjadwal Jam/Hari)
-- ---------------------------------------------------------------------------
alter table public.follow_up_auto_rules
  add column if not exists schedule_mode text not null default 'instant',
  add column if not exists schedule_value integer not null default 0,
  add column if not exists send_time time;

-- Pastikan kompatibilitas bila ada baris lama sebelum memasang constraint ketat.
update public.follow_up_auto_rules
   set trigger_status = case
         when slot = 1 then 'Pending'
         when slot = 2 then 'Paid'
         else trigger_status
       end,
       schedule_mode = case
         when slot in (1, 2) then 'instant'
         when delay_minutes >= 2880 then 'days'
         else 'hours'
       end,
       schedule_value = case
         when slot in (1, 2) then 0
         when delay_minutes >= 2880 then greatest(2, least(30, round(delay_minutes::numeric / 1440)::integer))
         else greatest(1, least(47, greatest(1, round(delay_minutes::numeric / 60)::integer)))
       end,
       send_time = case
         when slot in (1, 2) then null
         when delay_minutes >= 2880 then coalesce(send_time, time '09:00')
         else null
       end;

alter table public.follow_up_auto_rules
  drop constraint if exists fu_auto_rules_delay_check,
  add constraint fu_auto_rules_delay_check check (delay_minutes between 0 and 43200);

alter table public.follow_up_auto_rules
  drop constraint if exists fu_auto_rules_unique,
  add constraint fu_auto_rules_unique unique (product_code, slot);

alter table public.follow_up_auto_rules
  drop constraint if exists fu_auto_rules_schedule_mode_check,
  add constraint fu_auto_rules_schedule_mode_check check (schedule_mode in ('instant', 'hours', 'days'));

alter table public.follow_up_auto_rules
  drop constraint if exists fu_auto_rules_slot_schedule_check,
  add constraint fu_auto_rules_slot_schedule_check check (
    (slot = 1 and trigger_status = 'Pending' and schedule_mode = 'instant' and schedule_value = 0 and send_time is null) or
    (slot = 2 and trigger_status = 'Paid' and schedule_mode = 'instant' and schedule_value = 0 and send_time is null) or
    (slot between 3 and 6 and schedule_mode = 'hours' and schedule_value between 1 and 47 and send_time is null) or
    (slot between 3 and 6 and schedule_mode = 'days' and schedule_value between 2 and 30 and send_time is not null)
  );

-- ---------------------------------------------------------------------------
-- 2. Perbarui Trigger `orders_enqueue_follow_up()`
--    * Fix klausa `on conflict` agar cocok dengan partial unique index `fu_queue_active_dedupe_idx` (migrasi 113)
--    * Dukung jadwal `instant`, `hours` (1–47 jam), dan `days` (H+2..H+30 @ jam WIB)
--    * Prioritas: Paid instan (#10) > Welcome instan (#20) > FU Terjadwal (#30)
-- ---------------------------------------------------------------------------
create or replace function public.orders_enqueue_follow_up()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_norm_prod text;
  v_rule record;
  v_priority smallint;
  v_source text;
  v_scheduled_at timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if NEW.product_code is null or btrim(NEW.product_code) = '' then
    return NEW;
  end if;

  v_norm_prod := public.normalize_code(NEW.product_code);

  -- Jika order sudah Paid / Cancelled / Refund, batalkan seluruh antrean Pending (Welcome & FU Reminder) yang belum terkirim.
  if NEW.app_status in ('Paid', 'Cancelled', 'Refund') then
    update public.follow_up_queue
       set status = 'cancelled',
           last_error = 'Dibatalkan otomatis karena status order berubah menjadi ' || NEW.app_status,
           updated_at = v_now
     where order_id = NEW.order_id
       and status = 'queued'
       and expected_order_status = 'Pending';
  end if;

  -- Enqueue otomatis hanya untuk order baru masuk (Pending/Paid) atau transisi status ke Pending/Paid.
  if (
    (TG_OP = 'INSERT' and NEW.app_status in ('Pending', 'Paid')) or
    (TG_OP = 'UPDATE' and OLD.app_status is distinct from NEW.app_status and NEW.app_status in ('Pending', 'Paid'))
  ) then
    v_source := case when NEW.app_status = 'Paid' then 'auto_paid' else 'auto_pending' end;

    for v_rule in
      select slot, schedule_mode, schedule_value, send_time, delay_minutes
        from public.follow_up_auto_rules
       where public.normalize_code(product_code) = v_norm_prod
         and trigger_status = NEW.app_status
         and is_active = true
       order by slot asc
    loop
      -- Hindari kirim ulang slot yang sudah pernah terkirim untuk order ini.
      if exists (
        select 1 from public.follow_up_queue
         where order_id = NEW.order_id and slot = v_rule.slot and status = 'sent'
      ) then
        continue;
      end if;

      v_priority := case
        when v_rule.slot = 2 and NEW.app_status = 'Paid' then 10
        when v_rule.slot = 1 and NEW.app_status = 'Pending' then 20
        else 30
      end;

      v_scheduled_at := case
        when v_rule.schedule_mode = 'instant' then v_now
        when v_rule.schedule_mode = 'hours' then v_now + make_interval(hours => v_rule.schedule_value)
        when v_rule.schedule_mode = 'days' then
          (((v_now at time zone 'Asia/Jakarta')::date + v_rule.schedule_value)
            + coalesce(v_rule.send_time, time '09:00')) at time zone 'Asia/Jakarta'
        else v_now + make_interval(mins => coalesce(v_rule.delay_minutes, 0))
      end;

      insert into public.follow_up_queue (
        product_code,
        order_id,
        slot,
        priority,
        trigger_source,
        expected_order_status,
        status,
        scheduled_at,
        created_by_name
      )
      values (
        NEW.product_code,
        NEW.order_id,
        v_rule.slot,
        v_priority,
        v_source,
        NEW.app_status,
        'queued',
        v_scheduled_at,
        case when v_rule.slot in (1, 2) then 'Auto-Trigger' else 'FU Terjadwal' end
      )
      on conflict (order_id, slot) where slot between 1 and 6 and status in ('queued', 'processing') do nothing;
    end loop;
  end if;

  return NEW;
exception
  when others then
    -- Fail-safe mutlak: tidak boleh pernah menggagalkan transaksi `orders` di `dvflow.pages.dev` maupun `divination`.
    return NEW;
end;
$$;
