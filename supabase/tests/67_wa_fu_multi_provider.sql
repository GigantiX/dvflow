-- 67_wa_fu_multi_provider.sql
-- Verifikasi migrasi 123: multi-provider WA Gateway (`fonnte` | `woowa`) & `next_allowed_at`.
begin;
select plan(8);

select is(public.schema_version(), 123, 'schema_version berada di 123');
select has_column('public', 'wa_fu_devices', 'provider', 'kolom provider pada wa_fu_devices tersedia');
select has_column('public', 'wa_fu_devices', 'provider_base_url', 'kolom provider_base_url tersedia');
select has_column('public', 'wa_fu_devices', 'next_allowed_at', 'kolom next_allowed_at tersedia');
select has_column('public', 'follow_up_dispatches', 'provider', 'kolom provider pada follow_up_dispatches tersedia');
select col_default_is('public', 'wa_fu_devices', 'provider', 'fonnte', 'default provider wa_fu_devices adalah fonnte');
select is(
  (select not has_table_privilege('anon', 'public.wa_fu_devices', 'SELECT')),
  true,
  'anon tidak dapat membaca wa_fu_devices'
);
select is(
  (select not has_table_privilege('authenticated', 'public.wa_fu_devices', 'SELECT')),
  true,
  'authenticated tidak dapat membaca wa_fu_devices'
);

select * from finish();
rollback;
