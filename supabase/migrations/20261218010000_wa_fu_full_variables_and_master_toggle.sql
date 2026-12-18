-- 20261218010000_wa_fu_full_variables_and_master_toggle.sql
--
-- Variabel penuh OrderOnline untuk Follow-Up WhatsApp (Fonnte), cache profil toko
-- OrderOnline (/v1/profile), kolom opsional batch & sesi pada event_calendar,
-- serta Master Switch global (`follow_up_master_enabled`, default 'false').
--
-- 100% additive & aman untuk shared-DB bersama `dvflow.pages.dev`:
--   * seluruh kolom baru bersifat nullable;
--   * `upsert_order_webhook` tetap menerima payload lama tanpa `paymentLinkUrl`/`checkoutMeta`;
--   * trigger `orders_enqueue_follow_up()` tetap fail-safe (`exception when others`).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 120 $$;

-- ---------------------------------------------------------------------------
-- 1. `public.orders` — metadata checkout OrderOnline & link e-payment
-- ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists checkout_meta jsonb,
  add column if not exists payment_link_url text;

-- ---------------------------------------------------------------------------
-- 2. `public.orderonline_connections` — cache 24 jam dari GET /v1/profile
-- ---------------------------------------------------------------------------
alter table public.orderonline_connections
  add column if not exists oo_username text,
  add column if not exists oo_bank_accounts jsonb,
  add column if not exists oo_profile_synced_at timestamptz;

-- ---------------------------------------------------------------------------
-- 3. `public.event_calendar` — kolom opsional `batch` & `session_code`
--    (selaras dengan constraint shared-DB `dvflow.pages.dev`)
-- ---------------------------------------------------------------------------
alter table public.event_calendar
  add column if not exists batch text,
  add column if not exists session_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.event_calendar'::regclass
       and conname = 'event_calendar_batch_check'
  ) then
    alter table public.event_calendar
      add constraint event_calendar_batch_check
      check (batch is null or (btrim(batch) <> '' and length(batch) <= 32));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.event_calendar'::regclass
       and conname = 'event_calendar_session_code_check'
  ) then
    alter table public.event_calendar
      add constraint event_calendar_session_code_check
      check (session_code is null or session_code ~ '^[A-Z0-9]{1,10}$');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. `public.app_settings` — izinkan & seed Master Toggle Auto-FU (default OFF)
-- ---------------------------------------------------------------------------
alter table public.app_settings
  drop constraint if exists app_settings_key_allowed,
  drop constraint if exists app_settings_key_not_blank;
alter table public.app_settings
  add constraint app_settings_key_allowed
    check (
      key like 'webinar_destination::%'
      or key like 'seminar_ticket::%'
      or key like 'fee_setting::%'
      or key = 'follow_up_master_enabled'
    ),
  add constraint app_settings_key_not_blank
    check (btrim(key) not in ('', 'webinar_destination::', 'seminar_ticket::', 'fee_setting::'));

