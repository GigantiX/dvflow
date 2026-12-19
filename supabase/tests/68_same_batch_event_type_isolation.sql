-- Isolasi batch kembar lintas jenis acara (Seminar Offline vs Webinar Online)
-- pada Kalender Iklan, tanggal tayang, ai_confirm_draft, advertiser_performance,
-- advertiser_breakdown, dan recent_batches.
begin;
set local search_path = public, extensions, pg_catalog;
select no_plan();

select ok(public.schema_version() >= 126, 'schema_version mencakup 126');

insert into public.products(id, name, code, active) values
  ('e5000000-0000-0000-0000-000000000001', 'Produk Batch Kembar', 'SBMX', true);
insert into public.advertisers(id, name, code, active) values
  ('e5000000-0000-0000-0000-000000000002', 'Pengiklan Kembar', '95', true);
insert into public.product_advertisers(product_id, advertiser_id) values
  ('e5000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000002');
insert into public.users(id, username, display_name, password_hash, role, has_all_product_access) values
  ('e5000000-0000-0000-0000-0000000000c1', 'sbmx_mgr', 'Manajer Kembar', 'test', 'manajer', true);

insert into public.event_calendar(id, product_code, category, event_date, start_time, location) values
  ('e5000000-0000-0000-0000-0000000000e1', 'SBMX', 'Seminar', '2026-10-25', '09:00', 'Hotel A'),
  ('e5000000-0000-0000-0000-0000000000e2', 'SBMX', 'Webinar', '2026-10-28', '19:00', 'Zoom');

-- 1) Kalender Iklan mengizinkan dua baris untuk Batch 5: Seminar Offline dan Webinar Online.
insert into public.ad_calendar(event_id, advertiser_id, product_code, batch, event_type, deadline_date) values
  ('e5000000-0000-0000-0000-0000000000e1', 'e5000000-0000-0000-0000-000000000002', 'SBMX', '5', 'Seminar Offline', '2026-10-10'),
  ('e5000000-0000-0000-0000-0000000000e2', 'e5000000-0000-0000-0000-000000000002', 'SBMX', '5', 'Webinar Online', '2026-10-12');

select is((select count(*)::int from public.ad_calendar where product_code = 'SBMX' and batch = '5'), 2,
  'dua deadline Batch 5 tersimpan terpisah per event_type');

select throws_ok($$insert into public.ad_calendar(advertiser_id, product_code, batch, event_type, deadline_date)
  values ('e5000000-0000-0000-0000-000000000002', 'SBMX', '5', 'Seminar Offline', '2026-10-11')$$,
  '23505', null, 'duplikat pada batch + event_type yang sama tetap ditolak');

-- 2) Orders & Report Spend terpisah untuk Batch 5 (order+report) dan Batch 7 (Seminar order, Webinar report-only).
insert into public.orders(
  order_id, product_code, product_name, advertiser_code, advertiser_name, batch, session, city,
  product_raw, product_parse_status, event_type, app_status, gross_amount, quantity, source_created_at, source
) values
  ('sbmx-sem-1', 'SBMX', 'Produk Batch Kembar', '95', 'Pengiklan Kembar', '5', 'S1', 'Jakarta',
   'r', 'valid', 'Seminar Offline', 'Paid', 300000, 3, ('2026-10-08 09:00:00'::timestamp at time zone 'Asia/Jakarta'), 'orderonline'),
  ('sbmx-web-1', 'SBMX', 'Produk Batch Kembar', '95', 'Pengiklan Kembar', '5', 'S1', 'Jakarta',
   'r', 'valid', 'Webinar Online', 'Paid', 100000, 1, ('2026-10-15 09:00:00'::timestamp at time zone 'Asia/Jakarta'), 'orderonline'),
  ('sbmx-sem-7', 'SBMX', 'Produk Batch Kembar', '95', 'Pengiklan Kembar', '7', 'S1', 'Jakarta',
   'r', 'valid', 'Seminar Offline', 'Paid', 100000, 1, ('2026-10-05 09:00:00'::timestamp at time zone 'Asia/Jakarta'), 'orderonline');

