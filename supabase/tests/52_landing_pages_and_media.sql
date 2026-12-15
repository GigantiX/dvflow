-- Fitur Landing Page (`lp.divination.my.id/<kodepengiklan>/<slug>`) & Galeri Media R2.
begin;
set local search_path = public, extensions, pg_catalog;
select no_plan();

select ok(public.schema_version() >= 103, 'schema_version mencakup 103');

-- ---------------------------------------------------------------------------
-- 1. Izin modul & akses tabel
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from public.app_permissions where key = 'operasional.landing_page'),
  1,
  'izin operasional.landing_page terdaftar'
);

select is(
  (select count(*)::int from public.app_role_permissions
    where permission_key = 'operasional.landing_page'
      and role_id in ('developer', 'owner', 'manajer', 'admin', 'advertiser')),
  5,
  'default role landing page aktif untuk 5 role'
);

select is(has_table_privilege('authenticated', 'public.lp_media_assets', 'select'), false,
  'lp_media_assets tertutup untuk authenticated');
select is(has_table_privilege('authenticated', 'public.landing_pages', 'select'), false,
  'landing_pages tertutup untuk authenticated');

-- ---------------------------------------------------------------------------
-- 2. Batasan tabel lp_media_assets (deduplikasi SHA-256 & MIME)
-- ---------------------------------------------------------------------------
insert into public.users (id, username, display_name, password_hash, role, has_all_product_access)
values ('ff000000-0000-0000-0000-000000000001', 'lp_adv_01', 'Advertiser LP 01', 'test', 'advertiser', false);

insert into public.lp_media_assets (id, r2_key, sha256, title, original_filename, content_type, size_bytes, width, height, uploaded_by)
values (
  'ff000000-0000-0000-0000-000000000101',
  'media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'Banner Utama Shopee',
  'banner-shopee.webp',
  'image/webp',
  245120,
  1080,
  1920,
  'ff000000-0000-0000-0000-000000000001'
);

select throws_ok($$
  insert into public.lp_media_assets (r2_key, sha256, title, original_filename, content_type, size_bytes)
  values ('media/dup.webp', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Dup', 'dup.webp', 'image/webp', 100)
$$, '23505', null, 'sha256 duplikat ditolak untuk mencegah duplikasi R2');

select throws_ok($$
  insert into public.lp_media_assets (r2_key, sha256, title, original_filename, content_type, size_bytes)
  values ('media/svg.svg', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'SVG', 'x.svg', 'image/svg+xml', 100)
$$, '23514', null, 'content_type non-raster (SVG) ditolak');

-- ---------------------------------------------------------------------------
-- 3. Batasan tabel landing_pages (namespace advertiser_code + slug)
-- ---------------------------------------------------------------------------
insert into public.landing_pages (advertiser_code, slug, title, category, mode, status, pixel_code, image_config, referenced_media_ids, created_by, updated_by)
values (
  '01',
  'shopee-jakarta',
  'Kelas Shopee Jakarta',
  'shopee',
  'image',
  'draft',
  '<script>/* pixel */</script>',
  '{"items":[{"media_id":"ff000000-0000-0000-0000-000000000101","r2_key":"media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp","alt":"Banner"}]}'::jsonb,
  array['ff000000-0000-0000-0000-000000000101'::uuid],
  'ff000000-0000-0000-0000-000000000001',
  'ff000000-0000-0000-0000-000000000001'
);

-- Slug sama boleh untuk advertiser_code berbeda.
insert into public.landing_pages (advertiser_code, slug, title, category, mode, status, html_content, created_by, updated_by)
values (
  '02',
  'shopee-jakarta',
  'Kelas Shopee Jakarta 02',
  'shopee',
  'html',
  'published',
  '<!doctype html><html><body>Halo</body></html>',
  'ff000000-0000-0000-0000-000000000001',
  'ff000000-0000-0000-0000-000000000001'
);

select is((select count(*)::int from public.landing_pages where slug = 'shopee-jakarta'), 2,
  'slug sama pada 2 kode pengiklan berbeda diizinkan');

select throws_ok($$
  insert into public.landing_pages (advertiser_code, slug, title, mode)
  values ('01', 'shopee-jakarta', 'Duplikat', 'html')
$$, '23505', null, 'duplikat advertiser_code + slug ditolak');

select throws_ok($$
  insert into public.landing_pages (advertiser_code, slug, title, mode)
  values ('1', 'shopee-bandung', 'Kode 1 digit', 'html')
$$, '23514', null, 'advertiser_code harus 2 digit dengan leading zero');

select throws_ok($$
  insert into public.landing_pages (advertiser_code, slug, title, mode)
  values ('01', 'Shopee_Invalid!', 'Slug invalid', 'html')
$$, '23514', null, 'slug harus lowercase alfanumerik dan tanda hubung');

select * from finish();
rollback;
