-- 64_wa_fu_full_variables.sql
-- Verifikasi migrasi 120: checkout_meta, cache profil OrderOnline, batch/session_code
-- di event_calendar, Master Toggle Auto-FU (default false), & kompatibilitas dvflow.
begin;
select plan(15);

select is(public.schema_version(), 120, 'schema_version berada di 120');
select has_column('public', 'orders', 'checkout_meta', 'orders punya kolom checkout_meta');
select has_column('public', 'orders', 'payment_link_url', 'orders punya kolom payment_link_url');
select has_column('public', 'orderonline_connections', 'oo_username', 'orderonline_connections punya kolom oo_username');
select has_column('public', 'orderonline_connections', 'oo_bank_accounts', 'orderonline_connections punya kolom oo_bank_accounts');
select has_column('public', 'orderonline_connections', 'oo_profile_synced_at', 'orderonline_connections punya kolom oo_profile_synced_at');
select has_column('public', 'event_calendar', 'batch', 'event_calendar punya kolom batch');
select has_column('public', 'event_calendar', 'session_code', 'event_calendar punya kolom session_code');

select is(
  (select value_text from public.app_settings where key = 'follow_up_master_enabled'),
  'false',
  'follow_up_master_enabled default adalah false'
);

-- Siapkan aturan auto-FU aktif untuk produk uji TEST120
insert into public.follow_up_auto_rules (product_code, trigger_status, slot, schedule_mode, schedule_value, send_time, delay_minutes, is_active)
values
  ('TEST120', 'Pending', 1, 'instant', 0, null, 0, true),
  ('TEST120', 'Paid', 2, 'instant', 0, null, 0, true),
  ('TEST120', 'Pending', 3, 'hours', 3, null, 180, true);

-- 1. Saat Master Toggle OFF (default): order baru TIDAK masuk antrean otomatis
insert into public.orders (order_id, source, product_code, app_status, quantity)
values ('TEST120-OFF-1', 'orderonline', 'TEST120', 'Pending', 1);

select is(
  (select count(*)::integer from public.follow_up_queue where order_id = 'TEST120-OFF-1'),
  0,
  'saat follow_up_master_enabled = false, order baru tidak masuk antrean auto-FU'
);

-- 2. Saat Master Toggle OFF, order yang sudah punya antrean Pending tetap di-cancel saat berubah jadi Paid
insert into public.follow_up_queue (product_code, order_id, slot, priority, trigger_source, expected_order_status, status, scheduled_at)
values ('TEST120', 'TEST120-OFF-1', 1, 20, 'auto_pending', 'Pending', 'queued', now());

update public.orders set app_status = 'Paid' where order_id = 'TEST120-OFF-1';

select is(
  (select status from public.follow_up_queue where order_id = 'TEST120-OFF-1' and slot = 1),
  'cancelled',
  'saat Master Toggle OFF, transisi ke Paid tetap membatalkan antrean Pending'
);

select is(
  (select count(*)::integer from public.follow_up_queue where order_id = 'TEST120-OFF-1' and slot = 2),
  0,
  'saat Master Toggle OFF, transisi ke Paid tidak enqueue slot 2 baru'
);

-- 3. Aktifkan Master Toggle -> upsert_order_webhook (pola 2-langkah INSERT -> UPDATE) menyimpan checkout_meta, payment_link_url, dan enqueue auto-FU
update public.app_settings set value_text = 'true' where key = 'follow_up_master_enabled';

select lives_ok(
  $$
    select public.upsert_order_webhook(jsonb_build_object(
      'orderId', 'TEST120-ON-1',
      'customerName', 'Budi',
      'phone', '+628123456789',
      'productRaw', 'TEST120 - Raw',
      'rawStatus', 'pending',
      'appStatus', 'Pending',
      'paymentMethod', 'instant',
      'paymentIdentifier', 'bca_va',
      'paymentLinkUrl', 'https://payments.orderonline.id/?uid=u1&sub=s1',
      'checkoutMeta', jsonb_build_object('oo_user_id', 'u1', 'oo_submission_id', 's1', 'unique_code', 123),
      'grossAmount', 150123,
      'parse', jsonb_build_object(
        'status', 'valid',
        'productCode', 'TEST120',
        'productName', 'Produk Test 120',
        'advertiserCode', '01',
        'advertiserName', 'Adv 1',
        'eventType', 'Seminar Offline',
        'batch', '10',
        'session', 'S1',
        'city', 'Solo'
      )
    ))
  $$,
  'upsert_order_webhook menerima paymentLinkUrl & checkoutMeta'
);

select is(
  (select payment_link_url from public.orders where order_id = 'TEST120-ON-1'),
  'https://payments.orderonline.id/?uid=u1&sub=s1',
  'payment_link_url tersimpan di orders'
);

select is(
  (select count(*)::integer from public.follow_up_queue where order_id = 'TEST120-ON-1' and status = 'queued'),
  2,
  'saat Master Toggle ON, upsert_order_webhook Pending men-enqueue Welcome & FU-1'
);

select * from finish();
rollback;
