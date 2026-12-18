-- 65_product_bank_accounts.sql
-- Verifikasi migrasi 121: kolom `public.products.bank_accounts` + update aman pada produk yang sudah dipakai order.
begin;
select plan(6);

select is(public.schema_version(), 121, 'schema_version berada di 121');
select has_column('public', 'products', 'bank_accounts', 'products punya kolom bank_accounts');

-- Valid: array rekening bank diterima
select lives_ok(
  $$
    insert into public.products (name, code, active, bank_accounts)
    values (
      'Produk Uji Bank 121',
      'TBBK',
      true,
      '[{"bank":"BCA","account_number":"1234567890","account_name":"PT Divination"}]'::jsonb
    )
  $$,
  'insert products dengan bank_accounts array valid diterima'
);

-- Invalid: non-array (object/string) ditolak check constraint
select throws_ok(
  $$
    insert into public.products (name, code, active, bank_accounts)
    values ('Produk Uji Salah 121', 'TBWR', true, '{"bank":"BCA"}'::jsonb)
  $$,
  '23514',
  null,
  'bank_accounts bukan jsonb array ditolak'
);

-- Update bank_accounts pada produk yang sudah dipakai di orders tetap diizinkan (tidak diblokir products_validate_master)
insert into public.orders (order_id, source, product_code, app_status, quantity)
values ('TEST121-ORD-1', 'orderonline', 'TBBK', 'Pending', 1);

select lives_ok(
  $$
    update public.products
       set bank_accounts = '[{"bank":"Mandiri","account_number":"9876543210","account_name":"PT Divination"}]'::jsonb
     where code_normalized = 'TBBK'
  $$,
  'update bank_accounts pada produk yang sudah dipakai orders tidak diblokir trigger master'
);

select is(
  (select jsonb_array_length(bank_accounts) from public.products where code_normalized = 'TBBK'),
  1,
  'bank_accounts terupdate di products'
);

select * from finish();
rollback;
