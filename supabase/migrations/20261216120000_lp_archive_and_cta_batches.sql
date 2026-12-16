-- 20261216120000_lp_archive_and_cta_batches.sql
--
-- 1. Menambah status 'archived' + kolom `archived_at` & relasi `cta_batch_id` pada `landing_pages`.
-- 2. Menambah fitur CTA Jadwal Batch (`lp_cta_batches` & `lp_cta_sessions`) untuk embed dinamis
--    di Landing Page internal maupun eksternal, dengan toggle Open / Sold Out / Hidden ramah HP
--    serta impor jadwal opsional dari `event_calendar`.
-- 100% additive terhadap tabel `dvflow` lama (`schema_version` 103 -> 104).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 104 $$;

-- ---------------------------------------------------------------------------
-- 1. Tabel Batch CTA Jadwal (`lp_cta_batches`)
-- ---------------------------------------------------------------------------
create table public.lp_cta_batches (
  id uuid primary key default gen_random_uuid(),
  batch_key text not null unique,
  advertiser_code text not null,
  name text not null,
  heading text not null default 'Pilih Jadwal yang Tersedia',
  subheading text,
  default_button_text text not null default 'Daftar Sekarang',
  accent_color text not null default '#2563eb',
  status text not null default 'active',
  archived_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lp_cta_batches_key_check check (
    batch_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(batch_key) between 2 and 60
  ),
  constraint lp_cta_batches_advertiser_code_check check (advertiser_code ~ '^[0-9]{2}$'),
  constraint lp_cta_batches_name_check check (btrim(name) <> '' and length(name) <= 160),
  constraint lp_cta_batches_heading_check check (btrim(heading) <> '' and length(heading) <= 160),
  constraint lp_cta_batches_subheading_check check (subheading is null or length(subheading) <= 300),
  constraint lp_cta_batches_button_text_check check (btrim(default_button_text) <> '' and length(default_button_text) <= 60),
  constraint lp_cta_batches_accent_color_check check (accent_color ~ '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$'),
  constraint lp_cta_batches_status_check check (status in ('active', 'archived'))
);

create index lp_cta_batches_advertiser_updated_idx
  on public.lp_cta_batches (advertiser_code, updated_at desc);
create index lp_cta_batches_created_by_idx
  on public.lp_cta_batches (created_by);
create index lp_cta_batches_updated_by_idx
  on public.lp_cta_batches (updated_by);

create trigger lp_cta_batches_set_updated_at
  before update on public.lp_cta_batches
  for each row execute function public.set_updated_at();

alter table public.lp_cta_batches enable row level security;
revoke all on table public.lp_cta_batches from public, anon, authenticated;
grant all on table public.lp_cta_batches to service_role;

-- ---------------------------------------------------------------------------
-- 2. Tabel Daftar Sesi / Jadwal per Batch (`lp_cta_sessions`)
-- ---------------------------------------------------------------------------
create table public.lp_cta_sessions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.lp_cta_batches (id) on delete cascade,
  sort_order integer not null default 0,
  title text not null,
  subtitle text,
  price_label text,
  original_price_label text,
  badge_text text,
  button_text text,
  checkout_url text not null,
  status text not null default 'open',
  source_event_id uuid references public.event_calendar (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lp_cta_sessions_title_check check (btrim(title) <> '' and length(title) <= 160),
  constraint lp_cta_sessions_subtitle_check check (subtitle is null or length(subtitle) <= 240),
  constraint lp_cta_sessions_price_check check (price_label is null or length(price_label) <= 60),
  constraint lp_cta_sessions_orig_price_check check (original_price_label is null or length(original_price_label) <= 60),
  constraint lp_cta_sessions_badge_check check (badge_text is null or length(badge_text) <= 60),
  constraint lp_cta_sessions_button_check check (button_text is null or (btrim(button_text) <> '' and length(button_text) <= 60)),
  constraint lp_cta_sessions_checkout_url_check check (checkout_url ~ '^https://' and length(checkout_url) <= 1000),
  constraint lp_cta_sessions_status_check check (status in ('open', 'sold_out', 'hidden'))
);

create index lp_cta_sessions_batch_order_idx
  on public.lp_cta_sessions (batch_id, sort_order asc, created_at asc);
create index lp_cta_sessions_source_event_idx
  on public.lp_cta_sessions (source_event_id)
  where source_event_id is not null;

create trigger lp_cta_sessions_set_updated_at
  before update on public.lp_cta_sessions
  for each row execute function public.set_updated_at();

alter table public.lp_cta_sessions enable row level security;
revoke all on table public.lp_cta_sessions from public, anon, authenticated;
grant all on table public.lp_cta_sessions to service_role;

-- ---------------------------------------------------------------------------
-- 3. Perluasan `landing_pages`: status 'archived', `archived_at`, & link CTA Batch
-- ---------------------------------------------------------------------------
alter table public.landing_pages
  drop constraint if exists landing_pages_status_check;

alter table public.landing_pages
  add constraint landing_pages_status_check check (status in ('draft', 'published', 'archived'));

alter table public.landing_pages
  add column if not exists archived_at timestamptz,
  add column if not exists cta_batch_id uuid references public.lp_cta_batches (id) on delete set null,
  add column if not exists cta_sticky_enabled boolean not null default false;

create index if not exists landing_pages_cta_batch_idx
  on public.landing_pages (cta_batch_id)
  where cta_batch_id is not null;

notify pgrst, 'reload schema';
