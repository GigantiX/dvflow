-- 59_wa_broadcast_queue.sql
-- Verifikasi migrasi 113: dukungan Broadcast Manual (slot = 0, trigger_source = 'broadcast') pada follow_up_queue & follow_up_dispatches.
begin;
select plan(8);

select ok(public.schema_version() >= 113, 'schema_version minimal 113');
select has_column('public', 'follow_up_queue', 'broadcast_id', 'follow_up_queue punya kolom broadcast_id');
select has_column('public', 'follow_up_queue', 'broadcast_title', 'follow_up_queue punya kolom broadcast_title');
select has_index('public', 'follow_up_queue', 'fu_queue_active_dedupe_idx', 'indeks dedupe aktif F1-F6 tersedia');
select has_index('public', 'follow_up_queue', 'fu_queue_broadcast_dedupe_idx', 'indeks dedupe aktif broadcast tersedia');

select is(
  has_table_privilege('authenticated', 'public.follow_up_queue', 'SELECT'),
  false,
  'authenticated tetap tidak bisa SELECT follow_up_queue'
);

select is(
  has_table_privilege('authenticated', 'public.follow_up_dispatches', 'SELECT'),
  false,
  'authenticated tetap tidak bisa SELECT follow_up_dispatches'
);

select throws_ok(
  $$
    insert into public.follow_up_queue (product_code, order_id, slot, priority, trigger_source)
    values ('TEST', 'NONEXISTENT', 7, 30, 'broadcast')
  $$,
  '23514',
  null,
  'slot di luar 0..6 ditolak check constraint'
);

select * from finish();
rollback;
