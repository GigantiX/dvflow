-- Perbarui batas waktu FU Terjadwal: Jam (1–48 jam) dan Hari (1–14 hari + jam WIB).
create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 115 $$;

alter table public.follow_up_auto_rules
  drop constraint if exists fu_auto_rules_slot_schedule_check,
  add constraint fu_auto_rules_slot_schedule_check check (
    (slot = 1 and trigger_status = 'Pending' and schedule_mode = 'instant' and schedule_value = 0 and send_time is null) or
    (slot = 2 and trigger_status = 'Paid' and schedule_mode = 'instant' and schedule_value = 0 and send_time is null) or
    (slot between 3 and 6 and schedule_mode = 'hours' and schedule_value between 1 and 48 and send_time is null) or
    (slot between 3 and 6 and schedule_mode = 'days' and schedule_value between 1 and 14 and send_time is not null)
  );
