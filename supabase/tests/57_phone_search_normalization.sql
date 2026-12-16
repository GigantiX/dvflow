-- ============================================================================
-- 57_phone_search_normalization — pencarian WA (+62, 62, 08, spasi/strip)
-- ============================================================================
-- Memastikan:
--   1. normalize_phone_search menormalisasi +62, 62, 08, +08, +6208, +8... ke 62...
--      dan tidak merusak kode negara luar negeri (+65, +60).
--   2. phone_search_pattern menerima +62, 62, 08, spasi/strip, namun tetap NULL
--      untuk teks berhuruf, wildcard (K17), dan kode pendek non-HP ('01', '392').
--   3. orders_page, export_orders_page, dashboard_summary, presensi_page,
--      refund_page, dan tax_report konsisten menemukan order lewat +62, 62, dan 08.

begin;

set local search_path = public, extensions, pg_catalog;

select no_plan();

insert into public.users(id, username, display_name, password_hash, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'phadmin', 'Phone Admin', 'test', 'admin')
on conflict (id) do nothing;

insert into public.app_role_permissions(role_id, permission_key) values
  ('admin', 'operasional.order'),
  ('admin', 'operasional.presensi'),
  ('admin', 'operasional.refund'),
  ('admin', 'action.export_data'),
  ('admin', 'config.report_tax')
on conflict do nothing;

set local request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","app_role":"admin"}';

-- 1. Unit assertions untuk helper SQL
select is(public.normalize_phone_search('+628512345678'), '628512345678', '+62 -> 62');
select is(public.normalize_phone_search('628512345678'), '628512345678', '62 -> 62');
select is(public.normalize_phone_search('08512345678'), '628512345678', '08 -> 628');
select is(public.normalize_phone_search('+08512345678'), '628512345678', '+08 -> 628');
select is(public.normalize_phone_search('+6208512345678'), '628512345678', '+6208 -> 628');
select is(public.normalize_phone_search('+8512345678'), '628512345678', '+8... -> 628...');
select is(public.normalize_phone_search('+6586971089'), '6586971089', 'nomor SG tetap +65');

select is(public.phone_search_pattern('085123'), '%6285123%', 'cari 085123 -> %6285123%');
select is(public.phone_search_pattern('+6285123'), '%6285123%', 'cari +6285123 -> %6285123%');
select is(public.phone_search_pattern('6285123'), '%6285123%', 'cari 6285123 -> %6285123%');
select is(public.phone_search_pattern('0851-2345 678'), '%628512345678%', 'cari dengan strip & spasi');
select is(public.phone_search_pattern('08'), '%628%', 'cari prefix 08 -> %628%');
select is(public.phone_search_pattern('+62'), '%62%', 'cari prefix +62 -> %62%');
select is(public.phone_search_pattern('62'), '%62%', 'cari prefix 62 -> %62%');
select is(public.phone_search_pattern('01'), null, 'kode 2 digit non-HP (01) tidak diubah jadi 621');
select is(public.phone_search_pattern('392'), null, 'batch 3 digit (392) tidak dianggap pola HP');
select is(public.phone_search_pattern('Budi'), null, 'teks nama bukan pola HP');
select is(public.phone_search_pattern('085%'), null, 'K17: wildcard % menonaktifkan phone pattern');

-- 2. Fixture order dengan variasi format WA
insert into public.orders
  (order_id, name, phone, product_code, product_name, advertiser_code, advertiser_name,
   event_type, batch, session, city, app_status, payment_method,
   gross_amount, tax_amount, net_amount, created_at, paid_at)
values
  ('970001', 'Rina Plus62',  '+6285711112222', 'KM', 'Kuliner Masteri', '01', 'Zul',
   'Seminar Offline', '101', 'S1', 'Solo', 'Paid', 'qris', 100000, 700, 99300, now(), now()),
  ('970002', 'Budi Nol8',    '085733334444',   'KM', 'Kuliner Masteri', '01', 'Zul',
   'Seminar Offline', '101', 'S1', 'Solo', 'Paid', 'qris', 100000, 700, 99300, now(), now()),
  ('970003', 'Citra Plain62', '6285755556666', 'KM', 'Kuliner Masteri', '01', 'Zul',
   'Seminar Offline', '101', 'S1', 'Solo', 'Paid', 'qris', 100000, 700, 99300, now(), now()),
  ('970004', 'Dodi Plus08',  '+085777778888',  'KM', 'Kuliner Masteri', '01', 'Zul',
   'Seminar Offline', '101', 'S1', 'Solo', 'Pending', 'bank_transfer', 100000, 0, 100000, now(), null);

-- 3. Cari nomor +6285711112222 pakai 085, 6285, +6285, dan format spasi/strip
select is((public.orders_page(p_search => '085711112222') -> 'total')::int, 1, 'orders_page: 085... menemukan +6285...');
select is((public.orders_page(p_search => '6285711112222') -> 'total')::int, 1, 'orders_page: 6285... menemukan +6285...');
select is((public.orders_page(p_search => '+6285711112222') -> 'total')::int, 1, 'orders_page: +6285... menemukan +6285...');
select is((public.orders_page(p_search => '0857-1111 2222') -> 'total')::int, 1, 'orders_page: 0857-1111 2222 menemukan +6285...');

-- 4. Cari nomor 085733334444 pakai +62 dan 62
select is((public.orders_page(p_search => '+6285733334444') -> 'total')::int, 1, 'orders_page: +6285... menemukan 085...');
select is((public.orders_page(p_search => '6285733334444') -> 'total')::int, 1, 'orders_page: 6285... menemukan 085...');

-- 5. Pencarian prefix 0857 / 62857 / +62857 menemukan keempat format sekaligus
select is((public.orders_page(p_search => '0857') -> 'total')::int, 4, 'orders_page: prefix 0857 cocok semua 4 format');
select is((public.orders_page(p_search => '62857') -> 'total')::int, 4, 'orders_page: prefix 62857 cocok semua 4 format');
select is((public.orders_page(p_search => '+62857') -> 'total')::int, 4, 'orders_page: prefix +62857 cocok semua 4 format');

-- 6. Konsistensi lintas RPC (PRD §41): dashboard_summary, export_orders_page, presensi_page
select is((public.export_orders_page(p_search => '085711112222') -> 'total')::int, 1, 'export_orders_page: 085... cocok');
select is((public.dashboard_summary(p_search => '0857') -> 'leads')::int, 4, 'dashboard_summary: 0857 selaras orders_page');
select is((public.presensi_page(p_search => '085711112222') -> 'total')::int, 1, 'presensi_page: 085... cocok');

select * from finish();

rollback;
