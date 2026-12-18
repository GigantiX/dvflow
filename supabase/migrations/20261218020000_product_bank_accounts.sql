-- 20261218020000_product_bank_accounts.sql
--
-- Informasi rekening bank (`{bank_accounts}`) di level Produk (`public.products.bank_accounts`)
-- agar setiap produk memiliki daftar rekening transfernya sendiri meskipun berbagi koneksi
-- OrderOnline (`DV01`, dll.) atau berasal dari order manual/OTS/legacy.
--
-- 100% additive & aman untuk shared-DB bersama `dvflow.pages.dev`:
--   * kolom baru bersifat nullable (`jsonb`, default `NULL`);
--   * tidak mengubah trigger `products_validate_master` (update non-`code` pada produk aktif tetap diizinkan).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 121 $$;

alter table public.products
  add column if not exists bank_accounts jsonb;

alter table public.products
  drop constraint if exists products_bank_accounts_is_array;
alter table public.products
  add constraint products_bank_accounts_is_array
  check (bank_accounts is null or jsonb_typeof(bank_accounts) = 'array');

notify pgrst, 'reload schema';
