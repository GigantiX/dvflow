-- Normalisasi pencarian nomor WA (+62, 62, 08) pada RPC Refund, Tax Report, dan OTS.

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 111 $$;

CREATE OR REPLACE FUNCTION public.refund_page(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_sort text DEFAULT 'refunded_at'::text, p_sort_dir text DEFAULT 'desc'::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_search text;
  v_phone_search text;
  v_sort_expr text;
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin

  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;
  if not public.has_permission('operasional.order_refund') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if p_page_size is null or p_page_size not in (50, 100) then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE_SIZE';
  end if;
  if p_page is null or p_page < 1 then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE';
  end if;
  if (p_page - 1) * p_page_size >= 500 then
    raise exception using errcode = 'DF011', message = 'PAGE_LIMIT';
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  v_sort_expr := case p_sort
    when 'order_id' then 'order_id'
    when 'name' then 'name'
    when 'refunded_at' then 'refunded_at'
    when 'amount' then 'refund_amount'
    when 'product_name' then 'product_name'
    when 'batch' then 'batch'
    when 'session' then 'session'
    when 'city' then 'city'
    else null
  end;
  if v_sort_expr is null then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT';
  end if;
  if p_sort_dir is null or p_sort_dir not in ('asc', 'desc') then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT_DIRECTION';
  end if;

  v_limit := p_page_size;
  v_offset := (p_page - 1) * p_page_size;

  execute format($q$
    with base as (
      select o.source, o.order_id, o.name, o.phone, o.product_code, o.product_name,
             o.advertiser_code, o.advertiser_name, o.event_type,
             o.batch, o.session, o.city,
             o.event_batch, o.event_session, o.event_city,
             (o.event_batch is not null or o.event_session is not null or o.event_city is not null) as rescheduled,
             o.quantity, o.gross_amount,
             r.amount as refund_amount, r.reason as refund_reason,
             r.refunded_at, r.refunded_by_name, r.previous_status
        from public.order_refunds r
        join public.orders o on o.order_id = r.order_id
       where (nullif(btrim($10::text), '') is null or o.source = $10::text) and r.reverted_at is null
         and ($1::text is null or (
               o.order_id ilike $1::text
            or o.name ilike $1::text
            or o.phone ilike $1::text
          or ($11::text is not null and public.normalize_phone_search(o.phone) like $11::text)
            or o.product_raw ilike $1::text
            or o.product_name ilike $1::text
            or o.advertiser_name ilike $1::text
            or o.batch ilike $1::text
            or o.session ilike $1::text
            or o.city ilike $1::text
            or r.reason ilike $1::text
         ))
         and ($2::date is null or r.refunded_at >= ($2::date::timestamp at time zone 'Asia/Jakarta'))
         and ($3::date is null or r.refunded_at < (($3::date + 1)::timestamp at time zone 'Asia/Jakarta'))
         and ($4::text is null or o.product_code = $4::text)
         and ($5::text is null or o.advertiser_code = $5::text)
         and ($6::text is null or o.event_type = $6::text)
         and ($7::text is null or public.normalize_batch(o.batch) = public.normalize_batch($7::text))
         and ($8::text is null or o.session = $8::text)
         and ($9::text is null or lower(btrim(o.city)) = lower(btrim($9::text)))
    ),
    counted as (
      select count(*)::int as total,
             coalesce(sum(quantity), 0)::int as tickets,
             coalesce(sum(refund_amount), 0)::numeric(18,2) as amount
        from base
    ),
    paged as (
      select * from base
       order by %s %s nulls last, order_id asc
       limit %s offset %s
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(p)) from paged p), '[]'::jsonb),
      'total', (select total from counted),
      'page', %s,
      'page_size', %s,
      'summary', (select jsonb_build_object('total', total, 'tickets', tickets, 'amount', amount) from counted)
    )
  $q$, v_sort_expr, p_sort_dir, v_limit, v_offset, p_page, p_page_size)
  into v_result
  using v_search, p_date_from, p_date_to, p_product_code, p_advertiser_code,
        p_event_type, p_batch, p_session, p_city, p_source, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.export_refund_page(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_sort text DEFAULT 'refunded_at'::text, p_sort_dir text DEFAULT 'desc'::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_source text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_search text;
  v_phone_search text;
  v_sort_expr text;
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin

  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;
  if not public.has_permission('action.export_data') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if not public.has_permission('operasional.order_refund') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if p_page_size is null or p_page_size not in (50, 100) then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE_SIZE';
  end if;
  if p_page is null or p_page < 1 then
    raise exception using errcode = 'DF011', message = 'INVALID_PAGE';
  end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  v_sort_expr := case p_sort
    when 'order_id' then 'order_id'
    when 'name' then 'name'
    when 'refunded_at' then 'refunded_at'
    when 'amount' then 'refund_amount'
    when 'product_name' then 'product_name'
    when 'batch' then 'batch'
    when 'session' then 'session'
    when 'city' then 'city'
    else null
  end;
  if v_sort_expr is null then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT';
  end if;
  if p_sort_dir is null or p_sort_dir not in ('asc', 'desc') then
    raise exception using errcode = 'DF011', message = 'INVALID_SORT_DIRECTION';
  end if;

  v_limit := p_page_size;
  v_offset := (p_page - 1) * p_page_size;

  execute format($q$
    with base as (
      select o.source, o.order_id, o.name, o.phone, o.product_code, o.product_name,
             o.advertiser_code, o.advertiser_name, o.event_type,
             o.batch, o.session, o.city,
             o.event_batch, o.event_session, o.event_city,
             (o.event_batch is not null or o.event_session is not null or o.event_city is not null) as rescheduled,
             o.quantity, o.gross_amount,
             r.amount as refund_amount, r.reason as refund_reason,
             r.refunded_at, r.refunded_by_name, r.previous_status
        from public.order_refunds r
        join public.orders o on o.order_id = r.order_id
       where (nullif(btrim($10::text), '') is null or o.source = $10::text) and r.reverted_at is null
         and ($1::text is null or (
               o.order_id ilike $1::text
            or o.name ilike $1::text
            or o.phone ilike $1::text
          or ($11::text is not null and public.normalize_phone_search(o.phone) like $11::text)
            or o.product_raw ilike $1::text
            or o.product_name ilike $1::text
            or o.advertiser_name ilike $1::text
            or o.batch ilike $1::text
            or o.session ilike $1::text
            or o.city ilike $1::text
            or r.reason ilike $1::text
         ))
         and ($2::date is null or r.refunded_at >= ($2::date::timestamp at time zone 'Asia/Jakarta'))
         and ($3::date is null or r.refunded_at < (($3::date + 1)::timestamp at time zone 'Asia/Jakarta'))
         and ($4::text is null or o.product_code = $4::text)
         and ($5::text is null or o.advertiser_code = $5::text)
         and ($6::text is null or o.event_type = $6::text)
         and ($7::text is null or public.normalize_batch(o.batch) = public.normalize_batch($7::text))
         and ($8::text is null or o.session = $8::text)
         and ($9::text is null or lower(btrim(o.city)) = lower(btrim($9::text)))
    ),
    counted as (
      select count(*)::int as total,
             coalesce(sum(quantity), 0)::int as tickets,
             coalesce(sum(refund_amount), 0)::numeric(18,2) as amount
        from base
    ),
    paged as (
      select * from base
       order by %s %s nulls last, order_id asc
       limit %s offset %s
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(p)) from paged p), '[]'::jsonb),
      'total', (select total from counted),
      'page', %s,
      'page_size', %s,
      'summary', (select jsonb_build_object('total', total, 'tickets', tickets, 'amount', amount) from counted)
    )
  $q$, v_sort_expr, p_sort_dir, v_limit, v_offset, p_page, p_page_size)
  into v_result
  using v_search, p_date_from, p_date_to, p_product_code, p_advertiser_code,
        p_event_type, p_batch, p_session, p_city, p_source, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.tax_report(p_dimension text, p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_product_code text DEFAULT NULL::text, p_advertiser_code text DEFAULT NULL::text, p_event_type text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_source text DEFAULT NULL::text)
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
          or ($10::text is not null and public.normalize_phone_search(o.phone) like $10::text)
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
  $q$;
  v_group_expr text;
  v_search text;
  v_phone_search text;
  v_result jsonb;
