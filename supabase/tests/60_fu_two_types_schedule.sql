-- 60_fu_two_types_schedule.sql
-- Verifikasi migrasi 114: 2 tipe FU (Welcome/Paid otomatis vs FU-1..FU-4 terjadwal Jam <48j / Hari >=2h WIB) + trigger on conflict.
begin;
select plan(10);

select ok(public.schema_version() >= 114, 'schema_version minimal 114');
select has_column('public', 'follow_up_auto_rules', 'schedule_mode', 'follow_up_auto_rules punya kolom schedule_mode');
select has_column('public', 'follow_up_auto_rules', 'schedule_value', 'follow_up_auto_rules punya kolom schedule_value');
select has_column('public', 'follow_up_auto_rules', 'send_time', 'follow_up_auto_rules punya kolom send_time');

-- Valid: slot 1 Welcome (Pending instant), slot 2 Paid (Paid instant), slot 3 FU-1 (6 jam), slot 4 FU-2 (H+2 jam 09:00)
select lives_ok(
  $$
    insert into public.follow_up_auto_rules (product_code, trigger_status, slot, schedule_mode, schedule_value, send_time, delay_minutes, is_active)
    values
      ('TEST114', 'Pending', 1, 'instant', 0, null, 0, true),
      ('TEST114', 'Paid', 2, 'instant', 0, null, 0, true),
      ('TEST114', 'Pending', 3, 'hours', 6, null, 360, true),
      ('TEST114', 'Pending', 4, 'days', 2, time '09:00', 2880, true)
  $$,
  'aturan Welcome, Paid, FU-1 (6 jam), dan FU-2 (H+2 09:00) diterima'
);

-- Invalid: slot 1 dengan status Paid ditolak
select throws_ok(
  $$
    insert into public.follow_up_auto_rules (product_code, trigger_status, slot, schedule_mode, schedule_value, send_time, delay_minutes, is_active)
    values ('TEST114B', 'Paid', 1, 'instant', 0, null, 0, true)
  $$,
  '23514',
  null,
  'slot 1 Welcome wajib trigger_status Pending'
);

-- Invalid: mode hours dengan 48 jam ditolak (harus < 48 jam -> 1..47)
select throws_ok(
  $$
    insert into public.follow_up_auto_rules (product_code, trigger_status, slot, schedule_mode, schedule_value, send_time, delay_minutes, is_active)
    values ('TEST114B', 'Pending', 3, 'hours', 48, null, 2880, true)
  $$,
  '23514',
  null,
  'mode hours >= 48 jam ditolak'
);

-- Invalid: mode days dengan 1 hari ditolak (harus >= 2 hari -> 2..30)
select throws_ok(
  $$
    insert into public.follow_up_auto_rules (product_code, trigger_status, slot, schedule_mode, schedule_value, send_time, delay_minutes, is_active)
    values ('TEST114B', 'Pending', 4, 'days', 1, time '09:00', 1440, true)
  $$,
  '23514',
  null,
  'mode days < 2 hari ditolak'
);

-- Trigger test: insert order Pending -> enqueue slot 1 (priority 20), slot 3 (priority 30), slot 4 (priority 30)
insert into public.orders (order_id, source, product_code, app_status, quantity)
values ('TEST114-ORD-1', 'orderonline', 'TEST114', 'Pending', 1);

select is(
  (select count(*)::integer from public.follow_up_queue where order_id = 'TEST114-ORD-1' and status = 'queued'),
  3,
  'order Pending baru memicu enqueue Welcome, FU-1, dan FU-2'
);

-- Update ke Paid -> batalkan semua antrean Pending dan enqueue Paid (slot 2, priority 10)
update public.orders set app_status = 'Paid' where order_id = 'TEST114-ORD-1';

select is(
  (select count(*)::integer from public.follow_up_queue where order_id = 'TEST114-ORD-1' and slot = 2 and status = 'queued' and priority = 10),
  1,
  'transisi ke Paid memicu enqueue slot 2 Paid priority 10'
);

select * from finish();
rollback;
