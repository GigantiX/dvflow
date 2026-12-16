-- Identitas nama nomor WA & pencatatan status/error koneksi Fonnte (Citta & WA Gateway).
--
-- 100% additive & aman untuk shared-DB bersama `dvflow.pages.dev` lama:
--   * semua kolom baru bersifat nullable;
--   * RLS dan grants pada `wa_bot_settings` & `wa_fu_devices` tetap tertutup dari browser.
create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 112 $$;

-- ---------------------------------------------------------------------------
-- 1. Metadata identitas & status nomor WA Citta (`wa_bot_settings`)
-- ---------------------------------------------------------------------------
alter table public.wa_bot_settings
  add column if not exists device_label text,
  add column if not exists device_number text,
  add column if not exists device_name text,
  add column if not exists device_status text,
  add column if not exists last_error text,
  add column if not exists last_checked_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wa_bot_settings_device_label_check'
      and conrelid = 'public.wa_bot_settings'::regclass
  ) then
    alter table public.wa_bot_settings
      add constraint wa_bot_settings_device_label_check
      check (device_label is null or (btrim(device_label) <> '' and length(device_label) <= 100));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Pencatatan alasan error terakhir pada nomor WA Gateway (`wa_fu_devices`)
-- ---------------------------------------------------------------------------
alter table public.wa_fu_devices
  add column if not exists last_error text;
