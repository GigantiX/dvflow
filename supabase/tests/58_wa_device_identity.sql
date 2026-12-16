-- 58_wa_device_identity.sql
-- Verifikasi migrasi 112: kolom identitas nomor WA di wa_bot_settings & last_error di wa_fu_devices.
begin;
select plan(11);

select ok(public.schema_version() >= 112, 'schema_version minimal 112');
select has_column('public', 'wa_bot_settings', 'device_label', 'wa_bot_settings punya kolom device_label');
select has_column('public', 'wa_bot_settings', 'device_number', 'wa_bot_settings punya kolom device_number');
select has_column('public', 'wa_bot_settings', 'device_name', 'wa_bot_settings punya kolom device_name');
select has_column('public', 'wa_bot_settings', 'device_status', 'wa_bot_settings punya kolom device_status');
select has_column('public', 'wa_bot_settings', 'last_error', 'wa_bot_settings punya kolom last_error');
select has_column('public', 'wa_bot_settings', 'last_checked_at', 'wa_bot_settings punya kolom last_checked_at');
select has_column('public', 'wa_fu_devices', 'last_error', 'wa_fu_devices punya kolom last_error');

select is(
  has_table_privilege('authenticated', 'public.wa_bot_settings', 'SELECT'),
  false,
  'authenticated tidak bisa SELECT wa_bot_settings'
);

select is(
  has_table_privilege('authenticated', 'public.wa_fu_devices', 'SELECT'),
  false,
  'authenticated tidak bisa SELECT wa_fu_devices'
);

select throws_ok(
  $$
    insert into public.wa_bot_settings (id, device_label)
    values (1, '   ')
    on conflict (id) do update set device_label = excluded.device_label
  $$,
  '23514',
  null,
  'device_label spasi saja ditolak check constraint'
);

select * from finish();
rollback;
