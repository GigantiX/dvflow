-- 54_cta_templates_and_schedule_fields.sql
-- Verifikasi migrasi template CTA Section (card-clean, ticket-pass, milestone), Light/Dark mode,
-- tabel pengaturan default `lp_cta_settings`, dan field jadwal terpisah pada `lp_cta_sessions`.
begin;
select plan(8);

select is(public.schema_version(), 105, 'schema_version berada di 105');

select has_column('public', 'lp_cta_batches', 'template_key', 'lp_cta_batches punya kolom template_key');
select has_column('public', 'lp_cta_batches', 'theme_mode', 'lp_cta_batches punya kolom theme_mode');
select has_column('public', 'lp_cta_sessions', 'event_date_label', 'lp_cta_sessions punya kolom event_date_label');
select has_column('public', 'lp_cta_sessions', 'event_time_label', 'lp_cta_sessions punya kolom event_time_label');
select has_column('public', 'lp_cta_sessions', 'event_location', 'lp_cta_sessions punya kolom event_location');
select has_table('public', 'lp_cta_settings', 'tabel lp_cta_settings tersedia');

select is(
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'lp_cta_settings'),
  true,
  'RLS aktif pada lp_cta_settings'
);

select * from finish();
rollback;