insert into public.app_settings (key, value_text)
values ('follow_up_master_enabled', 'false')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 5. `public.upsert_order_webhook` — simpan `paymentLinkUrl` & `checkoutMeta` secara atomik
--    (100% kompatibel dengan payload lama `dvflow.pages.dev` yang tidak mengirim kedua field ini)
-- ---------------------------------------------------------------------------
create or replace function public.upsert_order_webhook(p_payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_catalog', 'pg_temp'
as $function$
declare
  v_order_id text;
  v_name text;
  v_phone text;
  v_email text;
  v_product_raw text;
  v_raw_status text;
  v_payment_method text;
  v_payment_provider text;
  v_payment_identifier text;
  v_payment_link_url text;
  v_checkout_meta jsonb;
  v_gross numeric(18, 2);
  v_quantity integer;
  v_source_created_at timestamptz;
  v_source_updated_at timestamptz;
  v_app_status text;
  v_provider_status text;
  v_parse jsonb;

  v_existing public.orders;
  v_inserted boolean := false;
  v_action text;

  v_identifier_normalized text;
  v_effective_identifier text;
  v_rule_id uuid;
  v_rule_name text;
  v_rule_type text;
  v_rule_value numeric(18, 4);
  v_has_rule boolean;

  v_recalculate boolean;
  v_tax numeric(18, 2);
  v_net numeric(18, 2);
  v_tax_status text;
  v_snap_id uuid;
  v_snap_name text;
  v_snap_type text;
  v_snap_value numeric(18, 4);
  v_rule_flat numeric(18, 4);
  v_snap_flat numeric(18, 4);
  v_mapping_kept boolean := false;
  v_paid_at timestamptz;

  v_rule_platform boolean;
  v_rule_etax_type text;
  v_rule_etax_value numeric(18, 4);
  v_etax numeric(18, 2);
  v_pf numeric(18, 2);
  v_pf_pct numeric(9, 4);
  v_snap_etax_type text;
  v_snap_etax_value numeric(18, 4);
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  v_order_id := nullif(btrim(p_payload ->> 'orderId'), '');
  v_raw_status := nullif(btrim(p_payload ->> 'rawStatus'), '');
  v_app_status := nullif(btrim(p_payload ->> 'appStatus'), '');

  if v_order_id is null or v_raw_status is null or v_app_status is null then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;
  if length(v_order_id) > 64 or length(v_raw_status) > 32 then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;
  if v_app_status not in ('Pending', 'Paid', 'Cancelled') then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;
  v_provider_status := v_app_status;

  if p_payload ->> 'grossAmount' is null then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;
  begin
    v_gross := round((p_payload ->> 'grossAmount')::numeric, 2);
  exception
    when others then
      raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end;
  if v_gross is null or v_gross < 0 or v_gross > 9999999999999999.99 then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  if jsonb_typeof(p_payload -> 'quantity') = 'number' then
    begin
      v_quantity := (p_payload ->> 'quantity')::integer;
    exception
      when others then
        raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
    end;
    if (p_payload ->> 'quantity')::numeric <> v_quantity or v_quantity < 1 or v_quantity > 10000 then
      raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
    end if;
  elsif coalesce(jsonb_typeof(p_payload -> 'quantity'), 'null') <> 'null' then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  v_name := nullif(btrim(p_payload ->> 'customerName'), '');
  v_phone := nullif(btrim(p_payload ->> 'phone'), '');
  v_email := nullif(btrim(p_payload ->> 'email'), '');
  v_product_raw := nullif(btrim(p_payload ->> 'productRaw'), '');
  v_payment_method := nullif(btrim(p_payload ->> 'paymentMethod'), '');
  v_payment_provider := nullif(btrim(p_payload ->> 'paymentProvider'), '');
  v_payment_identifier := nullif(btrim(p_payload ->> 'paymentIdentifier'), '');
  v_payment_link_url := nullif(btrim(p_payload ->> 'paymentLinkUrl'), '');
  if v_payment_link_url is not null and length(v_payment_link_url) > 1000 then
    v_payment_link_url := null;
  end if;
  v_checkout_meta := case when jsonb_typeof(p_payload -> 'checkoutMeta') = 'object' then p_payload -> 'checkoutMeta' else null end;

  if length(coalesce(v_name, '')) > 200
     or length(coalesce(v_phone, '')) > 32
     or length(coalesce(v_email, '')) > 200
     or length(coalesce(v_product_raw, '')) > 200
     or length(coalesce(v_payment_method, '')) > 100
     or length(coalesce(v_payment_provider, '')) > 100
     or length(coalesce(v_payment_identifier, '')) > 200 then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  begin
    v_source_created_at := nullif(btrim(p_payload ->> 'sourceCreatedAt'), '')::timestamptz;
    v_source_updated_at := nullif(btrim(p_payload ->> 'sourceUpdatedAt'), '')::timestamptz;
  exception
    when others then
      raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end;

  v_parse := case when jsonb_typeof(p_payload -> 'parse') = 'object' then p_payload -> 'parse' else null end;
  if v_product_raw is not null and v_parse is null then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  insert into public.orders (order_id, app_status, gross_amount, product_parse_status)
  values (v_order_id, v_app_status, v_gross, 'invalid')
  on conflict (order_id) do nothing
  returning true into v_inserted;
  v_inserted := coalesce(v_inserted, false);

  select * into v_existing from public.orders where order_id = v_order_id for update;

  if v_existing.source = 'ots' then
    raise exception using errcode = 'DF014', message = 'INVALID_PAYLOAD';
  end if;

  if v_existing.app_status = 'Refund' then
    v_app_status := 'Refund';
    update public.order_refunds
       set previous_status = v_provider_status
     where order_id = v_order_id and reverted_at is null;
  end if;

  if not v_inserted and v_parse is not null and coalesce(v_parse ->> 'status', '') <> 'valid'
     and v_existing.product_parse_status = 'valid'
     and lower(btrim(coalesce(v_product_raw, ''))) = lower(btrim(coalesce(v_existing.product_raw, ''))) then
    v_parse := null;
    v_mapping_kept := true;
  end if;
  v_action := case when v_inserted then 'inserted' else 'updated' end;

  v_identifier_normalized := public.normalize_payment_identifier(v_payment_identifier);
  v_effective_identifier := coalesce(v_identifier_normalized, v_existing.payment_identifier_normalized);

  select r.id, r.name, r.fee_type, r.fee_value, r.platform_fee_applies, r.epayment_tax_type, r.epayment_tax_value, r.fee_flat_value
    into v_rule_id, v_rule_name, v_rule_type, v_rule_value, v_rule_platform, v_rule_etax_type, v_rule_etax_value, v_rule_flat
    from public.payment_fee_rules r
   where r.active
     and r.identifier_normalized = v_effective_identifier
   limit 1;
  v_has_rule := found;

  v_recalculate :=
    v_inserted
    or (v_identifier_normalized is not null
        and v_identifier_normalized is distinct from v_existing.payment_identifier_normalized)
    or (v_gross is distinct from v_existing.gross_amount)
    or (v_existing.tax_mapping_status = 'unmapped' and v_has_rule)
    or (v_app_status = 'Paid' and v_existing.app_status is distinct from 'Paid');

  if v_recalculate then
    if v_has_rule then
      v_tax := public.calc_epayment_fee(v_gross, v_rule_type, v_rule_value, v_rule_flat);
      v_etax := public.calc_epayment_tax_amount(v_tax, v_rule_etax_type, v_rule_etax_value);
      v_pf_pct := case when v_rule_platform then public.platform_fee_percent() else null end;
      v_pf := case when v_rule_platform and v_provider_status = 'Paid' then round(v_gross * v_pf_pct / 100, 2) else 0 end;
      v_net := round(v_gross - v_tax - v_etax - v_pf, 2);
      v_snap_etax_type := v_rule_etax_type;
      v_snap_etax_value := v_rule_etax_value;
      v_tax_status := 'mapped';
      v_snap_id := v_rule_id;
      v_snap_name := v_rule_name;
      v_snap_type := v_rule_type;
      v_snap_value := v_rule_value;
      v_snap_flat := v_rule_flat;
    else
      v_tax := 0;
      v_etax := 0;
      v_pf := 0;
      v_pf_pct := null;
      v_snap_etax_type := null;
      v_snap_etax_value := null;
      v_net := v_gross;
      v_tax_status := 'unmapped';
      v_snap_id := null;
      v_snap_name := null;
      v_snap_type := null;
      v_snap_value := null;
      v_snap_flat := null;
    end if;
  else
    v_tax := v_existing.tax_amount;
    v_etax := v_existing.epayment_tax_amount;
    v_pf := v_existing.platform_fee_amount;
    v_pf_pct := v_existing.platform_fee_percent_snapshot;
    v_snap_etax_type := v_existing.epayment_tax_type_snapshot;
    v_snap_etax_value := v_existing.epayment_tax_value_snapshot;
    v_net := v_existing.net_amount;
    v_tax_status := v_existing.tax_mapping_status;
    v_snap_id := v_existing.fee_rule_id;
    v_snap_name := v_existing.fee_rule_name_snapshot;
    v_snap_type := v_existing.fee_type_snapshot;
    v_snap_value := v_existing.fee_value_snapshot;
    v_snap_flat := v_existing.fee_flat_value_snapshot;
  end if;

  v_paid_at := v_existing.paid_at;
  if v_provider_status = 'Paid' and v_paid_at is null then
    v_paid_at := now();
  end if;

  -- `event_batch/event_session/event_city` SENGAJA tidak ada di SET (A58).
  update public.orders set
    name = coalesce(v_name, name),
    phone = coalesce(v_phone, phone),
    email = coalesce(v_email, email),
    product_raw = case when v_parse is not null then v_product_raw else product_raw end,
    product_parse_status = case
      when v_parse is null then product_parse_status
      when v_parse ->> 'status' = 'valid' then 'valid'
      else 'invalid'
    end,
    product_code = case when v_parse is null then product_code else nullif(btrim(v_parse ->> 'productCode'), '') end,
    product_name = case when v_parse is null then product_name else nullif(btrim(v_parse ->> 'productName'), '') end,
    advertiser_code = case when v_parse is null then advertiser_code else nullif(btrim(v_parse ->> 'advertiserCode'), '') end,
    advertiser_name = case when v_parse is null then advertiser_name else nullif(btrim(v_parse ->> 'advertiserName'), '') end,
    event_type = case when v_parse is null then event_type else nullif(btrim(v_parse ->> 'eventType'), '') end,
    batch = case when v_parse is null then batch else nullif(btrim(v_parse ->> 'batch'), '') end,
    session = case when v_parse is null then session else nullif(btrim(v_parse ->> 'session'), '') end,
    city = case when v_parse is null then city else nullif(btrim(v_parse ->> 'city'), '') end,
    raw_status = v_raw_status,
    app_status = v_app_status,
    payment_method = coalesce(v_payment_method, payment_method),
    payment_provider = coalesce(v_payment_provider, payment_provider),
    payment_identifier = coalesce(v_payment_identifier, payment_identifier),
    payment_identifier_normalized = coalesce(v_identifier_normalized, payment_identifier_normalized),
    payment_link_url = coalesce(v_payment_link_url, payment_link_url),
    checkout_meta = case
      when v_checkout_meta is null then checkout_meta
      when checkout_meta is null then v_checkout_meta
      else checkout_meta || v_checkout_meta
    end,
    gross_amount = v_gross,
    quantity = coalesce(v_quantity, quantity),
    tax_amount = v_tax,
    net_amount = v_net,
    tax_mapping_status = v_tax_status,
    fee_rule_id = v_snap_id,
    fee_rule_name_snapshot = v_snap_name,
    fee_type_snapshot = v_snap_type,
    fee_value_snapshot = v_snap_value,
    fee_flat_value_snapshot = v_snap_flat,
    epayment_tax_amount = v_etax,
    epayment_tax_type_snapshot = v_snap_etax_type,
    epayment_tax_value_snapshot = v_snap_etax_value,
    platform_fee_amount = v_pf,
    platform_fee_percent_snapshot = v_pf_pct,
    source_created_at = coalesce(v_source_created_at, source_created_at),
    source_updated_at = coalesce(v_source_updated_at, source_updated_at),
    paid_at = v_paid_at
  where order_id = v_order_id;

  return jsonb_build_object('order_id', v_order_id, 'action', v_action, 'mapping_kept', v_mapping_kept);
end;
$function$;

revoke all on function public.upsert_order_webhook(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_order_webhook(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Trigger `orders_enqueue_follow_up()` — hormati Master Switch global
--    * Selalu cancel antrean Pending bila status berubah Paid / Cancelled / Refund.
--    * Enqueue auto-FU baru HANYA bila `follow_up_master_enabled = 'true'`.
--    * Juga mendeteksi transisi `OLD.product_code IS NULL -> NEW.product_code IS NOT NULL`
--      (pola 2-langkah INSERT -> UPDATE milik `upsert_order_webhook`).
--    * Jadwal mengikuti persis settingan jam (`+X jam` / `H+X @ HH:MM WIB`) tanpa Quiet Hours.
-- ---------------------------------------------------------------------------
create or replace function public.orders_enqueue_follow_up()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_norm_prod text;
  v_master_enabled boolean := false;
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

  -- Selalu batalkan seluruh antrean Pending yang belum terkirim bila order sudah Paid / Cancelled / Refund
  -- (tetap berjalan walaupun Master Toggle sedang OFF).
  if NEW.app_status in ('Paid', 'Cancelled', 'Refund') then
    update public.follow_up_queue
       set status = 'cancelled',
           last_error = 'Dibatalkan otomatis karena status order berubah menjadi ' || NEW.app_status,
           updated_at = v_now
     where order_id = NEW.order_id
       and status = 'queued'
       and expected_order_status = 'Pending';
  end if;

  -- Master Switch: jika OFF (default), jangan enqueue auto-FU baru.
  select coalesce(
    (select value_text = 'true' from public.app_settings where key = 'follow_up_master_enabled'),
    false
  ) into v_master_enabled;

  if not v_master_enabled then
    return NEW;
  end if;

  -- Enqueue otomatis saat order baru masuk (Pending/Paid), transisi status ke Pending/Paid,
  -- atau saat `product_code` baru saja terisi (langkah UPDATE dari `upsert_order_webhook` / remap).
  if (
    (TG_OP = 'INSERT' and NEW.app_status in ('Pending', 'Paid')) or
    (TG_OP = 'UPDATE' and NEW.app_status in ('Pending', 'Paid') and (
      OLD.app_status is distinct from NEW.app_status or
      (OLD.product_code is null and NEW.product_code is not null)
    ))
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

drop trigger if exists orders_enqueue_follow_up_trigger on public.orders;
create trigger orders_enqueue_follow_up_trigger
  after insert or update of app_status, product_code on public.orders
  for each row execute function public.orders_enqueue_follow_up();

notify pgrst, 'reload schema';
