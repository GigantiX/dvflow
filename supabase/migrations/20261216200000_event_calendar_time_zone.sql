-- 20261216200000_event_calendar_time_zone.sql
--
-- Tambah kolom `time_zone` (`WIB` / `WITA` / `WIT`, default `'WIB'`) pada `public.event_calendar`
-- agar jadwal Kalender Event, auto-fill Follow-Up, dan import CTA Section mendukung seluruh
-- zona waktu Indonesia secara akurat.
-- 100% additive & aman untuk shared database `dvflow.pages.dev` (insert lama otomatis mendapat `'WIB'`).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 108 $$;

alter table public.event_calendar
  add column if not exists time_zone text not null default 'WIB'
  constraint event_calendar_time_zone_check check (time_zone in ('WIB', 'WITA', 'WIT'));

notify pgrst, 'reload schema';
