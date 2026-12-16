-- 20261217020000_lp_and_cta_product_scope.sql
--
-- Menambahkan kolom `product_code` pada `landing_pages` dan `lp_cta_batches`
-- agar Landing Page dan CTA Section mengikuti filter Global Product Scope
-- serta penegakan akses produk per user (`user_product_access`).
-- `lp_media_assets` sengaja TIDAK diberi `product_code` agar Galeri Media R2
-- tetap lintas produk.
-- 100% additive (`schema_version` 115 -> 116).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 116 $$;

-- ---------------------------------------------------------------------------
-- 1. Kolom `product_code` + indeks parsial pada `landing_pages`
-- ---------------------------------------------------------------------------
alter table public.landing_pages
  add column if not exists product_code text
    references public.products (code) on update cascade on delete set null;

alter table public.landing_pages
  drop constraint if exists landing_pages_product_code_check;

alter table public.landing_pages
  add constraint landing_pages_product_code_check
  check (product_code is null or (btrim(product_code) <> '' and length(product_code) <= 32));

create index if not exists landing_pages_product_updated_idx
  on public.landing_pages (product_code, updated_at desc)
  where product_code is not null;

-- ---------------------------------------------------------------------------
-- 2. Kolom `product_code` + indeks parsial pada `lp_cta_batches`
-- ---------------------------------------------------------------------------
alter table public.lp_cta_batches
  add column if not exists product_code text
    references public.products (code) on update cascade on delete set null;

alter table public.lp_cta_batches
  drop constraint if exists lp_cta_batches_product_code_check;

alter table public.lp_cta_batches
  add constraint lp_cta_batches_product_code_check
  check (product_code is null or (btrim(product_code) <> '' and length(product_code) <= 32));

create index if not exists lp_cta_batches_product_updated_idx
  on public.lp_cta_batches (product_code, updated_at desc)
  where product_code is not null;

notify pgrst, 'reload schema';
