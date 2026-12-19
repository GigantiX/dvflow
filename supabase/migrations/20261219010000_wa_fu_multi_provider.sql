-- 20261219010000_wa_fu_multi_provider.sql
--
-- Dukungan multi-provider WA Gateway (Fonnte & WooWA) pada `wa_fu_devices` dan
-- `follow_up_dispatches`, plus cooldown per nomor fisik (`next_allowed_at`)
-- agar 10-15 nomor lintas produk dapat berjalan paralel aman (`schema_version` 122 -> 123).
--
-- 100% additive & kompatibel shared-DB `dvflow.pages.dev` lama:
--   * kolom baru memiliki default `'fonnte'` atau nullable;
--   * kolom `fonnte_token_encrypted` & `fonnte_message_id` tetap dipertahankan;
--   * RLS dan grants tetap tertutup dari `anon` & `authenticated` (`service_role` only).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 123 $$;

alter table public.wa_fu_devices
  add column if not exists provider text not null default 'fonnte',
  add column if not exists provider_base_url text,
  add column if not exists next_allowed_at timestamptz;

alter table public.wa_fu_devices
  drop constraint if exists wa_fu_devices_provider_check;
alter table public.wa_fu_devices
  add constraint wa_fu_devices_provider_check
  check (provider in ('fonnte', 'woowa'));

alter table public.follow_up_dispatches
  add column if not exists provider text not null default 'fonnte';

alter table public.follow_up_dispatches
  drop constraint if exists follow_up_dispatches_provider_check;
alter table public.follow_up_dispatches
  add constraint follow_up_dispatches_provider_check
  check (provider in ('fonnte', 'woowa'));

notify pgrst, 'reload schema';