insert into public.ad_spend_reports(advertiser_id, product_id, batch, event_type, date_from, date_to, spend, tax_percent) values
  ('e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '5', 'Seminar Offline', '2026-10-07', '2026-10-09', 100000, 0),
  ('e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '5', 'Webinar Online', '2026-10-11', '2026-10-16', 50000, 0),
  ('e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '7', 'Webinar Online', '2026-10-09', '2026-10-10', 25000, 0);

select is((select publish_date::text from public.ad_calendar_publish_date(
    'e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '5', 'Seminar Offline')),
  '2026-10-08', 'tanggal tayang Seminar Batch 5 dari order Seminar');
select is((select publish_date::text from public.ad_calendar_publish_date(
    'e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '5', 'Webinar Online')),
  '2026-10-15', 'tanggal tayang Webinar Batch 5 dari order Webinar, tidak tercemar order Seminar');
select is((select publish_date::text from public.ad_calendar_publish_date(
    'e5000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', '7', 'Webinar Online')),
  '2026-10-09', 'tanggal tayang Webinar Batch 7 (tanpa order Webinar) dari report Webinar, tidak memakai order Seminar Batch 7');

create temp table sbmx_page on commit drop as
  select public.ad_calendar_page('e5000000-0000-0000-0000-0000000000c1', '2026-10-01', '2026-10-31') as v;

select is((select x->>'publish_date' from sbmx_page, jsonb_array_elements(v->'rows') x
  where x->>'product_code' = 'SBMX' and x->>'event_type' = 'Seminar Offline'), '2026-10-08',
  'ad_calendar_page: Seminar Batch 5 tayang 2026-10-08');
select is((select x->>'publish_date' from sbmx_page, jsonb_array_elements(v->'rows') x
  where x->>'product_code' = 'SBMX' and x->>'event_type' = 'Webinar Online'), '2026-10-15',
  'ad_calendar_page: Webinar Batch 5 tayang 2026-10-15');

-- 3) ai_confirm_draft: konfirmasi berurutan per grup WA untuk Batch 6 Seminar dan Webinar.
insert into public.ai_drafts (
  id, wa_group_id, command, product_id, product_code, raw_text, payload, code, expires_at
) values (
  'e5000000-0000-0000-0000-000000000010', 'sbmx@g.us', 'add',
  'e5000000-0000-0000-0000-000000000001', 'SBMX', '/add seminar batch 6 untuk 95',
  jsonb_build_object(
    'batch', '6',
    'advertiser_codes', jsonb_build_array('95'),
    'items', jsonb_build_array(
      jsonb_build_object('category', 'Seminar', 'event_date', to_char(current_date + 30, 'YYYY-MM-DD'),
        'start_time', '09:00', 'city', 'Jakarta', 'location', 'Hotel B', 'valid', true))),
  'SBM1', now() + interval '1 hour'
);

select public.ai_confirm_draft('00000000-0000-4000-8000-0000000000a1', 'e5000000-0000-0000-0000-000000000010', 'sbmx@g.us', null);

insert into public.ai_drafts (
  id, wa_group_id, command, product_id, product_code, raw_text, payload, code, expires_at
) values (
  'e5000000-0000-0000-0000-000000000011', 'sbmx@g.us', 'add',
  'e5000000-0000-0000-0000-000000000001', 'SBMX', '/add webinar batch 6 untuk 95',
  jsonb_build_object(
    'batch', '6',
    'advertiser_codes', jsonb_build_array('95'),
    'items', jsonb_build_array(
      jsonb_build_object('category', 'Webinar', 'event_date', to_char(current_date + 32, 'YYYY-MM-DD'),
        'start_time', '19:00', 'city', 'Online', 'location', 'Zoom B', 'valid', true))),
  'SBM2', now() + interval '1 hour'
);

select public.ai_confirm_draft('00000000-0000-4000-8000-0000000000a1', 'e5000000-0000-0000-0000-000000000011', 'sbmx@g.us', null);

select is((select count(*)::int from public.ad_calendar where product_code = 'SBMX' and batch = '6'), 2,
  'ai_confirm_draft: Batch 6 Seminar dan Webinar tersimpan terpisah');

-- 4) advertiser_performance, advertiser_breakdown, recent_batches memisahkan Batch 5 per event_type.
set local role authenticated;
set local request.jwt.claims = '{"sub":"e5000000-0000-0000-0000-0000000000c1","app_role":"manajer"}';

create temp table sbmx_perf_sem on commit drop as
  select public.advertiser_performance('95', 'SBMX', '5', '2026-10-01', '2026-10-31', 'month', 'Seminar Offline') as v;
create temp table sbmx_perf_web on commit drop as
  select public.advertiser_performance('95', 'SBMX', '5', '2026-10-01', '2026-10-31', 'month', 'Webinar Online') as v;
create temp table sbmx_perf_all on commit drop as
  select public.advertiser_performance('95', 'SBMX', '5', '2026-10-01', '2026-10-31', 'month', null) as v;

select is((select (v->'summary'->>'tickets')::int from sbmx_perf_sem), 3, 'performance filter Seminar: 3 tiket');
select is((select (v->'summary'->>'spend')::numeric from sbmx_perf_sem), 100000::numeric, 'performance filter Seminar: spend 100rb');
select is((select (v->'summary'->>'tickets')::int from sbmx_perf_web), 1, 'performance filter Webinar: 1 tiket');
select is((select (v->'summary'->>'spend')::numeric from sbmx_perf_web), 50000::numeric, 'performance filter Webinar: spend 50rb');
select is((select jsonb_array_length(v->'batches') from sbmx_perf_all), 2,
  'performance detail tanpa filter event_type memecah Batch 5 menjadi 2 baris per event_type');

create temp table sbmx_bd on commit drop as
  select public.advertiser_breakdown('95', 'SBMX', '5', 200, 2, 5, null) as v;
select is((select jsonb_array_length(v->'batches') from sbmx_bd), 2,
  'advertiser_breakdown memecah Batch 5 Seminar dan Webinar');
select is((select (x->>'spend')::numeric from sbmx_bd, jsonb_array_elements(v->'batches') x
  where x->>'batch' = '5' and x->>'event_type' = 'Seminar Offline'), 100000::numeric,
  'breakdown: spend Seminar Batch 5 terpisah');
select is((select (x->>'spend')::numeric from sbmx_bd, jsonb_array_elements(v->'batches') x
  where x->>'batch' = '5' and x->>'event_type' = 'Webinar Online'), 50000::numeric,
  'breakdown: spend Webinar Batch 5 terpisah');

create temp table sbmx_recent on commit drop as
  select public.recent_batches('SBMX', '95', 5, null) as v;
select is((select count(*)::int from sbmx_recent, jsonb_array_elements(v->'batches') x where x->>'batch' = '5'), 2,
  'recent_batches memisahkan Batch 5 Seminar dan Webinar');

reset role;
select * from finish();
rollback;
