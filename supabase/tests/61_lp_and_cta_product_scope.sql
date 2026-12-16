-- 61_lp_and_cta_product_scope.sql
-- Verifikasi migrasi kolom `product_code` pada `landing_pages` dan `lp_cta_batches`,
-- sementara `lp_media_assets` tetap lintas produk (tanpa kolom `product_code`).
begin;
select plan(6);

select is(public.schema_version(), 116, 'schema_version berada di 116');

select has_column('public', 'landing_pages', 'product_code', 'landing_pages punya kolom product_code');
select has_column('public', 'lp_cta_batches', 'product_code', 'lp_cta_batches punya kolom product_code');
select hasnt_column('public', 'lp_media_assets', 'product_code', 'lp_media_assets tetap lintas produk tanpa product_code');

select has_index('public', 'landing_pages', 'landing_pages_product_updated_idx', 'indeks product_code landing_pages tersedia');
select has_index('public', 'lp_cta_batches', 'lp_cta_batches_product_updated_idx', 'indeks product_code lp_cta_batches tersedia');

select * from finish();
rollback;
