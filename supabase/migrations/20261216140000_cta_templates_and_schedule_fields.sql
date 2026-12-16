-- 20261216140000_cta_templates_and_schedule_fields.sql
--
-- 1. Menambah opsi template (`card-clean` Modern Pass, `ticket-pass` Ticket Pass, `milestone` Milestone)
--    dan mode tema (`light` / `dark`) pada `lp_cta_batches`.
-- 2. Menambah tabel pengaturan default global `lp_cta_settings` agar tim dapat memilih
--    1 template & mode tema default untuk CTA Section baru, sambil tetap bebas mengganti per section.
-- 3. Menambah field jadwal terpisah (`event_date_label`, `event_time_label`, `event_location`) pada
--    `lp_cta_sessions` agar tampilan stack vertikal (Judul -> Tanggal -> Jam -> Lokasi) selalu jelas.
-- 100% additive terhadap tabel `dvflow` lama (`schema_version` 104 -> 105).

create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 105 $$;

-- ---------------------------------------------------------------------------
-- 1. Kolom template & mode tema pada `lp_cta_batches`
-- ---------------------------------------------------------------------------
alter table public.lp_cta_batches
  add column if not exists template_key text not null default 'card-clean'
    constraint lp_cta_batches_template_key_check check (template_key in ('card-clean', 'ticket-pass', 'milestone')),
  add column if not exists theme_mode text not null default 'light'
    constraint lp_cta_batches_theme_mode_check check (theme_mode in ('light', 'dark'));

alter table public.lp_cta_batches
  alter column accent_color set default '#16a34a';

-- ---------------------------------------------------------------------------
-- 2. Field jadwal terpisah pada `lp_cta_sessions` (Tanggal, Jam, Lokasi)
-- ---------------------------------------------------------------------------
alter table public.lp_cta_sessions
  add column if not exists event_date_label text
    constraint lp_cta_sessions_event_date_label_check check (event_date_label is null or length(event_date_label) <= 100),
  add column if not exists event_time_label text
    constraint lp_cta_sessions_event_time_label_check check (event_time_label is null or length(event_time_label) <= 100),
  add column if not exists event_location text
    constraint lp_cta_sessions_event_location_check check (event_location is null or length(event_location) <= 240);

-- ---------------------------------------------------------------------------
-- 3. Pengaturan default template & mode tema global (`lp_cta_settings`)
-- ---------------------------------------------------------------------------
create table public.lp_cta_settings (
  id text primary key default 'default',
  default_template_key text not null default 'card-clean',
  default_theme_mode text not null default 'light',
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint lp_cta_settings_singleton_check check (id = 'default'),
  constraint lp_cta_settings_template_check check (default_template_key in ('card-clean', 'ticket-pass', 'milestone')),
  constraint lp_cta_settings_theme_check check (default_theme_mode in ('light', 'dark'))
);

create index lp_cta_settings_updated_by_idx
  on public.lp_cta_settings (updated_by)
  where updated_by is not null;

create trigger lp_cta_settings_set_updated_at
  before update on public.lp_cta_settings
  for each row execute function public.set_updated_at();

insert into public.lp_cta_settings (id, default_template_key, default_theme_mode)
values ('default', 'card-clean', 'light')
on conflict (id) do nothing;

alter table public.lp_cta_settings enable row level security;
revoke all on table public.lp_cta_settings from public, anon, authenticated;
grant all on table public.lp_cta_settings to service_role;

notify pgrst, 'reload schema';
