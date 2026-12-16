-- Normalisasi pencarian nomor WA (+62, 62, 08, spasi/strip) pada seluruh RPC pencarian Order.
--
-- Mayoritas nomor WA di public.orders tersimpan berawalan +62 (dari OrderOnline),
-- sementara sebagian kecil tersimpan dengan 08 / +08 / +8... (OTS & input manual).
-- Sebelumnya pencarian memakai `o.phone ilike '%...%'` mentah sehingga mengetik
-- 085... tidak menemukan +6285... (dan sebaliknya 6285... tidak menemukan 085...).
--
-- Pure additive & selaras 100% dengan definisi produksi terkini (termasuk kolom
-- provider & payment_link_url) agar aman dipakai bersama dvflow.pages.dev.

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 109 $$;

-- Guard idempoten agar repo lokal (bootstrap/pgTAP) memiliki kolom yang sudah ada di produksi.
alter table public.orders
  add column if not exists provider text not null default 'orderonline',
  add column if not exists payment_link_url text;

-- Normalisasi digit nomor telepon ke bentuk kanonik `62...` untuk nomor Indonesia.
-- Nomor luar negeri (mis. +65..., +60...) dibiarkan sesuai kode negaranya.
create or replace function public.normalize_phone_search(p_phone text) returns text
language sql immutable set search_path = pg_catalog as $$
  select case
    when d = '' then ''
    when d ~ '^620+[1-9]' then '62' || regexp_replace(substring(d from 3), '^0+', '')
    when d ~ '^0+[1-9]' then '62' || regexp_replace(d, '^0+', '')
    when d ~ '^8[0-9]{7,}$' then '62' || d
    else d
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) s
$$;

revoke all on function public.normalize_phone_search(text) from public, anon;
grant execute on function public.normalize_phone_search(text) to authenticated, service_role;

-- Mengubah teks pencarian nomor telepon (+62, 62, 08, spasi/strip) menjadi pola LIKE
-- kanonik terhadap normalize_phone_search(o.phone). Mengembalikan NULL bila input
-- mengandung huruf/wildcard (jaga K17) atau angka pendek non-HP seperti '01'/'392'.
create or replace function public.phone_search_pattern(p_search text) returns text
language sql immutable set search_path = pg_catalog as $$
  with cleaned as (
    select btrim(coalesce(p_search, '')) as raw
  ),
  digits as (
    select
      raw,
      regexp_replace(raw, '[^0-9]', '', 'g') as d
    from cleaned
    where raw <> '' and raw ~ '^[0-9+\-\s().]+$'
  )
  select case
    when d = '' then null
    when d ~ '^620+[1-9]' then '%' || '62' || regexp_replace(substring(d from 3), '^0+', '') || '%'
    when d ~ '^08' then '%' || '62' || substring(d from 2) || '%'
    when d ~ '^0+[1-9]' and length(d) >= 6 then '%' || '62' || regexp_replace(d, '^0+', '') || '%'
    when raw ~ '^\+' or d ~ '^62' or length(d) >= 4 then '%' || d || '%'
    else null
  end
  from digits
$$;

revoke all on function public.phone_search_pattern(text) from public, anon;
grant execute on function public.phone_search_pattern(text) to authenticated, service_role;

create index if not exists orders_phone_search_trgm_idx
  on public.orders
  using gin (public.normalize_phone_search(phone) gin_trgm_ops);

