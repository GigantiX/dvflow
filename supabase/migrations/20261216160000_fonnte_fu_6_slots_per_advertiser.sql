-- 20261216160000_fonnte_fu_6_slots_per_advertiser.sql
--
-- Tahap 1 Integrasi Fonnte Gateway & 6 Template Follow-Up (F1-F6) per Advertiser:
--   1. Memperluas slot Follow-Up dari 1..4 menjadi 1..6 (`follow_up_templates`, `order_follow_up_marks`)
--      dengan kolom `label` opsional & `advertiser_id` opsional (NULL = Default Produk, NOT NULL = Khusus Advertiser).
--   2. Menjaga 100% kompatibilitas mundur dengan `dvflow.pages.dev` lama (`save_follow_up_templates` 4-argumen
--      tetap bekerja pada Default Produk tanpa menghapus slot 5-6), sambil menambah `save_follow_up_templates_v2`.
--   3. Menambah `wa_fu_devices` (koneksi Device Token Fonnte terenkripsi per Advertiser / Produk / Global)
--      dan `follow_up_dispatches` (log pengiriman 1-klik via Fonnte dari Apps).
-- 100% additive terhadap tabel `dvflow` lama (`schema_version` 105 -> 106).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 106 $$;

-- ---------------------------------------------------------------------------
-- 1. Perluas `follow_up_templates`: slot 1..6, `label`, & `advertiser_id`
-- ---------------------------------------------------------------------------
alter table public.follow_up_templates
  add column if not exists label text,
  add column if not exists advertiser_id uuid references public.advertisers (id) on delete cascade;

alter table public.follow_up_templates
  drop constraint if exists follow_up_templates_slot_check;

alter table public.follow_up_templates
  add constraint follow_up_templates_slot_check check (slot between 1 and 6);

alter table public.follow_up_templates
  add constraint follow_up_templates_label_length check (label is null or length(label) <= 60);

alter table public.follow_up_templates
  drop constraint if exists follow_up_templates_unique;

create unique index if not exists follow_up_templates_default_unique
  on public.follow_up_templates (product_id, event_type_id, slot)
  where advertiser_id is null;

create unique index if not exists follow_up_templates_advertiser_unique
  on public.follow_up_templates (product_id, event_type_id, advertiser_id, slot)
  where advertiser_id is not null;

create index if not exists follow_up_templates_advertiser_idx
  on public.follow_up_templates (advertiser_id)
  where advertiser_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Perluas `order_follow_up_marks`: slot 1..6
-- ---------------------------------------------------------------------------
alter table public.order_follow_up_marks
  drop constraint if exists order_follow_up_marks_slot_check;

alter table public.order_follow_up_marks
  add constraint order_follow_up_marks_slot_check check (slot between 1 and 6);

-- ---------------------------------------------------------------------------
-- 3. Perbarui RPC lama (tetap 4-argumen untuk kompatibilitas `dvflow.pages.dev`)
--    & tambah `save_follow_up_templates_v2` (6 slot + per Advertiser + label)
-- ---------------------------------------------------------------------------
create or replace function public.save_follow_up_templates(
  p_actor uuid,
  p_product_code text,
  p_event_type_code text,
  p_slots jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_product public.products;
  v_event public.event_types;
  v_body text;
  v_slot smallint;
begin
  if not public.actor_has_permission(p_actor, 'operasional.order') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select * into v_product from public.products
   where public.normalize_code(code) = public.normalize_code(p_product_code);
  if not found then
    raise exception using errcode = 'DF011', message = 'INVALID_PRODUCT';
  end if;
  if not public.actor_can_product(p_actor, v_product.code) then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select * into v_event from public.event_types
   where public.normalize_code(code) = public.normalize_code(p_event_type_code);
  if not found then
    raise exception using errcode = 'DF011', message = 'INVALID_EVENT_TYPE';
  end if;

  if p_slots is null or jsonb_typeof(p_slots) <> 'object' then
    raise exception using errcode = 'DF011', message = 'INVALID_SLOTS';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_slots) k where k not in ('1', '2', '3', '4', '5', '6')
  ) then
    raise exception using errcode = 'DF011', message = 'INVALID_SLOTS';
  end if;

  for v_slot in 1..6 loop
    -- Hanya menyentuh slot yang dikirim agar `dvflow.pages.dev` (1..4) tidak menghapus slot 5..6.
    if not (p_slots ? (v_slot::text)) then
      continue;
    end if;
    v_body := btrim(coalesce(p_slots ->> (v_slot::text), ''));
    if v_body = '' then
      delete from public.follow_up_templates
       where product_id = v_product.id
         and event_type_id = v_event.id
         and advertiser_id is null
         and slot = v_slot;
    else
      if length(v_body) > 2000 then
        raise exception using errcode = 'DF011', message = 'INVALID_TEMPLATE_LENGTH';
      end if;
      update public.follow_up_templates
         set body = v_body, updated_by = p_actor, updated_at = now()
       where product_id = v_product.id
         and event_type_id = v_event.id
         and advertiser_id is null
         and slot = v_slot;
      if not found then
        insert into public.follow_up_templates (product_id, event_type_id, advertiser_id, slot, body, updated_by)
        values (v_product.id, v_event.id, null, v_slot, v_body, p_actor);
      end if;
    end if;
  end loop;

  return jsonb_build_object('saved', true);
