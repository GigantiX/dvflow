-- 55_fonnte_fu_6_slots_per_advertiser.sql
-- Verifikasi migrasi 106: 6 slot FU per Advertiser + Default Produk, wa_fu_devices, & follow_up_dispatches.
begin;
select plan(9);

select is(public.schema_version(), 106, 'schema_version berada di 106');
select has_column('public', 'follow_up_templates', 'advertiser_id', 'follow_up_templates punya kolom advertiser_id');
select has_column('public', 'follow_up_templates', 'label', 'follow_up_templates punya kolom label');
select has_function('public', 'save_follow_up_templates_v2', 'RPC save_follow_up_templates_v2 tersedia');
select has_table('public', 'wa_fu_devices', 'tabel wa_fu_devices tersedia');
select has_table('public', 'follow_up_dispatches', 'tabel follow_up_dispatches tersedia');

select is(
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'wa_fu_devices'),
  true,
  'RLS aktif pada wa_fu_devices'
);

select is(
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'follow_up_dispatches'),
  true,
  'RLS aktif pada follow_up_dispatches'
);

select is(
  has_table_privilege('authenticated', 'public.wa_fu_devices', 'SELECT'),
  false,
  'authenticated tidak bisa SELECT wa_fu_devices'
);

select * from finish();
rollback;
