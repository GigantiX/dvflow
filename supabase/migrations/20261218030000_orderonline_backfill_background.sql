-- 20261218030000_orderonline_backfill_background.sql
--
-- State progres backfill background OrderOnline per koneksi (`schema_version` 121 -> 122).
-- 100% additive & hanya menyentuh tabel internal `public.orderonline_sync_state`
-- sehingga aman 100% untuk shared-DB bersama `dvflow.pages.dev`.

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 122 $$;

alter table public.orderonline_sync_state
  add column if not exists backfill_active boolean not null default false,
  add column if not exists backfill_floor_at timestamptz,
  add column if not exists backfill_page integer not null default 1,
  add column if not exists backfill_skip_order_ids jsonb not null default '[]'::jsonb,
  add column if not exists backfill_scanned integer not null default 0,
  add column if not exists backfill_synced integer not null default 0,
  add column if not exists backfill_completed_at timestamptz;

alter table public.orderonline_sync_state
  drop constraint if exists orderonline_sync_state_backfill_page_pos;
alter table public.orderonline_sync_state
  add constraint orderonline_sync_state_backfill_page_pos
  check (backfill_page >= 1);

alter table public.orderonline_sync_state
  drop constraint if exists orderonline_sync_state_backfill_skip_is_array;
alter table public.orderonline_sync_state
  add constraint orderonline_sync_state_backfill_skip_is_array
  check (jsonb_typeof(backfill_skip_order_ids) = 'array');

drop index if exists public.orderonline_sync_state_schedule_idx;
create index orderonline_sync_state_schedule_idx
  on public.orderonline_sync_state (needs_catchup desc, backfill_active desc, last_checked_at asc nulls first);

notify pgrst, 'reload schema';
