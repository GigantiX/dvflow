-- 20261216100000_landing_pages_and_media.sql
--
-- Fitur Landing Page (`lp.divination.my.id/<kodepengiklan>/<slug>`) & Galeri Media R2.
-- 100% additive: tidak mengubah tabel/kolom/RPC existing `dvflow`.
-- `schema_version()` melompat langsung ke 103 agar kompatibel penuh dengan database
-- produksi bersama `dvflow` yang saat ini berada pada versi 102.

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 103 $$;

-- ---------------------------------------------------------------------------
-- 1. Hak akses modul Landing Page (`operasional.landing_page`)
-- ---------------------------------------------------------------------------
insert into public.app_permissions (key, name, module, description, sort_order)
values (
  'operasional.landing_page',
  'Landing Page',
  'operasional',
  'Mengelola Landing Page (HTML & Gambar) serta Galeri Media R2',
  8
)
on conflict (key) do update set
  name = excluded.name,
  module = excluded.module,
  description = excluded.description,
  sort_order = excluded.sort_order;

insert into public.app_role_permissions (role_id, permission_key)
select r.id, 'operasional.landing_page'
from public.app_roles r
where r.id in ('developer', 'owner', 'manajer', 'admin', 'advertiser')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Galeri Media R2 (`lp_media_assets`) — deduplikasi SHA-256 + filter pengupload
-- ---------------------------------------------------------------------------
create table public.lp_media_assets (
  id uuid primary key default gen_random_uuid(),
  r2_key text not null unique,
  sha256 text not null unique,
  title text not null,
  original_filename text not null,
  content_type text not null,
  size_bytes integer not null,
  width integer,
  height integer,
  uploaded_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint lp_media_assets_r2_key_check check (btrim(r2_key) <> '' and length(r2_key) <= 300),
  constraint lp_media_assets_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint lp_media_assets_title_check check (btrim(title) <> '' and length(title) <= 160),
  constraint lp_media_assets_filename_check check (btrim(original_filename) <> '' and length(original_filename) <= 255),
  constraint lp_media_assets_content_type_check check (
    content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')
  ),
  constraint lp_media_assets_size_check check (size_bytes > 0 and size_bytes <= 10485760),
  constraint lp_media_assets_dimensions_check check (
    (width is null or width > 0) and (height is null or height > 0)
  )
);

create index lp_media_assets_uploaded_by_idx
  on public.lp_media_assets (uploaded_by, created_at desc);
create index lp_media_assets_created_at_idx
  on public.lp_media_assets (created_at desc);

alter table public.lp_media_assets enable row level security;
revoke all on table public.lp_media_assets from public, anon, authenticated;
grant all on table public.lp_media_assets to service_role;

-- ---------------------------------------------------------------------------
-- 3. Daftar Landing Page (`landing_pages`) — unik per (advertiser_code, slug)
-- ---------------------------------------------------------------------------
create table public.landing_pages (
  id uuid primary key default gen_random_uuid(),
  advertiser_code text not null,
  slug text not null,
  title text not null,
  category text,
  mode text not null,
  status text not null default 'draft',
  pixel_code text,
  html_content text,
  image_config jsonb,
  referenced_media_ids uuid[] not null default '{}',
  last_commit_sha text,
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landing_pages_advertiser_code_check check (advertiser_code ~ '^[0-9]{2}$'),
  constraint landing_pages_slug_check check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 80
  ),
  constraint landing_pages_advertiser_slug_unique unique (advertiser_code, slug),
  constraint landing_pages_title_check check (btrim(title) <> '' and length(title) <= 160),
  constraint landing_pages_category_check check (
    category is null or (btrim(category) <> '' and length(category) <= 60)
  ),
  constraint landing_pages_mode_check check (mode in ('html', 'image')),
  constraint landing_pages_status_check check (status in ('draft', 'published')),
  constraint landing_pages_pixel_code_check check (pixel_code is null or length(pixel_code) <= 32768),
  constraint landing_pages_html_content_check check (html_content is null or length(html_content) <= 1048576)
);

create index landing_pages_advertiser_updated_idx
  on public.landing_pages (advertiser_code, updated_at desc);
create index landing_pages_category_lower_idx
  on public.landing_pages (lower(category))
  where category is not null;
create index landing_pages_created_by_idx
  on public.landing_pages (created_by);
create index landing_pages_updated_by_idx
  on public.landing_pages (updated_by);
create index landing_pages_referenced_media_gin_idx
  on public.landing_pages using gin (referenced_media_ids);

create trigger landing_pages_set_updated_at
  before update on public.landing_pages
  for each row execute function public.set_updated_at();

alter table public.landing_pages enable row level security;
revoke all on table public.landing_pages from public, anon, authenticated;
grant all on table public.landing_pages to service_role;

notify pgrst, 'reload schema';
