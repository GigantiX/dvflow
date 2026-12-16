-- Arsip Landing Page + CTA Jadwal Batch (`lp_cta_batches` & `lp_cta_sessions`).
begin;
set local search_path = public, extensions, pg_catalog;
select no_plan();

select ok(public.schema_version() >= 104, 'schema_version mencakup 104');

select is(has_table_privilege('authenticated', 'public.lp_cta_batches', 'select'), false,
  'lp_cta_batches tertutup untuk authenticated');
select is(has_table_privilege('authenticated', 'public.lp_cta_sessions', 'select'), false,
  'lp_cta_sessions tertutup untuk authenticated');

insert into public.lp_cta_batches (id, batch_key, advertiser_code, name)
values ('ff000000-0000-0000-0000-000000000201', 'shopee-b15', '01', 'Batch 15 Kelas Shopee');

insert into public.lp_cta_sessions (batch_id, sort_order, title, subtitle, checkout_url, status)
values
  ('ff000000-0000-0000-0000-000000000201', 0, 'Sesi 1 — Sabtu 20 Des', '10:00 WIB • Jakarta', 'https://orderonline.id/shopee-s1', 'open'),
  ('ff000000-0000-0000-0000-000000000201', 1, 'Sesi 2 — Minggu 21 Des', '13:00 WIB • Bandung', 'https://orderonline.id/shopee-s2', 'sold_out'),
  ('ff000000-0000-0000-0000-000000000201', 2, 'Sesi 3 — Cadangan', null, 'https://orderonline.id/shopee-s3', 'hidden');

select is((select count(*)::int from public.lp_cta_sessions where batch_id = 'ff000000-0000-0000-0000-000000000201'), 3,
  '3 sesi tersimpan dengan status open/sold_out/hidden');

select throws_ok($$
  insert into public.lp_cta_sessions (batch_id, title, checkout_url)
  values ('ff000000-0000-0000-0000-000000000201', 'XSS', 'javascript:alert(1)')
$$, '23514', null, 'checkout_url non-https ditolak');

-- Status archived + cta_batch_id di landing_pages
insert into public.landing_pages (advertiser_code, slug, title, mode, status, archived_at, cta_batch_id, cta_sticky_enabled)
values ('01', 'arsip-test', 'LP Arsip', 'html', 'archived', now(), 'ff000000-0000-0000-0000-000000000201', true);

select is((select status from public.landing_pages where advertiser_code = '01' and slug = 'arsip-test'), 'archived',
  'status archived diterima di landing_pages');

-- Hapus batch CTA otomatis mengosongkan cta_batch_id di landing_pages (set null) & cascade sessions
delete from public.lp_cta_batches where id = 'ff000000-0000-0000-0000-000000000201';
select is((select count(*)::int from public.lp_cta_sessions where batch_id = 'ff000000-0000-0000-0000-000000000201'), 0,
  'hapus batch ikut menghapus sesi (cascade)');
select is((select cta_batch_id is null from public.landing_pages where advertiser_code = '01' and slug = 'arsip-test'), true,
  'hapus batch mengatur cta_batch_id LP menjadi null');

select * from finish();
rollback;
