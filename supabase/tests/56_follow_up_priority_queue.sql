-- 56_follow_up_priority_queue.sql
-- Verifikasi migrasi 107: Priority Queue FU per produk, delay 15-25 detik, auto-rules, & fail-safe trigger.
begin;
select plan(9);

select is(public.schema_version(), 107, 'schema_version berada di 107');
select has_table('public', 'follow_up_queue_settings', 'tabel follow_up_queue_settings tersedia');
select has_table('public', 'follow_up_auto_rules', 'tabel follow_up_auto_rules tersedia');
select has_table('public', 'follow_up_queue', 'tabel follow_up_queue tersedia');
select has_function('public', 'claim_next_follow_up_job', 'RPC claim_next_follow_up_job tersedia');
select has_trigger('public', 'orders', 'orders_enqueue_follow_up_trigger', 'trigger orders_enqueue_follow_up_trigger terpasang');

select is(
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'follow_up_queue'),
  true,
  'RLS aktif pada follow_up_queue'
);

select is(
  has_table_privilege('authenticated', 'public.follow_up_queue', 'SELECT'),
  false,
  'authenticated tidak bisa SELECT follow_up_queue'
);

select is(
  has_table_privilege('authenticated', 'public.follow_up_auto_rules', 'SELECT'),
  false,
  'authenticated tidak bisa SELECT follow_up_auto_rules'
);

select * from finish();
rollback;
