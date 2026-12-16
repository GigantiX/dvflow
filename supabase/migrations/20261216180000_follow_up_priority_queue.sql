-- 20261216180000_follow_up_priority_queue.sql
--
-- Tahap 2 Integrasi Fonnte Follow-Up:
--   1. Priority Queue spesifik per produk (`follow_up_queue`) dengan 3 prioritas:
--      10 = Perubahan status Paid (VIP — langsung menyalip ke urutan #1),
--      20 = Order Pending baru,
--      30 = Pengiriman FU Massal (Bulk) / Manual.
--   2. Pengaturan jeda manusiawi per produk (`follow_up_queue_settings`: default 15-25 detik acak + Jeda/Lanjutkan).
--   3. Aturan Auto-Trigger per produk × status (`follow_up_auto_rules`, default semua OFF sampai diaktifkan).
--   4. Trigger fail-safe pada `public.orders` agar perubahan status (termasuk dari webhook `dvflow` lama di shared DB)
--      langsung masuk antrean `divination` tanpa pernah menghambat/menggagalkan transaksi `dvflow`.
--   5. RPC atomik `claim_next_follow_up_job` (`FOR UPDATE SKIP LOCKED`) untuk re-claim 1 pesan prioritas tertinggi.
-- 100% additive (`schema_version` 106 -> 107).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 107 $$;

-- ---------------------------------------------------------------------------
-- 1. Pengaturan Antrean & Jeda Manusiawi per Produk
-- ---------------------------------------------------------------------------
create table public.follow_up_queue_settings (
  product_code text primary key,
  min_delay_seconds integer not null default 15,
  max_delay_seconds integer not null default 25,
  is_paused boolean not null default false,
  next_allowed_at timestamptz,
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint fu_queue_settings_product_not_blank check (btrim(product_code) <> ''),
  constraint fu_queue_settings_min_delay_check check (min_delay_seconds between 3 and 300),
  constraint fu_queue_settings_max_delay_check check (max_delay_seconds between 3 and 600 and max_delay_seconds >= min_delay_seconds)
);

create index fu_queue_settings_updated_by_idx
  on public.follow_up_queue_settings (updated_by)
  where updated_by is not null;

create trigger follow_up_queue_settings_set_updated_at
  before update on public.follow_up_queue_settings
  for each row execute function public.set_updated_at();

alter table public.follow_up_queue_settings enable row level security;
revoke all on table public.follow_up_queue_settings from public, anon, authenticated;
grant all on table public.follow_up_queue_settings to service_role;

-- ---------------------------------------------------------------------------
-- 2. Aturan Auto-Trigger per Produk × Status Order × Slot (F1-F6)
-- ---------------------------------------------------------------------------
create table public.follow_up_auto_rules (
  id uuid primary key default gen_random_uuid(),
  product_code text not null,
  trigger_status text not null,
  slot smallint not null,
  delay_minutes integer not null default 0,
  is_active boolean not null default false,
  cancel_on_paid boolean not null default true,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fu_auto_rules_product_not_blank check (btrim(product_code) <> ''),
  constraint fu_auto_rules_status_check check (trigger_status in ('Pending', 'Paid')),
  constraint fu_auto_rules_slot_check check (slot between 1 and 6),
  constraint fu_auto_rules_delay_check check (delay_minutes between 0 and 10080),
  constraint fu_auto_rules_unique unique (product_code, trigger_status, slot)
);

create index fu_auto_rules_active_lookup_idx
  on public.follow_up_auto_rules (product_code, trigger_status)
  where is_active = true;

create index fu_auto_rules_updated_by_idx
  on public.follow_up_auto_rules (updated_by)
  where updated_by is not null;

create trigger follow_up_auto_rules_set_updated_at
  before update on public.follow_up_auto_rules
  for each row execute function public.set_updated_at();

alter table public.follow_up_auto_rules enable row level security;
revoke all on table public.follow_up_auto_rules from public, anon, authenticated;
grant all on table public.follow_up_auto_rules to service_role;

-- ---------------------------------------------------------------------------
-- 3. Antrean Follow-Up Spesifik per Produk (`follow_up_queue`)
-- ---------------------------------------------------------------------------
create table public.follow_up_queue (
  id uuid primary key default gen_random_uuid(),
  product_code text not null,
  order_id text not null references public.orders (order_id) on delete cascade,
  slot smallint not null,
  priority smallint not null default 30,
  trigger_source text not null default 'bulk',
  expected_order_status text,
  custom_message text,
  status text not null default 'queued',
  scheduled_at timestamptz not null default now(),
  attempts smallint not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  device_id uuid references public.wa_fu_devices (id) on delete set null,
  fonnte_message_id text,
  last_error text,
  created_by uuid references public.users (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fu_queue_product_not_blank check (btrim(product_code) <> ''),
  constraint fu_queue_slot_check check (slot between 1 and 6),
  constraint fu_queue_priority_check check (priority in (10, 20, 30)),
  constraint fu_queue_trigger_source_check check (trigger_source in ('auto_paid', 'auto_pending', 'bulk', 'manual')),
  constraint fu_queue_expected_status_check check (expected_order_status is null or expected_order_status in ('Pending', 'Paid')),
  constraint fu_queue_status_check check (status in ('queued', 'processing', 'sent', 'failed', 'cancelled'))
);

create index fu_queue_claim_idx
  on public.follow_up_queue (product_code, priority asc, scheduled_at asc, created_at asc)
  where status = 'queued';

create unique index fu_queue_active_dedupe_idx
  on public.follow_up_queue (order_id, slot)
  where status in ('queued', 'processing');

create index fu_queue_order_idx
  on public.follow_up_queue (order_id, created_at desc);

create index fu_queue_product_status_idx
  on public.follow_up_queue (product_code, status, created_at desc);

create index fu_queue_device_idx
  on public.follow_up_queue (device_id)
  where device_id is not null;

create index fu_queue_created_by_idx
  on public.follow_up_queue (created_by)
  where created_by is not null;

create trigger follow_up_queue_set_updated_at
  before update on public.follow_up_queue
  for each row execute function public.set_updated_at();

alter table public.follow_up_queue enable row level security;
revoke all on table public.follow_up_queue from public, anon, authenticated;
grant all on table public.follow_up_queue to service_role;

-- ---------------------------------------------------------------------------
-- 4. RPC Atomik Klaim 1 Pesan Prioritas Tertinggi per Produk
-- ---------------------------------------------------------------------------
create or replace function public.claim_next_follow_up_job(
  p_product_code text,
  p_now timestamptz default now()
)
returns setof public.follow_up_queue
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_norm text := public.normalize_code(p_product_code);
  v_paused boolean := false;
  v_next_allowed timestamptz := null;
  v_job_id uuid;
begin
  if v_norm = '' then
    return;
  end if;

  select s.is_paused, s.next_allowed_at
    into v_paused, v_next_allowed
    from public.follow_up_queue_settings s
   where public.normalize_code(s.product_code) = v_norm
   limit 1;

  if coalesce(v_paused, false) then
    return;
  end if;
  if v_next_allowed is not null and v_next_allowed > p_now then
    return;
  end if;

  -- Pulihkan job yang macet > 3 menit pada status processing (anti-stale lock).
  update public.follow_up_queue
     set status = 'queued',
         claimed_at = null,
         updated_at = p_now
   where public.normalize_code(product_code) = v_norm
     and status = 'processing'
     and claimed_at < (p_now - interval '3 minutes');

  select q.id
    into v_job_id
    from public.follow_up_queue q
   where public.normalize_code(q.product_code) = v_norm
     and q.status = 'queued'
     and q.scheduled_at <= p_now
   order by q.priority asc, q.scheduled_at asc, q.created_at asc
   for update skip locked
   limit 1;

  if v_job_id is null then
    return;
  end if;

  return query
  update public.follow_up_queue
     set status = 'processing',
         claimed_at = p_now,
         attempts = attempts + 1,
         updated_at = p_now
   where id = v_job_id
   returning *;
end;
$$;

revoke all on function public.claim_next_follow_up_job(text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_next_follow_up_job(text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Trigger Fail-Safe pada `public.orders` (Perubahan Status -> Priority Queue)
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
  v_now timestamptz := clock_timestamp();
begin
  if NEW.product_code is null or btrim(NEW.product_code) = '' then
    return NEW;
  end if;

  v_norm_prod := public.normalize_code(NEW.product_code);

  -- Jika order sudah Paid / Cancelled / Refund, batalkan antrean FU Pending yang belum terkirim.
  if NEW.app_status in ('Paid', 'Cancelled', 'Refund') then
    update public.follow_up_queue
       set status = 'cancelled',
           last_error = 'Dibatalkan otomatis karena status order berubah menjadi ' || NEW.app_status,
           updated_at = v_now
     where order_id = NEW.order_id
       and status = 'queued'
       and expected_order_status = 'Pending';
  end if;

  -- Enqueue otomatis hanya saat order baru masuk (Pending/Paid) atau transisi status ke Pending/Paid.
  if (
    (TG_OP = 'INSERT' and NEW.app_status in ('Pending', 'Paid')) or
    (TG_OP = 'UPDATE' and OLD.app_status is distinct from NEW.app_status and NEW.app_status in ('Pending', 'Paid'))
  ) then
    v_priority := case when NEW.app_status = 'Paid' then 10 else 20 end;
    v_source := case when NEW.app_status = 'Paid' then 'auto_paid' else 'auto_pending' end;

    for v_rule in
      select slot, delay_minutes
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
        v_now + make_interval(mins => v_rule.delay_minutes),
        'Auto-Trigger'
      )
      on conflict (order_id, slot) where status in ('queued', 'processing') do nothing;
    end loop;
  end if;

  return NEW;
exception
  when others then
    -- Fail-safe mutlak: tidak boleh pernah menggagalkan transaksi `orders` di `dvflow.pages.dev` maupun `divination`.
    return NEW;
end;
$$;

create trigger orders_enqueue_follow_up_trigger
  after insert or update of app_status on public.orders
  for each row execute function public.orders_enqueue_follow_up();

notify pgrst, 'reload schema';