begin

  if nullif(btrim(p_source), '') is not null and p_source not in ('orderonline', 'ots') then
    raise exception using errcode = 'DF011', message = 'INVALID_SOURCE';
  end if;

  if nullif(btrim(p_source), '') is not null then
    v_filter := '(' || v_filter || ') and o.source = ' || quote_literal(p_source);
  end if;
  if not public.has_permission('config.report_tax') then raise exception using errcode = 'DF006', message = 'FORBIDDEN'; end if;

  v_search := case
    when p_search is null or btrim(p_search) = '' then null
    else '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;
  v_phone_search := public.phone_search_pattern(p_search);

  -- Tujuh dimensi breakdown (PRD §85). Tidak ada dimensi bebas.
  v_group_expr := case p_dimension
    -- A16: per kode metode/channel (bank_transfer, bca_va, gopay, ...), bukan payment.method mentah
    -- yang membuat seluruh e-payment menjadi satu baris "instant".
    when 'payment_method' then 'coalesce(o.payment_identifier, o.payment_method, ''-'')'
    when 'product' then 'coalesce(o.product_name, ''-'')'
    when 'batch' then 'coalesce(o.batch, ''-'')'
    when 'advertiser' then 'coalesce(o.advertiser_name, ''-'')'
    when 'date' then 'to_char(o.created_at, ''YYYY-MM-DD'')'
    when 'city' then 'coalesce(o.city, ''-'')'
    when 'event_type' then 'coalesce(o.event_type, ''-'')'
    else null
  end;
  if v_group_expr is null then
    raise exception using errcode = 'DF011', message = 'INVALID_DIMENSION';
  end if;

  execute format($q$
    with filtered as (
      select %s as label, o.gross_amount, o.tax_amount, o.epayment_tax_amount, o.platform_fee_amount, o.net_amount
        from public.orders o
       -- A15: laporan uang hanya order Paid (Pending belum tentu dibayar, Cancelled tidak menghasilkan uang).
       where o.app_status = 'Paid' and %s
    ),
    grouped as (
      select label,
             count(*)::int as transactions,
             coalesce(sum(gross_amount), 0)::numeric(18,2) as gross_amount,
             coalesce(sum(tax_amount), 0)::numeric(18,2) as tax_amount,
             coalesce(sum(epayment_tax_amount), 0)::numeric(18,2) as epayment_tax_amount,
             coalesce(sum(platform_fee_amount), 0)::numeric(18,2) as platform_fee_amount,
             coalesce(sum(net_amount), 0)::numeric(18,2) as net_amount
        from filtered
       group by label
    )
    select jsonb_build_object(
      'dimension', %L,
      -- Summary selalu dihitung dari SELURUH baris yang lolos filter,
      -- bukan dari jumlah baris breakdown yang terkirim.
      'summary', (
        select jsonb_build_object(
          'transactions', coalesce(sum(transactions), 0),
          'gross_amount', coalesce(sum(gross_amount), 0),
          'tax_amount', coalesce(sum(tax_amount), 0),
          'epayment_tax_amount', coalesce(sum(epayment_tax_amount), 0),
          'platform_fee_amount', coalesce(sum(platform_fee_amount), 0),
          'net_amount', coalesce(sum(net_amount), 0)
        ) from grouped
      ),
      'rows', coalesce(
        (select jsonb_agg(to_jsonb(g) order by g.label asc) from grouped g),
        '[]'::jsonb
      )
    )
  $q$, v_group_expr, v_filter, p_dimension)
  into v_result
  using v_search, p_date_from, p_date_to, p_product_code, p_advertiser_code,
        p_event_type, p_batch, p_session, p_city, v_phone_search;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ots_registrations_page(p_actor uuid, p_filters jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare result jsonb;
begin
  if not public.actor_has_permission(p_actor, 'action.ots') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  with scoped as materialized (
    select o.*, (select u.display_name from public.users u where u.id = o.ots_collected_by) as collected_by
    from public.orders o where o.source = 'ots'
      and public.actor_can_order(p_actor, o.product_code, o.advertiser_code)
  ), filtered as materialized (
    select o.* from scoped o
    where (p_filters->>'from' is null or o.created_at >= ((p_filters->>'from')::date::timestamp at time zone 'Asia/Jakarta'))
      and (p_filters->>'to' is null or o.created_at < (((p_filters->>'to')::date + 1)::timestamp at time zone 'Asia/Jakarta'))
      and (p_filters->>'q' is null or position(lower(p_filters->>'q') in lower(concat_ws(' ', o.order_id, o.name, o.phone))) > 0 or (public.phone_search_pattern(p_filters->>'q') is not null and public.normalize_phone_search(o.phone) like public.phone_search_pattern(p_filters->>'q')))
      and (p_filters->>'product_code' is null or o.product_code = p_filters->>'product_code')
      and (p_filters->>'batch' is null or public.normalize_batch(o.effective_batch) = public.normalize_batch(p_filters->>'batch'))
      and (p_filters->>'session' is null or o.effective_session = p_filters->>'session')
      and (p_filters->>'city' is null or lower(btrim(o.effective_city)) = lower(btrim(p_filters->>'city')))
      and (p_filters->>'method' is null or o.payment_method = p_filters->>'method')
      and (p_filters->>'collector' is null or o.ots_collected_by::text = p_filters->>'collector')
  ), paged as (
    select o.order_id, o.source, o.name, o.phone, o.product_code, o.product_name,
      o.effective_batch as batch, o.effective_session as session, o.effective_city as city,
      o.event_type, o.quantity, o.gross_amount, o.payment_method, o.app_status,
      o.created_at, o.ots_collected_by, o.collected_by,
      least(o.quantity, (select count(*) from public.attendance_events e
        where e.order_id = o.order_id and e.attendance_type = 'seminar')) as checked_in_tickets,
      (o.created_at < now() - interval '30 days' and not exists (
        select 1 from public.attendance_events e where e.order_id = o.order_id
      )) as attendance_data_expired
    from filtered o order by o.created_at desc, o.order_id
    limit (p_filters->>'pageSize')::int offset (((p_filters->>'page')::int - 1) * (p_filters->>'pageSize')::int)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(p)) from paged p), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'summary', (select jsonb_build_object('transactions', count(*),
      'tickets', coalesce(sum(quantity) filter (where app_status = 'Paid'), 0),
      'gross_amount', coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0),
      'ots_tunai', coalesce(sum(gross_amount) filter (where app_status = 'Paid' and payment_method = 'ots_tunai'), 0),
      'ots_transfer', coalesce(sum(gross_amount) filter (where app_status = 'Paid' and payment_method = 'ots_transfer'), 0),
      'ots_qris', coalesce(sum(gross_amount) filter (where app_status = 'Paid' and payment_method = 'ots_qris'), 0)
    ) from filtered),
    'collectors', coalesce((select jsonb_agg(to_jsonb(c)) from (
      select distinct ots_collected_by as id, collected_by as name from scoped
      where ots_collected_by is not null order by collected_by
    ) c), '[]'::jsonb)
  ) into result;
  return result || jsonb_build_object('page', (p_filters->>'page')::int, 'pageSize', (p_filters->>'pageSize')::int);
end $function$;

notify pgrst, 'reload schema';