CREATE OR REPLACE FUNCTION public.orders_page(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_app_status text DEFAULT NULL::text, p_payment_method text DEFAULT NULL::text, p_sort text DEFAULT 'created_at'::text, p_sort_dir text DEFAULT 'desc'::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_filter text := $q$
      ($1::text is null or (
             o.order_id ilike $1::text
          or o.name      ilike $1::text
          or o.phone     ilike $1::text
          or ($12::text is not null and public.normalize_phone_search(o.phone) like $12::text)
          or o.product_raw ilike $1::text
          or o.product_name ilike $1::text
          or o.advertiser_name ilike $1::text
          or o.batch     ilike $1::text
          or o.session   ilike $1::text
          or o.city      ilike $1::text
      ))
      and ($2::date is null or coalesce(o.source_created_at, o.created_at) >= ($2::date::timestamp at time zone 'Asia/Jakarta'))
      and ($3::date is null or coalesce(o.source_created_at, o.created_at) < (($3::date + 1)::timestamp at time zone 'Asia/Jakarta'))
      and ($4::text is null or o.product_code = $4::text)
      and ($5::text is null or o.advertiser_code = $5::text)
      and ($6::text is null or o.event_type = $6::text)
      and ($7::text is null or public.normalize_batch(o.batch) = public.normalize_batch($7::text))
      and ($8::text is null or o.session = $8::text)
      and ($9::text is null or lower(btrim(o.city)) = lower(btrim($9::text)))
      and ($10::text is null or o.app_status = $10::text)
      and ($11::text is null or lower(btrim(o.payment_method)) = lower(btrim($11::text)))
  $q$;
  v_columns text :=
    'o.source, o.provider, o.payment_link_url, o.id, o.order_id, o.name, o.phone, o.email,
     o.product_raw, o.product_parse_status, o.product_code, o.product_name,
     o.advertiser_code, o.advertiser_name, o.event_type, o.batch, o.session, o.city,
     o.event_batch, o.event_session, o.event_city,
     o.effective_batch, o.effective_session, o.effective_city,
     (o.event_batch is not null or o.event_session is not null or o.event_city is not null) as rescheduled,
     o.raw_status, o.app_status,
     o.payment_method, o.payment_provider, o.payment_identifier,
     o.gross_amount, o.tax_amount, o.net_amount, o.tax_mapping_status,
     o.epayment_tax_amount, o.platform_fee_amount,
     o.epayment_tax_type_snapshot, o.epayment_tax_value_snapshot, o.platform_fee_percent_snapshot,
     o.fee_rule_name_snapshot, o.fee_type_snapshot, o.fee_value_snapshot,
     o.source_created_at, o.source_updated_at,
     o.created_at, o.paid_at, o.updated_at';
  v_sort_expr text;
  v_search text;
  v_phone_search text;
  v_base text;
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin
  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;

  if nullif(btrim(p_source), '') is not null then
    v_filter := '(' || v_filter || ') and o.source = ' || quote_literal(p_source);
  end if;
  if not public.has_permission('operasional.order') then raise exception using errcode = 'DF006', message = 'FORBIDDEN'; end if;
  if p_page_size is null or p_page_size not in (50, 100) then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE_SIZE';
  end if;
  if p_page is null or p_page < 1 then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE';
  end if;
  if (p_page - 1) * p_page_size >= 500 then
    raise exception using errcode = 'DF011', message = 'PAGE_LIMIT';
  end if;
  if p_app_status is not null and p_app_status not in ('Pending', 'Paid', 'Cancelled', 'Refund') then
    raise exception using errcode = 'DF011', message = 'INVALID_APP_STATUS';
  end if;

  v_sort_expr := case p_sort
    when 'order_id' then 'order_id'
    when 'name' then 'name'
    when 'app_status' then 'app_status'
    when 'gross_amount' then 'gross_amount'
    when 'tax_amount' then 'tax_amount'
    when 'net_amount' then 'net_amount'
    when 'created_at' then 'created_at'
    when 'paid_at' then 'paid_at'
    when 'updated_at' then 'updated_at'
    else null
  end;
  if v_sort_expr is null then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT';
  end if;
  if p_sort_dir is null or p_sort_dir not in ('asc', 'desc') then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT_DIRECTION';
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  v_base := format('select %s from public.orders o where %s', v_columns, v_filter);
  v_limit := p_page_size;
  v_offset := (p_page - 1) * p_page_size;

  execute format($q$
    with filtered as (%s),
    counted as (
      select count(*)::int as total,
             count(*) filter (where app_status = 'Paid')::int as paid,
             count(*) filter (where app_status = 'Pending')::int as pending
        from filtered
    ),
    paged as (
      select f.*,
             exists (select 1 from public.attendance_events e where e.order_id = f.order_id) as has_attendance
        from filtered f
       order by %s %s nulls last, f.order_id asc
       limit %s offset %s
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(p)) from paged p), '[]'::jsonb),
      'total', (select total from counted),
      'summary', (select jsonb_build_object('total', total, 'paid', paid, 'pending', pending) from counted)
    )
  $q$, v_base, v_sort_expr, p_sort_dir, v_limit, v_offset)
  into v_result
  using v_search, p_date_from, p_date_to, p_product_code, p_advertiser_code,
        p_event_type, p_batch, p_session, p_city, p_app_status, p_payment_method, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.export_orders_page(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_app_status text DEFAULT NULL::text, p_payment_method text DEFAULT NULL::text, p_sort text DEFAULT 'created_at'::text, p_sort_dir text DEFAULT 'desc'::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_filter text := $q$
      ($1::text is null or (
             o.order_id ilike $1::text
          or o.name      ilike $1::text
          or o.phone     ilike $1::text
          or ($12::text is not null and public.normalize_phone_search(o.phone) like $12::text)
          or o.product_raw ilike $1::text
          or o.product_name ilike $1::text
          or o.advertiser_name ilike $1::text
          or o.batch     ilike $1::text
          or o.session   ilike $1::text
          or o.city      ilike $1::text
      ))
      and ($2::date is null or coalesce(o.source_created_at, o.created_at) >= ($2::date::timestamp at time zone 'Asia/Jakarta'))
      and ($3::date is null or coalesce(o.source_created_at, o.created_at) < (($3::date + 1)::timestamp at time zone 'Asia/Jakarta'))
      and ($4::text is null or o.product_code = $4::text)
      and ($5::text is null or o.advertiser_code = $5::text)
      and ($6::text is null or o.event_type = $6::text)
      and ($7::text is null or public.normalize_batch(o.batch) = public.normalize_batch($7::text))
      and ($8::text is null or o.session = $8::text)
      and ($9::text is null or lower(btrim(o.city)) = lower(btrim($9::text)))
      and ($10::text is null or o.app_status = $10::text)
      and ($11::text is null or lower(btrim(o.payment_method)) = lower(btrim($11::text)))
  $q$;
  v_columns text :=
    'o.source, o.provider, o.payment_link_url, o.id, o.order_id, o.name, o.phone, o.email,
     o.product_raw, o.product_parse_status, o.product_code, o.product_name,
     o.advertiser_code, o.advertiser_name, o.event_type, o.batch, o.session, o.city,
     o.event_batch, o.event_session, o.event_city,
     o.effective_batch, o.effective_session, o.effective_city,
     (o.event_batch is not null or o.event_session is not null or o.event_city is not null) as rescheduled,
     o.raw_status, o.app_status,
     o.payment_method, o.payment_provider, o.payment_identifier,
     o.gross_amount, o.tax_amount, o.net_amount, o.tax_mapping_status,
     o.epayment_tax_amount, o.platform_fee_amount,
     o.epayment_tax_type_snapshot, o.epayment_tax_value_snapshot, o.platform_fee_percent_snapshot,
     o.fee_rule_name_snapshot, o.fee_type_snapshot, o.fee_value_snapshot,
     o.source_created_at, o.source_updated_at,
     o.created_at, o.paid_at, o.updated_at';
  v_sort_expr text;
  v_search text;
  v_phone_search text;
  v_base text;
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin
  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;

  if nullif(btrim(p_source), '') is not null then
    v_filter := '(' || v_filter || ') and o.source = ' || quote_literal(p_source);
  end if;
  if not public.has_permission('action.export_data') then raise exception using errcode = 'DF006', message = 'FORBIDDEN'; end if;
  if not public.has_permission('operasional.order') then raise exception using errcode = 'DF006', message = 'FORBIDDEN'; end if;
  if p_page_size is null or p_page_size not in (50, 100) then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE_SIZE';
  end if;
  if p_page is null or p_page < 1 then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE';
  end if;
  if p_app_status is not null and p_app_status not in ('Pending', 'Paid', 'Cancelled', 'Refund') then
    raise exception using errcode = 'DF011', message = 'INVALID_APP_STATUS';
  end if;

  v_sort_expr := case p_sort
    when 'order_id' then 'order_id'
    when 'name' then 'name'
    when 'app_status' then 'app_status'
    when 'gross_amount' then 'gross_amount'
    when 'tax_amount' then 'tax_amount'
    when 'net_amount' then 'net_amount'
    when 'created_at' then 'created_at'
    when 'paid_at' then 'paid_at'
    when 'updated_at' then 'updated_at'
    else null
  end;
  if v_sort_expr is null then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT';
  end if;
  if p_sort_dir is null or p_sort_dir not in ('asc', 'desc') then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT_DIRECTION';
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  v_base := format('select %s from public.orders o where %s', v_columns, v_filter);
  v_limit := p_page_size;
  v_offset := (p_page - 1) * p_page_size;

  execute format($q$
    with filtered as (%s),
    counted as (
      select count(*)::int as total,
             count(*) filter (where app_status = 'Paid')::int as paid,
             count(*) filter (where app_status = 'Pending')::int as pending
        from filtered
    ),
    paged as (
      select f.*,
             exists (select 1 from public.attendance_events e where e.order_id = f.order_id) as has_attendance
        from filtered f
       order by %s %s nulls last, f.order_id asc
       limit %s offset %s
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(p)) from paged p), '[]'::jsonb),
      'total', (select total from counted),
      'summary', (select jsonb_build_object('total', total, 'paid', paid, 'pending', pending) from counted)
    )
  $q$, v_base, v_sort_expr, p_sort_dir, v_limit, v_offset)
  into v_result
  using v_search, p_date_from, p_date_to, p_product_code, p_advertiser_code,
        p_event_type, p_batch, p_session, p_city, p_app_status, p_payment_method, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dashboard_summary(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_source text := nullif(btrim(coalesce(p_source, '')), '');
  v_all_products boolean := false;
  v_allowed_products text[] := '{}'::text[];
  v_search text;
  v_phone_search text;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_batch text;
  v_city text;
  v_cutoff timestamptz := now() - interval '30 days';
  v_clauses text[] := array[]::text[];
  v_where text;
  v_result jsonb;
begin
  if v_source is not null and v_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;

  if not public.has_permission('operasional.dashboard') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  -- Evaluasi product scope 1x per request (semantik identik dengan actor_can_product / A44).
  select (u.role in ('developer', 'owner') or u.has_all_product_access)
    into v_all_products
    from public.users u
   where u.id = v_actor and u.active;
  v_all_products := coalesce(v_all_products, false);

  if not v_all_products then
    select coalesce(array_agg(distinct a.product_code), '{}'::text[])
      into v_allowed_products
      from public.user_product_access a
     where a.user_id = v_actor;

    if cardinality(v_allowed_products) = 0
       or (p_product_code is not null and not exists (
         select 1
           from unnest(v_allowed_products) ap
          where public.normalize_code(ap) = public.normalize_code(p_product_code)
       )) then
      return jsonb_build_object(
        'leads', 0,
        'paid', 0,
        'paid_tickets', 0,
        'pending', 0,
        'cancelled', 0,
        'conversion_rate', null,
        'gross_amount', 0::numeric(18,2),
        'tax_amount', 0::numeric(18,2),
        'epayment_tax_amount', 0::numeric(18,2),
        'platform_fee_amount', 0::numeric(18,2),
        'net_amount', 0::numeric(18,2),
        'sudah_hadir', 0,
        'belum_hadir', 0,
        'attendance_rate', null,
        'by_source', jsonb_build_object(
          'orderonline', jsonb_build_object('paid', 0, 'paid_tickets', 0, 'gross_amount', 0::numeric(18,2), 'sudah_hadir', 0),
          'ots', jsonb_build_object('paid', 0, 'paid_tickets', 0, 'gross_amount', 0::numeric(18,2), 'sudah_hadir', 0)
        )
      );
    end if;
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  -- Dynamic predicate pruning: hanya pasang filter aktif agar planner memilih composite index.
  if v_search is not null then
    v_clauses := array_append(v_clauses, $q$(
         o.order_id ilike $1::text
      or o.name ilike $1::text
      or o.phone ilike $1::text
          or ($13::text is not null and public.normalize_phone_search(o.phone) like $13::text)
      or o.product_raw ilike $1::text
      or o.product_name ilike $1::text
      or o.advertiser_name ilike $1::text
      or o.batch ilike $1::text
      or o.session ilike $1::text
      or o.city ilike $1::text
    )$q$);
  end if;

  if p_date_from is not null then
    v_from_ts := (p_date_from::timestamp at time zone 'Asia/Jakarta');
    v_clauses := array_append(v_clauses, 'coalesce(o.source_created_at, o.created_at) >= $2');
  end if;

  if p_date_to is not null then
    v_to_ts := ((p_date_to + 1)::timestamp at time zone 'Asia/Jakarta');
    v_clauses := array_append(v_clauses, 'coalesce(o.source_created_at, o.created_at) < $3');
  end if;

  if p_product_code is not null then
    v_clauses := array_append(v_clauses, 'o.product_code = $4::text');
  elsif not v_all_products then
    v_clauses := array_append(v_clauses, 'o.product_code = any($10::text[])');
  end if;

  if p_advertiser_code is not null then
    v_clauses := array_append(v_clauses, 'o.advertiser_code = $5::text');
  end if;

  if p_event_type is not null then
    v_clauses := array_append(v_clauses, 'o.event_type = $6::text');
  end if;

  if p_batch is not null then
    v_batch := public.normalize_batch(p_batch);
    v_clauses := array_append(v_clauses, 'public.normalize_batch(o.batch) = $7::text');
  end if;

  if p_session is not null then
    v_clauses := array_append(v_clauses, 'o.session = $8::text');
  end if;

  if p_city is not null then
    v_city := lower(btrim(p_city));
    v_clauses := array_append(v_clauses, 'lower(btrim(o.city)) = $9::text');
  end if;

  v_where := case
    when cardinality(v_clauses) = 0 then 'true'
    else array_to_string(v_clauses, ' and ')
  end;

  execute format($q$
    with filtered as (
      select o.order_id,
             o.source,
             o.app_status,
             o.quantity,
             o.gross_amount,
             o.tax_amount,
             o.net_amount,
             o.epayment_tax_amount,
             o.platform_fee_amount,
             (coalesce(o.source_created_at, o.created_at) < $12) as retention_old
        from public.orders o
       where %s
    ),
    att as (
      select e.order_id,
             count(*) filter (where e.attendance_type = 'seminar')::int as seminar_present,
             bool_or(e.attendance_type = 'webinar') as has_webinar
        from public.attendance_events e
       where e.order_id in (select order_id from filtered where app_status = 'Paid')
       group by e.order_id
    ),
    enriched as (
      select f.source,
             f.app_status,
             f.quantity,
             f.gross_amount,
             f.tax_amount,
             f.net_amount,
             f.epayment_tax_amount,
             f.platform_fee_amount,
             f.retention_old,
             (a.order_id is not null) as has_attendance,
             coalesce(a.seminar_present, 0) as seminar_present,
             coalesce(a.has_webinar, false) as has_webinar
        from filtered f
        left join att a on f.app_status = 'Paid' and a.order_id = f.order_id
    ),
    agg as (
      select
        count(*) filter (where $11::text is null or source = $11::text)::int as leads,
        count(*) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid')::int as paid,
        coalesce(sum(quantity) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::int as paid_tickets,
        coalesce(sum(quantity) filter (
          where ($11::text is null or source = $11::text)
            and app_status = 'Paid'
            and not (retention_old and not has_attendance)
        ), 0)::int as attendance_paid_tickets,
        count(*) filter (where ($11::text is null or source = $11::text) and app_status = 'Pending')::int as pending,
        count(*) filter (where ($11::text is null or source = $11::text) and app_status = 'Cancelled')::int as cancelled,
        coalesce(sum(gross_amount) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::numeric(18,2) as gross_amount,
        coalesce(sum(tax_amount) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::numeric(18,2) as tax_amount,
        coalesce(sum(epayment_tax_amount) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::numeric(18,2) as epayment_tax_amount,
        coalesce(sum(platform_fee_amount) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::numeric(18,2) as platform_fee_amount,
        coalesce(sum(net_amount) filter (where ($11::text is null or source = $11::text) and app_status = 'Paid'), 0)::numeric(18,2) as net_amount,
        coalesce(sum(
          least(quantity, case
            when seminar_present > 0 then seminar_present
            when has_webinar then quantity
            else 0
          end)
        ) filter (
          where ($11::text is null or source = $11::text)
            and app_status = 'Paid'
            and not (retention_old and not has_attendance)
        ), 0)::int as sudah_hadir,
        -- A108: Ringkasan per Sumber dalam 1 pass yang sama (tanpa scan ulang).
        count(*) filter (where source = 'orderonline' and app_status = 'Paid')::int as online_paid,
        coalesce(sum(quantity) filter (where source = 'orderonline' and app_status = 'Paid'), 0)::int as online_paid_tickets,
        coalesce(sum(gross_amount) filter (where source = 'orderonline' and app_status = 'Paid'), 0)::numeric(18,2) as online_gross_amount,
        coalesce(sum(
          least(quantity, case
            when seminar_present > 0 then seminar_present
            when has_webinar then quantity
            else 0
          end)
        ) filter (
          where source = 'orderonline'
            and app_status = 'Paid'
            and not (retention_old and not has_attendance)
        ), 0)::int as online_sudah_hadir,
        count(*) filter (where source = 'ots' and app_status = 'Paid')::int as ots_paid,
        coalesce(sum(quantity) filter (where source = 'ots' and app_status = 'Paid'), 0)::int as ots_paid_tickets,
        coalesce(sum(gross_amount) filter (where source = 'ots' and app_status = 'Paid'), 0)::numeric(18,2) as ots_gross_amount,
        coalesce(sum(
          least(quantity, case
            when seminar_present > 0 then seminar_present
            when has_webinar then quantity
            else 0
          end)
        ) filter (
          where source = 'ots'
            and app_status = 'Paid'
            and not (retention_old and not has_attendance)
        ), 0)::int as ots_sudah_hadir
      from enriched
    )
    select jsonb_build_object(
      'leads', a.leads,
      'paid', a.paid,
      'paid_tickets', a.paid_tickets,
      'pending', a.pending,
      'cancelled', a.cancelled,
      'conversion_rate', case when a.leads > 0 then round(a.paid::numeric / a.leads, 4) else null end,
      'gross_amount', a.gross_amount,
      'tax_amount', a.tax_amount,
      'epayment_tax_amount', a.epayment_tax_amount,
      'platform_fee_amount', a.platform_fee_amount,
      'net_amount', a.net_amount,
      'sudah_hadir', a.sudah_hadir,
      'belum_hadir', greatest(a.attendance_paid_tickets - a.sudah_hadir, 0),
      'attendance_rate', case when a.attendance_paid_tickets > 0 then round(a.sudah_hadir::numeric / a.attendance_paid_tickets, 4) else null end,
      'by_source', jsonb_build_object(
        'orderonline', jsonb_build_object(
          'paid', a.online_paid,
          'paid_tickets', a.online_paid_tickets,
          'gross_amount', a.online_gross_amount,
          'sudah_hadir', a.online_sudah_hadir
        ),
        'ots', jsonb_build_object(
          'paid', a.ots_paid,
          'paid_tickets', a.ots_paid_tickets,
          'gross_amount', a.ots_gross_amount,
          'sudah_hadir', a.ots_sudah_hadir
        )
      )
    )
    from agg a
  $q$, v_where)
  into v_result
  using v_search, v_from_ts, v_to_ts, p_product_code, p_advertiser_code,
        p_event_type, v_batch, p_session, v_city, v_allowed_products, v_source, v_cutoff, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dashboard_session_summary(p_product_code text, p_batch text, p_event_type text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_advertiser_code text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_product_code text := public.normalize_code(nullif(btrim(coalesce(p_product_code, '')), ''));
  v_batch text := public.normalize_batch(nullif(btrim(coalesce(p_batch, '')), ''));
  v_event_type text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_advertiser text := public.normalize_code(nullif(btrim(coalesce(p_advertiser_code, '')), ''));
  v_session text := public.normalize_code(nullif(btrim(coalesce(p_session, '')), ''));
  v_city text := lower(btrim(nullif(btrim(coalesce(p_city, '')), '')));
  v_search text;
  v_phone_search text;
  v_result jsonb;
begin

  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;
  if not public.has_permission('operasional.dashboard') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if v_product_code is null or v_batch is null then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;
  if p_date_from is not null and p_date_to is not null and p_date_from > p_date_to then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  with paid as (
    select upper(btrim(o.effective_session)) as session_key,
           lower(btrim(o.effective_city)) as city_key,
           o.effective_session as session,
           o.effective_city as city,
           o.event_type,
           o.quantity,
           o.source,
           public.normalize_code(o.advertiser_code) as advertiser_key,
           o.advertiser_code,
           o.advertiser_name
      from public.orders o
     where (nullif(btrim(p_source), '') is null or o.source = p_source) and o.app_status = 'Paid'
       and o.product_parse_status = 'valid'
       and public.normalize_code(o.product_code) = v_product_code
       and public.normalize_batch(o.effective_batch) = v_batch
       and (v_event_type is null or o.event_type = v_event_type)
       and (v_advertiser is null or public.normalize_code(o.advertiser_code) = v_advertiser)
       and (v_session is null or public.normalize_code(o.effective_session) = v_session)
       and (v_city is null or lower(btrim(o.effective_city)) = v_city)
       and (p_date_from is null or coalesce(o.source_created_at, o.created_at) >= (p_date_from::timestamp at time zone 'Asia/Jakarta'))
       and (p_date_to is null or coalesce(o.source_created_at, o.created_at) < ((p_date_to + 1)::timestamp at time zone 'Asia/Jakarta'))
       and (v_search is null or (
             o.order_id ilike v_search
          or o.name ilike v_search
          or o.phone ilike v_search
          or (v_phone_search is not null and public.normalize_phone_search(o.phone) like v_phone_search)
          or o.product_raw ilike v_search
          or o.product_name ilike v_search
          or o.advertiser_name ilike v_search
          or o.batch ilike v_search
          or o.session ilike v_search
          or o.city ilike v_search
          or o.effective_batch ilike v_search
          or o.effective_session ilike v_search
          or o.effective_city ilike v_search
       ))
       and public.actor_can_order(v_actor, o.product_code, o.advertiser_code)
  ),
  per_advertiser as (
    select session_key, city_key, event_type,
           (source = 'ots') as ots,
           max(advertiser_code) as advertiser_code,
           max(advertiser_name) as advertiser_name,
           sum(quantity)::int as tickets
      from paid
     group by session_key, city_key, event_type, (source = 'ots'), advertiser_key
  ),
  per_session as (
    select session_key, city_key, event_type,
           max(session) as session,
           max(city) as city,
           sum(quantity)::int as tickets
      from paid
     group by session_key, city_key, event_type
  )
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'tickets', (select coalesce(sum(tickets), 0) from per_session),
      'sessions', (select count(*) from per_session)
    ),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session', s.session,
        'city', s.city,
        'event_type', s.event_type,
        'tickets', s.tickets,
        'advertisers', (
          select jsonb_agg(jsonb_build_object(
            'advertiser_code', a.advertiser_code,
            'advertiser_name', a.advertiser_name,
            'ots', a.ots,
            'tickets', a.tickets
          ) order by a.tickets desc, a.ots, a.advertiser_code)
            from per_advertiser a
           where a.session_key is not distinct from s.session_key
             and a.city_key is not distinct from s.city_key
             and a.event_type is not distinct from s.event_type
        )
      ) order by s.city_key nulls last, nullif(regexp_replace(s.session_key, '\D', '', 'g'), '')::bigint nulls last, s.session_key nulls last)
      from per_session s
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $function$;

notify pgrst, 'reload schema';
