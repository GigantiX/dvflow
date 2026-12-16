-- Broadcast Manual WhatsApp via Priority Queue (WA Gateway).
--
-- 100% additive & aman untuk shared-DB bersama `dvflow.pages.dev` lama:
--   * mengizinkan `slot = 0` khusus Broadcast Manual pada `follow_up_queue` & `follow_up_dispatches`
--     sehingga tidak pernah menyentuh atau bentrok dengan bubble F1-F6 (`order_follow_up_marks`);
--   * menambah `trigger_source = 'broadcast'`, `broadcast_id`, & `broadcast_title`;
--   * tetap memakai `priority = 30` dan aturan random-delay per produk (`follow_up_queue_settings`).
create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 113 $$;

-- ---------------------------------------------------------------------------
-- 1. Perluas `follow_up_queue` untuk Broadcast Manual (`slot = 0`)
-- ---------------------------------------------------------------------------
alter table public.follow_up_queue
  add column if not exists broadcast_id uuid,
  add column if not exists broadcast_title text;

alter table public.follow_up_queue
  drop constraint if exists fu_queue_slot_check,
  add constraint fu_queue_slot_check check (slot between 0 and 6);

alter table public.follow_up_queue
  drop constraint if exists fu_queue_trigger_source_check,
  add constraint fu_queue_trigger_source_check check (
    trigger_source in ('auto_paid', 'auto_pending', 'bulk', 'manual', 'broadcast')
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'fu_queue_broadcast_title_check'
      and conrelid = 'public.follow_up_queue'::regclass
  ) then
    alter table public.follow_up_queue
      add constraint fu_queue_broadcast_title_check
      check (broadcast_title is null or length(broadcast_title) <= 120);
  end if;
end $$;

-- Pisahkan indeks dedupe aktif:
--   * F1-F6 (`slot between 1 and 6`): tetap 1 antrean aktif per (order_id, slot).
--   * Broadcast (`slot = 0`): 1 antrean aktif per (order_id, broadcast_id) agar banyak campaign broadcast bisa mengantre.
drop index if exists public.fu_queue_active_dedupe_idx;
create unique index fu_queue_active_dedupe_idx
  on public.follow_up_queue (order_id, slot)
  where slot between 1 and 6 and status in ('queued', 'processing');

create unique index if not exists fu_queue_broadcast_dedupe_idx
  on public.follow_up_queue (order_id, broadcast_id)
  where slot = 0 and broadcast_id is not null and status in ('queued', 'processing');

create index if not exists fu_queue_broadcast_id_idx
  on public.follow_up_queue (broadcast_id)
  where broadcast_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Izinkan `slot = 0` pada log pengiriman `follow_up_dispatches`
-- ---------------------------------------------------------------------------
alter table public.follow_up_dispatches
  drop constraint if exists follow_up_dispatches_slot_check,
  add constraint follow_up_dispatches_slot_check check (slot between 0 and 6);
