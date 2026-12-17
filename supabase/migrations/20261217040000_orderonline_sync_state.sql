-- 20261217040000_orderonline_sync_state.sql
--
-- State cache JWT & jadwal backup re-check OrderOnline REST API per koneksi.
-- 100% additive & terpisah dari tabel `orders` / `orderonline_connections`
-- sehingga aman 100% untuk shared-DB bersama `dvflow.pages.dev` (`schema_version` 117 -> 118).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 118 $$;

create table public.orderonline_sync_state (
  connection_id uuid primary key references public.orderonline_connections (id) on delete cascade,
  api_jwt_encrypted text,
  api_jwt_expires_at timestamptz,
  last_checked_at timestamptz,
  last_synced_order_at timestamptz,
  needs_catchup boolean not null default false,
  cooldown_until timestamptz,
  last_missing_count integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now(),
  constraint orderonline_sync_state_missing_nonneg check (last_missing_count >= 0)
);

create index orderonline_sync_state_schedule_idx
  on public.orderonline_sync_state (needs_catchup desc, last_checked_at asc nulls first);

create trigger orderonline_sync_state_set_updated_at
  before update on public.orderonline_sync_state
  for each row execute function public.set_updated_at();

alter table public.orderonline_sync_state enable row level security;
revoke all on table public.orderonline_sync_state from public, anon, authenticated;
grant all on table public.orderonline_sync_state to service_role;
