-- 63_orderonline_sync_state.sql
-- Verifikasi migrasi tabel `orderonline_sync_state` (`schema_version = 118`).
begin;
select plan(6);

select is(public.schema_version(), 118, 'schema_version berada di 118');
select has_table('public', 'orderonline_sync_state', 'tabel orderonline_sync_state tersedia');
select has_column('public', 'orderonline_sync_state', 'api_jwt_encrypted', 'kolom api_jwt_encrypted tersedia');
select has_column('public', 'orderonline_sync_state', 'needs_catchup', 'kolom needs_catchup tersedia');
select is(
  (select not has_table_privilege('anon', 'public.orderonline_sync_state', 'SELECT')),
  true,
  'anon tidak dapat membaca orderonline_sync_state'
);
select is(
  (select not has_table_privilege('authenticated', 'public.orderonline_sync_state', 'SELECT')),
  true,
  'authenticated tidak dapat membaca orderonline_sync_state'
);

select * from finish();
rollback;
