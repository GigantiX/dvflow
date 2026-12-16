-- 20261217030000_cta_session_orderonline_tracking.sql
--
-- Menambahkan flag `is_orderonline` pada `lp_cta_sessions` agar tombol CTA yang
-- mengarah ke halaman checkout OrderOnline (baik domain orderonline.id maupun
-- custom domain) otomatis mendapat class `oo-link` dan meneruskan parameter
-- cross-domain Meta CAPI (`fbclid`, `fbp`, `fbc`) + UTM (`utm_source`,
-- `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `utm_id`).
-- 100% additive (`schema_version` 116 -> 117).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 117 $$;

alter table public.lp_cta_sessions
  add column if not exists is_orderonline boolean not null default false;

notify pgrst, 'reload schema';
