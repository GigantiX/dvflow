-- 66_orderonline_backfill_background.sql
-- Verifikasi migrasi 122: kolom progres backfill background pada `public.orderonline_sync_state`.
begin;
select plan(7);

select is(public.schema_version(), 122, 'schema_version berada di 122');
select has_column('public', 'orderonline_sync_state', 'backfill_active', 'kolom backfill_active tersedia');
select has_column('public', 'orderonline_sync_state', 'backfill_floor_at', 'kolom backfill_floor_at tersedia');
select has_column('public', 'orderonline_sync_state', 'backfill_page', 'kolom backfill_page tersedia');
select has_column('public', 'orderonline_sync_state', 'backfill_skip_order_ids', 'kolom backfill_skip_order_ids tersedia');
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