end;
$$;
revoke all on function public.save_follow_up_templates(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.save_follow_up_templates(uuid,text,text,jsonb) to service_role;

create or replace function public.save_follow_up_templates_v2(
  p_actor uuid,
  p_product_code text,
  p_event_type_code text,
  p_advertiser_code text,
  p_slots jsonb,
  p_labels jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_product public.products;
  v_event public.event_types;
  v_advertiser_id uuid := null;
  v_body text;
  v_label text;
  v_slot smallint;
begin
  if not public.actor_has_permission(p_actor, 'operasional.order') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select * into v_product from public.products
   where public.normalize_code(code) = public.normalize_code(p_product_code);
  if not found then
    raise exception using errcode = 'DF011', message = 'INVALID_PRODUCT';
  end if;
  if not public.actor_can_product(p_actor, v_product.code) then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select * into v_event from public.event_types
   where public.normalize_code(code) = public.normalize_code(p_event_type_code);
  if not found then
    raise exception using errcode = 'DF011', message = 'INVALID_EVENT_TYPE';
  end if;

  if p_advertiser_code is not null and btrim(p_advertiser_code) <> '' then
    select id into v_advertiser_id from public.advertisers
     where public.normalize_code(code) = public.normalize_code(p_advertiser_code);
    if v_advertiser_id is null then
      raise exception using errcode = 'DF011', message = 'INVALID_ADVERTISER';
    end if;
  end if;

  if p_slots is null or jsonb_typeof(p_slots) <> 'object' then
    raise exception using errcode = 'DF011', message = 'INVALID_SLOTS';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_slots) k where k not in ('1', '2', '3', '4', '5', '6')
  ) then
    raise exception using errcode = 'DF011', message = 'INVALID_SLOTS';
  end if;

  for v_slot in 1..6 loop
    if not (p_slots ? (v_slot::text)) then
      continue;
    end if;
    v_body := btrim(coalesce(p_slots ->> (v_slot::text), ''));
    v_label := nullif(btrim(coalesce(p_labels ->> (v_slot::text), '')), '');
    if v_label is not null and length(v_label) > 60 then
      v_label := left(v_label, 60);
    end if;

    if v_body = '' then
      if v_advertiser_id is null then
        delete from public.follow_up_templates
         where product_id = v_product.id
           and event_type_id = v_event.id
           and advertiser_id is null
           and slot = v_slot;
      else
        delete from public.follow_up_templates
         where product_id = v_product.id
           and event_type_id = v_event.id
           and advertiser_id = v_advertiser_id
           and slot = v_slot;
      end if;
    else
      if length(v_body) > 2000 then
        raise exception using errcode = 'DF011', message = 'INVALID_TEMPLATE_LENGTH';
      end if;
      if v_advertiser_id is null then
        update public.follow_up_templates
           set body = v_body, label = v_label, updated_by = p_actor, updated_at = now()
         where product_id = v_product.id
           and event_type_id = v_event.id
           and advertiser_id is null
           and slot = v_slot;
      else
        update public.follow_up_templates
           set body = v_body, label = v_label, updated_by = p_actor, updated_at = now()
         where product_id = v_product.id
           and event_type_id = v_event.id
           and advertiser_id = v_advertiser_id
           and slot = v_slot;
      end if;
      if not found then
        insert into public.follow_up_templates (product_id, event_type_id, advertiser_id, slot, label, body, updated_by)
        values (v_product.id, v_event.id, v_advertiser_id, v_slot, v_label, v_body, p_actor);
      end if;
    end if;
  end loop;

  return jsonb_build_object('saved', true);
