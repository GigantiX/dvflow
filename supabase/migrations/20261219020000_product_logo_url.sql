-- 20261219020000_product_logo_url.sql
--
-- Kolom opsional `logo_url` pada `public.products` untuk menampilkan logo produk
-- di layar pilih produk (ProductPickerGrid) tanpa kode produk.
-- Disimpan di R2 CDN (`cdn-divination` / `product-logos/<product_id>/...`).
--
-- 100% additive & aman untuk shared-DB bersama `dvflow.pages.dev`:
--   * kolom baru bersifat nullable (`text`, default `NULL`);
--   * tidak mengubah trigger `products_validate_master` (update non-`code` tetap diizinkan).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 124 $$;

alter table public.products
  add column if not exists logo_url text;

alter table public.products
  drop constraint if exists products_logo_url_check;
alter table public.products
  add constraint products_logo_url_check
  check (logo_url is null or (btrim(logo_url) <> '' and char_length(logo_url) <= 500));

notify pgrst, 'reload schema';
