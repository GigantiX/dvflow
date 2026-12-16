-- 62_cta_session_orderonline_tracking.sql
-- Verifikasi migrasi kolom `is_orderonline` pada `lp_cta_sessions`.
begin;
select plan(3);

select is(public.schema_version(), 117, 'schema_version berada di 117');
select has_column('public', 'lp_cta_sessions', 'is_orderonline', 'lp_cta_sessions punya kolom is_orderonline');
select col_default_is('public', 'lp_cta_sessions', 'is_orderonline', 'false', 'default is_orderonline adalah false');

select * from finish();
rollback;