end;
$$;
revoke all on function public.save_follow_up_templates_v2(uuid,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_follow_up_templates_v2(uuid,text,text,text,jsonb,jsonb) to service_role;

create or replace function public.mark_order_follow_up(
  p_actor uuid,
  p_order_id text,
  p_slot integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_order public.orders;
  v_used_at timestamptz := clock_timestamp();
  v_name text;
begin
  if not public.actor_has_permission(p_actor, 'operasional.order') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if p_slot is null or p_slot < 1 or p_slot > 6 then
    raise exception using errcode = 'DF011', message = 'INVALID_SLOT';
  end if;

  select * into v_order from public.orders where order_id = p_order_id;
  if not found then
    raise exception using errcode = 'DF001', message = 'ORDER_NOT_FOUND';
  end if;
  if not public.actor_can_order(p_actor, v_order.product_code, v_order.advertiser_code) then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select display_name into v_name from public.users where id = p_actor;

  insert into public.order_follow_up_marks (order_id, slot, used_at, used_by, used_by_name)
  values (p_order_id, p_slot::smallint, v_used_at, p_actor, v_name)
  on conflict (order_id, slot) do update
    set used_at = excluded.used_at,
        used_by = excluded.used_by,
        used_by_name = excluded.used_by_name;

  return jsonb_build_object(
    'order_id', p_order_id,
    'slot', p_slot,
    'used_at', v_used_at,
    'used_by_name', v_name
  );
end;
$$;
revoke all on function public.mark_order_follow_up(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.mark_order_follow_up(uuid,text,integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Koneksi Device Token Fonnte untuk Follow-Up (`wa_fu_devices`)
-- ---------------------------------------------------------------------------
create table public.wa_fu_devices (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null,
  advertiser_id uuid references public.advertisers (id) on delete cascade,
  product_id uuid references public.products (id) on delete cascade,
  label text not null,
  fonnte_token_encrypted text not null,
  device_number text,
  device_name text,
  device_status text,
  device_quota text,
  device_package text,
  device_expired text,
  last_checked_at timestamptz,
  is_active boolean not null default true,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wa_fu_devices_scope_check check (scope_type in ('global', 'product', 'advertiser')),
  constraint wa_fu_devices_scope_fk_check check (
    (scope_type = 'global' and advertiser_id is null and product_id is null) or
    (scope_type = 'product' and product_id is not null and advertiser_id is null) or
    (scope_type = 'advertiser' and advertiser_id is not null and product_id is null)
  ),
  constraint wa_fu_devices_label_check check (btrim(label) <> '' and length(label) <= 100)
);

create unique index wa_fu_devices_global_unique
  on public.wa_fu_devices (scope_type)
  where scope_type = 'global';

create unique index wa_fu_devices_product_unique
  on public.wa_fu_devices (product_id)
  where scope_type = 'product';

create unique index wa_fu_devices_advertiser_unique
  on public.wa_fu_devices (advertiser_id)
  where scope_type = 'advertiser';

create index wa_fu_devices_updated_by_idx
  on public.wa_fu_devices (updated_by)
  where updated_by is not null;

create trigger wa_fu_devices_set_updated_at
  before update on public.wa_fu_devices
  for each row execute function public.set_updated_at();

alter table public.wa_fu_devices enable row level security;
revoke all on table public.wa_fu_devices from public, anon, authenticated;
grant all on table public.wa_fu_devices to service_role;

-- ---------------------------------------------------------------------------
-- 5. Log Pengiriman Follow-Up via Fonnte (`follow_up_dispatches`)
-- ---------------------------------------------------------------------------
create table public.follow_up_dispatches (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders (order_id) on delete cascade,
  slot smallint not null,
  device_id uuid references public.wa_fu_devices (id) on delete set null,
  phone text not null,
  message text not null,
  status text not null,
  fonnte_message_id text,
  error text,
  sent_by uuid references public.users (id) on delete set null,
  sent_by_name text,
  created_at timestamptz not null default now(),
  constraint follow_up_dispatches_slot_check check (slot between 1 and 6),
  constraint follow_up_dispatches_status_check check (status in ('sent', 'failed'))
);

create index follow_up_dispatches_order_slot_idx
  on public.follow_up_dispatches (order_id, slot, created_at desc);

create index follow_up_dispatches_device_idx
  on public.follow_up_dispatches (device_id)
  where device_id is not null;

create index follow_up_dispatches_sent_by_idx
  on public.follow_up_dispatches (sent_by)
  where sent_by is not null;

alter table public.follow_up_dispatches enable row level security;
revoke all on table public.follow_up_dispatches from public, anon, authenticated;
grant all on table public.follow_up_dispatches to service_role;

notify pgrst, 'reload schema';
