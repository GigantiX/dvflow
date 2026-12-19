-- 20261219030000_same_batch_event_type_isolation — Isolasi batch kembar lintas jenis acara
-- (Seminar Offline vs Webinar Online vs Hybrid) pada Kalender Iklan, Performa/Analitik,
-- dan daftar Recent Batches agar metrik, deadline, & tanggal tayang dihitung masing-masing.
create or replace function public.schema_version() returns integer
language sql immutable set search_path = pg_catalog as $$ select 125 $$;

-- ---------------------------------------------------------------------------
-- 1. ad_calendar: kolom event_type + backfill dari event_calendar + unique index baru
-- ---------------------------------------------------------------------------
alter table public.ad_calendar
  add column if not exists event_type text;

alter table public.ad_calendar
  drop constraint if exists ad_calendar_event_type_check;
alter table public.ad_calendar
  add constraint ad_calendar_event_type_check
  check (event_type is null or event_type in ('Seminar Offline', 'Webinar Online', 'Hybrid'));

update public.ad_calendar ac
   set event_type = case lower(btrim(coalesce(e.category, '')))
     when 'webinar' then 'Webinar Online'
     when 'seminar' then 'Seminar Offline'
     when 'workshop' then 'Seminar Offline'
     when 'hybrid' then 'Hybrid'
     else null
   end
  from public.event_calendar e
 where e.id = ac.event_id
   and ac.event_type is null;

alter table public.ad_calendar
  drop constraint if exists ad_calendar_scope_key;
drop index if exists public.ad_calendar_scope_key;

create unique index ad_calendar_scope_key
  on public.ad_calendar (advertiser_id, product_code, batch, event_type) nulls not distinct
  where advertiser_id is not null;

-- ---------------------------------------------------------------------------
-- 2. ad_calendar_publish_date: dukung p_event_type opsional
-- ---------------------------------------------------------------------------
drop function if exists public.ad_calendar_publish_date(uuid, uuid, text);

create or replace function public.ad_calendar_publish_date(
  p_advertiser_id uuid,
  p_product_id uuid,
  p_batch text,
  p_event_type text default null
)
returns table (publish_date date, publish_source text)
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  with params as (
    select nullif(btrim(coalesce(p_event_type, '')), '') as event_type
  ),
  lead_date as (
    select min((coalesce(o.source_created_at, o.created_at) at time zone 'Asia/Jakarta')::date) as published_on
      from public.orders o
      join public.products p on p.id = p_product_id
      join public.advertisers a on a.id = p_advertiser_id
      cross join params prm
     where public.normalize_code(o.product_code) = p.code_normalized
       and public.normalize_code(o.advertiser_code) = a.code_normalized
       and public.normalize_batch(o.batch) = p_batch
       and o.product_parse_status = 'valid'
       and (prm.event_type is null or o.event_type = prm.event_type)
       -- OTS bukan iklan: pendaftaran meja tidak membuktikan iklan tayang.
       and coalesce(o.source, 'orderonline') <> 'ots'
  ),
  report_date as (
    select min(published_on) as published_on
      from (
        select min(r.date_from) as published_on
          from public.ad_spend_reports r
          cross join params prm
         where r.advertiser_id = p_advertiser_id
           and r.product_id = p_product_id
           and r.batch = p_batch
           and (prm.event_type is null or r.event_type = prm.event_type)
        union all
        select min(rs.date_from) as published_on
          from public.ad_spend_resumes rs
          join public.products p on p.id = p_product_id
          join public.advertisers a on a.id = p_advertiser_id
          cross join params prm
         where public.normalize_code(rs.advertiser_code) = a.code_normalized
           and public.normalize_code(rs.product_code) = p.code_normalized
           and public.normalize_batch(rs.batch) = public.normalize_batch(p_batch)
           and (prm.event_type is null or rs.event_type is null or rs.event_type = prm.event_type)
      ) src
  )
  select coalesce(l.published_on, r.published_on),
         case
           when l.published_on is not null then 'order'
           when r.published_on is not null then 'report'
           else null
         end
    from lead_date l, report_date r
$$;
revoke all on function public.ad_calendar_publish_date(uuid, uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. ad_calendar_scores & ad_calendar_page & ai_confirm_draft
-- ---------------------------------------------------------------------------
drop function if exists public.ad_calendar_scores(uuid, date, date, text, text, text);

create or replace function public.ad_calendar_scores(
  p_actor uuid,
  p_date_from date,
  p_date_to date,
  p_advertiser_key text default null,
  p_product_key text default null,
  p_batch_key text default null,
  p_event_type text default null
)
returns table (
  advertiser_key text,
  batches integer,
  total_score integer,
  on_time integer,
  late integer,
  unpublished integer,
  upcoming integer
)
language sql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
  with params as (
    select nullif(btrim(coalesce(p_event_type, '')), '') as event_type
  ),
  scoped as (
    select a.code_normalized as advertiser_key,
           p.id as product_id,
           ac.advertiser_id,
           ac.batch,
           ac.deadline_date,
           coalesce(
             ac.event_type,
             case lower(btrim(coalesce(e.category, '')))
               when 'webinar' then 'Webinar Online'
               when 'seminar' then 'Seminar Offline'
               when 'workshop' then 'Seminar Offline'
               when 'hybrid' then 'Hybrid'
               else null
             end
           ) as resolved_event_type
      from public.ad_calendar ac
      join public.products p on p.code = ac.product_code
      join public.advertisers a on a.id = ac.advertiser_id
      left join public.event_calendar e on e.id = ac.event_id
      cross join params prm
     where public.actor_can_product(p_actor, p.code)
       and (p_advertiser_key is null or a.code_normalized = p_advertiser_key)
       and (p_product_key is null or p.code_normalized = p_product_key)
       and (p_batch_key is null or ac.batch = p_batch_key)
       and ac.deadline_date >= p_date_from
       and ac.deadline_date <= p_date_to
  ),
  base as (
    select s.advertiser_key,
           s.deadline_date,
           pub.publish_date,
           pub.publish_source
      from scoped s
      cross join params prm
      cross join lateral public.ad_calendar_publish_date(s.advertiser_id, s.product_id, s.batch, s.resolved_event_type) pub
     where (prm.event_type is null or s.resolved_event_type = prm.event_type)
  ),
  scored as (
    select advertiser_key,
           case
             when publish_date is null and deadline_date > (now() at time zone 'Asia/Jakarta')::date then null
             when publish_date is null then 0
             when publish_date <= deadline_date then 10
             when publish_date - deadline_date <= 3 then 8
             when publish_date - deadline_date <= 7 then 6
             when publish_date - deadline_date <= 14 then 4
             when publish_date - deadline_date <= 30 then 2
             else 0
           end as score,
           case
             when publish_date is null and deadline_date > (now() at time zone 'Asia/Jakarta')::date then 'upcoming'
             when publish_date is null then 'unpublished'
             when publish_date <= deadline_date then 'on_time'
             else 'late'
           end as status
      from base
  )
  select s.advertiser_key,
         count(*) filter (where s.status <> 'upcoming')::int as batches,
         coalesce(sum(s.score), 0)::int as total_score,
         count(*) filter (where s.status = 'on_time')::int as on_time,
         count(*) filter (where s.status = 'late')::int as late,
         count(*) filter (where s.status = 'unpublished')::int as unpublished,
         count(*) filter (where s.status = 'upcoming')::int as upcoming
    from scored s
   group by s.advertiser_key
$$;
revoke all on function public.ad_calendar_scores(uuid, date, date, text, text, text, text) from public, anon, authenticated;

create or replace function public.ad_calendar_page(
  p_actor uuid,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_result jsonb;
begin
  if p_actor is null or not public.actor_has_permission(p_actor, 'operasional.event_calendar') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if p_from is not null and p_to is not null and p_to < p_from then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;

  with base as (
    select ac.id,
           ac.event_id,
           ac.deadline_date,
           ac.batch,
           ac.product_code,
           coalesce(
             ac.event_type,
             case lower(btrim(coalesce(e.category, '')))
               when 'webinar' then 'Webinar Online'
               when 'seminar' then 'Seminar Offline'
               when 'workshop' then 'Seminar Offline'
               when 'hybrid' then 'Hybrid'
               else null
             end
           ) as resolved_event_type,
           ac.source,
           ac.advertiser_id,
           p.name as product_name,
           a.code as advertiser_code,
           a.name as advertiser_name,
           e.event_date,
           e.category,
           e.start_time,
           e.location,
           pub.publish_date,
           pub.publish_source
      from public.ad_calendar ac
      join public.products p on p.code = ac.product_code
      left join public.advertisers a on a.id = ac.advertiser_id
      left join public.event_calendar e on e.id = ac.event_id
      cross join lateral public.ad_calendar_publish_date(
        ac.advertiser_id,
        p.id,
        ac.batch,
        coalesce(
          ac.event_type,
          case lower(btrim(coalesce(e.category, '')))
            when 'webinar' then 'Webinar Online'
            when 'seminar' then 'Seminar Offline'
            when 'workshop' then 'Seminar Offline'
            when 'hybrid' then 'Hybrid'
            else null
          end
        )
      ) pub
     where public.actor_can_product(p_actor, p.code)
       and (p_from is null or ac.deadline_date >= p_from)
       and (p_to is null or ac.deadline_date <= p_to)
  ),
  scored as (
    select b.*,
           (b.advertiser_id is null or b.batch = '?') as incomplete,
           case
             when b.publish_date is null and b.deadline_date > (now() at time zone 'Asia/Jakarta')::date then null
             when b.publish_date is null then 0
             when b.publish_date <= b.deadline_date then 10
             when b.publish_date - b.deadline_date <= 3 then 8
             when b.publish_date - b.deadline_date <= 7 then 6
             when b.publish_date - b.deadline_date <= 14 then 4
             when b.publish_date - b.deadline_date <= 30 then 2
             else 0
           end as score,
           case
             when b.publish_date is null and b.deadline_date > (now() at time zone 'Asia/Jakarta')::date then 'upcoming'
             when b.publish_date is null then 'unpublished'
             when b.publish_date <= b.deadline_date then 'on_time'
             else 'late'
           end as status
      from base b
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'event_id', s.event_id,
        'event_date', s.event_date,
        'category', s.category,
        'event_type', s.resolved_event_type,
        'start_time', s.start_time,
        'location', s.location,
        'product_code', s.product_code,
        'product_name', s.product_name,
        'advertiser_code', s.advertiser_code,
        'advertiser_name', s.advertiser_name,
        'batch', s.batch,
        'deadline_date', s.deadline_date,
        'publish_date', s.publish_date,
        'publish_source', s.publish_source,
        'days_late', case when s.publish_date is null then null else s.publish_date - s.deadline_date end,
        'score', s.score,
        'status', s.status,
        'incomplete', s.incomplete,
        'source', s.source
      ) order by s.deadline_date, s.advertiser_code, s.product_code, s.batch, s.resolved_event_type)
        from scored s
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name) order by p.code)
        from public.products p
       where p.active
    ), '[]'::jsonb),
    'advertisers', coalesce((
      select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name) order by a.code)
        from public.advertisers a
       where a.active
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'product_code', e.product_code,
        'product_name', p.name,
        'category', e.category,
        'event_date', e.event_date,
        'start_time', e.start_time,
        'location', e.location
      ) order by e.event_date, e.start_time, e.product_code)
        from public.event_calendar e
        join public.products p on p.code = e.product_code
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.ad_calendar_page(uuid, date, date) from public, anon, authenticated;
grant execute on function public.ad_calendar_page(uuid, date, date) to service_role;

create or replace function public.ai_confirm_draft(
  p_actor uuid,
  p_draft_id uuid,
  p_group_id text,
  p_selection integer[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_draft public.ai_drafts;
  v_item jsonb;
  v_idx integer;
  v_saved integer := 0;
  v_skipped integer := 0;
  v_created uuid[] := '{}';
  v_deleted uuid[] := '{}';
  v_id uuid;
  v_event public.event_calendar;
  v_first_date date;
  v_first_time time;
  v_first_category text;
  v_event_id uuid;
  v_event_type text;
  v_advertiser_ids uuid[];
  v_advertiser_id uuid;
  v_batch text;
  v_deadline date;
  v_ad_rule text;
  v_ad_saved integer := 0;
  v_ad_skipped integer := 0;
  v_ad_incomplete boolean := false;
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
begin
  if not exists (select 1 from public.users where id = p_actor and is_system) then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select * into v_draft
    from public.ai_drafts
   where id = p_draft_id
     for update;

  if not found then
    return jsonb_build_object('status', 'NOT_FOUND');
  end if;
  if v_draft.wa_group_id is distinct from p_group_id then
    return jsonb_build_object('status', 'WRONG_GROUP');
  end if;
  if v_draft.status <> 'pending' then
    return jsonb_build_object('status', 'NOT_PENDING');
  end if;
  if v_draft.expires_at <= now() then
    update public.ai_drafts set status = 'expired' where id = v_draft.id;
    return jsonb_build_object('status', 'EXPIRED');
  end if;

  if v_draft.command = 'add' then
    if not exists (
      select 1 from public.products where code = v_draft.product_code and active
    ) then
      update public.ai_drafts
         set status = 'failed', error = 'PRODUCT_INACTIVE'
       where id = v_draft.id;
      return jsonb_build_object('status', 'FAILED', 'reason', 'PRODUCT_INACTIVE');
    end if;

    for v_idx in 1..jsonb_array_length(coalesce(v_draft.payload -> 'items', '[]'::jsonb)) loop
      if p_selection is not null and array_length(p_selection, 1) is not null
         and not (v_idx = any (p_selection)) then
        continue;
      end if;

      v_item := v_draft.payload -> 'items' -> (v_idx - 1);
      if coalesce((v_item ->> 'valid')::boolean, false) is false then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      if coalesce(v_item ->> 'category', '') not in ('Seminar', 'Webinar', 'Workshop')
         or length(btrim(coalesce(v_item ->> 'location', ''))) = 0
         or length(btrim(coalesce(v_item ->> 'location', ''))) > 120
         or coalesce(v_item ->> 'event_date', '') !~ '^\d{4}-\d{2}-\d{2}$'
         or (v_item ->> 'event_date')::date < v_today
         or coalesce(v_item ->> 'start_time', '') !~ '^([01]\d|2[0-3]):[0-5]\d$'
         or length(coalesce(v_item ->> 'city', '')) > 80 then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      if exists (
        select 1 from public.event_calendar e
         where e.product_code = v_draft.product_code
           and e.event_date = (v_item ->> 'event_date')::date
           and e.start_time = ((v_item ->> 'start_time') || ':00')::time
           and lower(e.location) = lower(v_item ->> 'location')
      ) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      insert into public.event_calendar (
        product_code, category, event_date, start_time, location, city,
        source, ai_draft_id, created_by, updated_by
      ) values (
        v_draft.product_code,
        v_item ->> 'category',
        (v_item ->> 'event_date')::date,
        ((v_item ->> 'start_time') || ':00')::time,
        btrim(v_item ->> 'location'),
        nullif(btrim(v_item ->> 'city'), ''),
        'ai',
        v_draft.id,
        p_actor,
        p_actor
      )
      returning id into v_id;

      v_created := array_append(v_created, v_id);
      v_saved := v_saved + 1;

      if v_first_date is null
         or (v_item ->> 'event_date')::date < v_first_date
         or ((v_item ->> 'event_date')::date = v_first_date
             and ((v_item ->> 'start_time') || ':00')::time < v_first_time) then
        v_first_date := (v_item ->> 'event_date')::date;
        v_first_time := ((v_item ->> 'start_time') || ':00')::time;
        v_first_category := v_item ->> 'category';
        v_event_id := v_id;
      end if;
    end loop;

    if v_saved > 0 and v_first_date is not null and v_event_id is not null then
      v_batch := nullif(btrim(coalesce(v_draft.payload ->> 'batch', '')), '');
      if v_batch is null or length(v_batch) > 32 then
        v_batch := '?';
      end if;

      v_event_type := case lower(btrim(coalesce(v_first_category, '')))
        when 'webinar' then 'Webinar Online'
        when 'seminar' then 'Seminar Offline'
        when 'workshop' then 'Seminar Offline'
        when 'hybrid' then 'Hybrid'
        else null
      end;

      v_deadline := v_first_date - 21;
      v_ad_rule := 'H-21';
      if v_deadline < v_today then
        v_deadline := v_first_date - 14;
        v_ad_rule := 'H-14';
      end if;

      if jsonb_array_length(coalesce(v_draft.payload -> 'advertiser_codes', '[]'::jsonb)) > 0 then
        select array_agg(distinct a.id)
          into v_advertiser_ids
          from jsonb_array_elements_text(v_draft.payload -> 'advertiser_codes') c
          join public.advertisers a on a.code_normalized = public.normalize_code(c)
          join public.product_advertisers pa on pa.advertiser_id = a.id and pa.product_id = v_draft.product_id
         where a.active;
      end if;

      if v_advertiser_ids is null or array_length(v_advertiser_ids, 1) is null then
        v_ad_incomplete := true;
        insert into public.ad_calendar (
          event_id, advertiser_id, product_code, batch, event_type, deadline_date,
          source, ai_draft_id, created_by, updated_by
        ) values (
          v_event_id, null, v_draft.product_code, v_batch, v_event_type, v_deadline,
          'ai', v_draft.id, p_actor, p_actor
        );

        v_ad_saved := v_ad_saved + 1;
      else
        if v_batch = '?' then
          v_ad_incomplete := true;
        end if;

        foreach v_advertiser_id in array v_advertiser_ids loop
          if exists (
            select 1 from public.ad_calendar ac
             where ac.advertiser_id = v_advertiser_id
               and ac.product_code = v_draft.product_code
               and ac.batch = v_batch
               and ac.event_type is not distinct from v_event_type
               and ac.source = 'manual'
          ) then
            v_ad_skipped := v_ad_skipped + 1;
          else
            insert into public.ad_calendar (
              event_id, advertiser_id, product_code, batch, event_type, deadline_date,
              source, ai_draft_id, created_by, updated_by
            ) values (
              v_event_id, v_advertiser_id, v_draft.product_code, v_batch, v_event_type, v_deadline,
              'ai', v_draft.id, p_actor, p_actor
            )
            on conflict (advertiser_id, product_code, batch, event_type) where advertiser_id is not null
            do update set
              event_id = excluded.event_id,
              event_type = excluded.event_type,
              deadline_date = excluded.deadline_date,
              updated_by = excluded.updated_by,
              updated_at = now(),
              ai_draft_id = excluded.ai_draft_id
            where public.ad_calendar.source = 'ai';

            v_ad_saved := v_ad_saved + 1;
          end if;
        end loop;
      end if;
    end if;
  elsif v_draft.command = 'delete' then
    for v_idx in 1..jsonb_array_length(coalesce(v_draft.payload -> 'candidates', '[]'::jsonb)) loop
      if p_selection is not null and array_length(p_selection, 1) is not null
         and not (v_idx = any (p_selection)) then
        continue;
      end if;

      v_item := v_draft.payload -> 'candidates' -> (v_idx - 1);

      select * into v_event
        from public.event_calendar
       where id = (v_item ->> 'id')::uuid
         and product_code = v_draft.product_code
         for update;

      if not found then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      if exists (
        select 1 from public.ad_calendar ac
         where ac.event_id = v_event.id and ac.source = 'manual'
      ) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      update public.ai_drafts
         set deleted_snapshot = coalesce(deleted_snapshot, '[]'::jsonb)
             || jsonb_build_array(to_jsonb(v_event))
       where id = v_draft.id;

      delete from public.ad_calendar
       where event_id = v_event.id and source = 'ai';

      delete from public.event_calendar where id = v_event.id;
      v_deleted := array_append(v_deleted, v_event.id);
      v_saved := v_saved + 1;
    end loop;
  end if;

  update public.ai_drafts
     set status = case when v_saved > 0 then 'confirmed' else 'failed' end,
         created_ids = v_created,
         deleted_ids = v_deleted,
         confirmed_at = now(),
         error = case when v_saved = 0 then 'NO_ROW_SAVED' else null end
   where id = v_draft.id;

  return jsonb_build_object(
    'status', case when v_saved > 0 then 'CONFIRMED' else 'FAILED' end,
    'saved', v_saved,
    'skipped', v_skipped,
    'created_ids', to_jsonb(v_created),
    'deleted_ids', to_jsonb(v_deleted),
    'ad_calendar_saved', v_ad_saved,
    'ad_calendar_skipped', v_ad_skipped,
    'ad_calendar_incomplete', v_ad_incomplete,
    'ad_batch', v_batch,
    'ad_deadline_date', v_deadline,
    'ad_deadline_rule', v_ad_rule
  );
end $$;

revoke all on function public.ai_confirm_draft(uuid, uuid, text, integer[]) from public, anon, authenticated;
grant execute on function public.ai_confirm_draft(uuid, uuid, text, integer[]) to service_role;

-- ---------------------------------------------------------------------------
-- 4. advertiser_performance: tambah p_event_type & isolasi batch per event_type
-- ---------------------------------------------------------------------------
drop function if exists public.advertiser_performance(text, text, text, date, date, text);

create or replace function public.advertiser_performance(
  p_advertiser_code text default null,
  p_product_code text default null,
  p_batch text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_granularity text default 'month',
  p_event_type text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_own_advertiser_key text;
  v_date_from date;
  v_date_to date;
  v_granularity text := coalesce(nullif(btrim(p_granularity), ''), 'month');
  v_advertiser_key text;
  v_product_key text;
  v_batch_key text;
  v_event_type text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_bucket interval;
  v_series_from date;
  v_series_to date;
  v_first_period date;
  v_last_period date;
  v_result jsonb;
begin
  if not public.has_permission('operasional.analytics') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;
  if v_granularity not in ('day', 'month', 'year') then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;

  select a.code_normalized into v_own_advertiser_key
    from public.users u
    join public.advertisers a on a.id = u.advertiser_id
   where u.id = v_actor;

  v_date_from := coalesce(p_date_from, date_trunc('month', v_today)::date);
  v_date_to := coalesce(p_date_to, v_today);
  if v_date_to < v_date_from then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;

  v_advertiser_key := case when nullif(btrim(coalesce(p_advertiser_code, '')), '') is null
    then null else public.normalize_code(btrim(p_advertiser_code)) end;
  v_product_key := case when nullif(btrim(coalesce(p_product_code, '')), '') is null
    then null else public.normalize_code(btrim(p_product_code)) end;
  v_batch_key := case when nullif(btrim(coalesce(p_batch, '')), '') is null
    then null else public.normalize_batch(btrim(p_batch)) end;

  if v_own_advertiser_key is not null
     and v_advertiser_key is not null
     and v_advertiser_key <> v_own_advertiser_key then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  if v_advertiser_key is null then
    with orders_raw as (
      select public.normalize_code(o.advertiser_code) as advertiser_key,
             o.advertiser_code,
             o.advertiser_name,
             public.normalize_code(o.product_code) as product_key,
             o.product_code,
             o.product_name,
             public.normalize_batch(o.batch) as batch_key,
             o.batch,
             o.event_type,
             o.app_status,
             o.quantity,
             o.gross_amount,
             (coalesce(o.source_created_at, o.created_at) at time zone 'Asia/Jakarta')::date as order_date
        from public.orders o
       where o.product_parse_status = 'valid'
         and o.advertiser_code is not null
         and (v_own_advertiser_key is null or public.normalize_code(o.advertiser_code) = v_own_advertiser_key)
         and (v_product_key is null or public.normalize_code(o.product_code) = v_product_key)
         and (v_batch_key is null or public.normalize_batch(o.batch) = v_batch_key)
         and (v_event_type is null or o.event_type = v_event_type)
         and public.actor_can_product(v_actor, o.product_code)
         and coalesce(o.source_created_at, o.created_at) >= (v_date_from::timestamp at time zone 'Asia/Jakarta')
         and coalesce(o.source_created_at, o.created_at) < ((v_date_to + 1)::timestamp at time zone 'Asia/Jakarta')
    ),
    orders_base as (
      select * from orders_raw
       where order_date between v_date_from and v_date_to
    ),
    reports_base as (
      select r.id, r.batch, public.normalize_batch(r.batch) as batch_key,
             r.event_type,
             r.date_from, r.date_to, r.spend::numeric(18,2) as spend,
             round(r.spend * r.tax_percent / 100, 2)::numeric(18,2) as tax_amount,
             p.code_normalized as product_key, p.code as product_code, p.name as product_name,
             a.code_normalized as advertiser_key, a.code as advertiser_code, a.name as advertiser_name
        from public.ad_spend_reports r
        join public.products p on p.id = r.product_id
        join public.advertisers a on a.id = r.advertiser_id
       where public.actor_can_product(v_actor, p.code)
         and (v_own_advertiser_key is null or a.code_normalized = v_own_advertiser_key)
         and (v_product_key is null or p.code_normalized = v_product_key)
         and (v_batch_key is null or r.batch = v_batch_key)
         and (v_event_type is null or r.event_type = v_event_type)
         and r.date_from <= v_date_to
         and r.date_to >= v_date_from
      union all
      select r.id, r.batch, public.normalize_batch(r.batch) as batch_key,
             r.event_type,
             r.date_from, r.date_to, r.spend::numeric(18,2) as spend,
             r.tax_amount::numeric(18,2) as tax_amount,
             public.normalize_code(r.product_code) as product_key, r.product_code, r.product_name,
             public.normalize_code(r.advertiser_code) as advertiser_key, r.advertiser_code, r.advertiser_name
        from public.ad_spend_resumes r
       where (
               r.card_id is null
               or not exists (
                 select 1 from public.ad_spend_reports ar where ar.card_id = r.card_id
               )
             )
         and public.actor_can_product(v_actor, r.product_code)
         and (v_own_advertiser_key is null or public.normalize_code(r.advertiser_code) = v_own_advertiser_key)
         and (v_product_key is null or public.normalize_code(r.product_code) = v_product_key)
         and (v_batch_key is null or public.normalize_batch(r.batch) = v_batch_key)
         and (v_event_type is null or r.event_type is null or r.event_type = v_event_type)
         and r.date_from <= v_date_to
         and r.date_to >= v_date_from
    ),
    deadline_advertisers as (
      select a.code_normalized as advertiser_key,
             a.code as advertiser_code,
             a.name as advertiser_name
        from public.ad_calendar ac
        join public.products p on p.code = ac.product_code
        join public.advertisers a on a.id = ac.advertiser_id
        left join public.event_calendar e on e.id = ac.event_id
       where public.actor_can_product(v_actor, p.code)
         and (v_own_advertiser_key is null or a.code_normalized = v_own_advertiser_key)
         and (v_product_key is null or p.code_normalized = v_product_key)
         and (v_batch_key is null or ac.batch = v_batch_key)
         and (
           v_event_type is null
           or coalesce(
             ac.event_type,
             case lower(btrim(coalesce(e.category, '')))
               when 'webinar' then 'Webinar Online'
               when 'seminar' then 'Seminar Offline'
               when 'workshop' then 'Seminar Offline'
               when 'hybrid' then 'Hybrid'
               else null
             end
           ) = v_event_type
         )
         and ac.deadline_date between v_date_from and v_date_to
    ),
    advertiser_dim as (
      select advertiser_key,
             max(advertiser_code) as advertiser_code,
             max(advertiser_name) as advertiser_name
        from (
          select advertiser_key, advertiser_code, advertiser_name from orders_base
          union all
          select advertiser_key, advertiser_code, advertiser_name from reports_base
          union all
          select advertiser_key, advertiser_code, advertiser_name from deadline_advertisers
        ) u
       group by advertiser_key
    ),
    order_totals as (
      select advertiser_key,
             count(*)::int as leads,
             count(*) filter (where app_status = 'Paid')::int as paid,
             coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
             coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
        from orders_base
       group by advertiser_key
    ),
    spend_totals as (
      select advertiser_key,
             sum(spend * (least(date_to, v_date_to) - greatest(date_from, v_date_from) + 1)::numeric
                 / (date_to - date_from + 1))::numeric(18,2) as spend,
             sum(tax_amount * (least(date_to, v_date_to) - greatest(date_from, v_date_from) + 1)::numeric
                 / (date_to - date_from + 1))::numeric(18,2) as tax_amount
        from reports_base
       group by advertiser_key
    ),
    covered_tickets as (
      select o.advertiser_key, coalesce(sum(o.quantity), 0)::int as tickets
        from orders_base o
       where o.app_status = 'Paid'
         and exists (
           select 1 from reports_base r
            where r.advertiser_key = o.advertiser_key
              and r.product_key = o.product_key
              and r.batch_key = o.batch_key
              and (r.event_type is null or o.event_type is null or r.event_type = o.event_type)
              and o.order_date between r.date_from and r.date_to
         )
       group by o.advertiser_key
    ),
    product_totals as (
      select advertiser_key, product_key,
             max(product_code) as product_code,
             max(product_name) as product_name,
             coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
             coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
        from orders_base
       group by advertiser_key, product_key
      having coalesce(sum(quantity) filter (where app_status = 'Paid'), 0) > 0
    ),
    top_products as (
      select *, row_number() over (
        partition by advertiser_key
        order by tickets desc, omzet desc, product_name
      ) as rn
        from product_totals
    ),
    prev_period as (
      select (date_trunc('month', v_date_to) - interval '1 month')::date as from_date,
             (date_trunc('month', v_date_to) - interval '1 day')::date as to_date
    ),
    prev_orders as (
      select public.normalize_code(o.advertiser_code) as advertiser_key,
             coalesce(sum(o.quantity) filter (where o.app_status = 'Paid'), 0)::int as tickets
        from public.orders o, prev_period pp
       where o.product_parse_status = 'valid'
         and o.advertiser_code is not null
         and (v_own_advertiser_key is null or public.normalize_code(o.advertiser_code) = v_own_advertiser_key)
         and (v_product_key is null or public.normalize_code(o.product_code) = v_product_key)
         and (v_batch_key is null or public.normalize_batch(o.batch) = v_batch_key)
         and (v_event_type is null or o.event_type = v_event_type)
         and public.actor_can_product(v_actor, o.product_code)
         and coalesce(o.source_created_at, o.created_at) >= (pp.from_date::timestamp at time zone 'Asia/Jakarta')
         and coalesce(o.source_created_at, o.created_at) < ((pp.to_date + 1)::timestamp at time zone 'Asia/Jakarta')
       group by public.normalize_code(o.advertiser_code)
    ),
    discipline as (
      select * from public.ad_calendar_scores(v_actor, v_date_from, v_date_to, null, v_product_key, v_batch_key, v_event_type)
    )
    select jsonb_build_object(
      'advertisers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'advertiser_code', d.advertiser_code,
          'advertiser_name', d.advertiser_name,
          'spend', coalesce(s.spend, 0),
          'tax_amount', coalesce(s.tax_amount, 0),
          'total_spend', coalesce(s.spend, 0) + coalesce(s.tax_amount, 0),
          'leads', coalesce(o.leads, 0),
          'paid', coalesce(o.paid, 0),
          'tickets', coalesce(o.tickets, 0),
          'prev_tickets', coalesce(po.tickets, 0),
          'omzet', coalesce(o.omzet, 0),
          'profit', coalesce(o.omzet, 0) - (coalesce(s.spend, 0) + coalesce(s.tax_amount, 0)),
          'closing_rate', case when coalesce(o.leads, 0) > 0
            then coalesce(o.tickets, 0)::numeric / o.leads else null end,
          'roas', case when coalesce(s.spend, 0) + coalesce(s.tax_amount, 0) > 0
            then coalesce(o.omzet, 0) / (coalesce(s.spend, 0) + coalesce(s.tax_amount, 0)) else null end,
          'coverage', case when coalesce(o.tickets, 0) > 0
            then coalesce(c.tickets, 0)::numeric / o.tickets else null end,
          'discipline_rate', case when coalesce(ds.batches, 0) > 0
            then ds.total_score::numeric / (ds.batches * 10) else null end,
          'discipline_score', coalesce(ds.total_score, 0),
          'discipline_batches', coalesce(ds.batches, 0),
          'discipline_on_time', coalesce(ds.on_time, 0),
          'discipline_late', coalesce(ds.late, 0),
          'discipline_unpublished', coalesce(ds.unpublished, 0),
          'discipline_upcoming', coalesce(ds.upcoming, 0),
          'top_products', coalesce((
            select jsonb_agg(jsonb_build_object(
              'product_code', tp.product_code,
              'product_name', tp.product_name,
              'tickets', tp.tickets,
              'omzet', tp.omzet
            ) order by tp.rn)
              from top_products tp
             where tp.advertiser_key = d.advertiser_key and tp.rn <= 2
          ), '[]'::jsonb)
        ) order by coalesce(o.omzet, 0) desc, coalesce(o.tickets, 0) desc, d.advertiser_name)
          from advertiser_dim d
          left join order_totals o on o.advertiser_key = d.advertiser_key
          left join spend_totals s on s.advertiser_key = d.advertiser_key
          left join covered_tickets c on c.advertiser_key = d.advertiser_key
          left join prev_orders po on po.advertiser_key = d.advertiser_key
          left join discipline ds on ds.advertiser_key = d.advertiser_key
      ), '[]'::jsonb)
    ) into v_result;

    return v_result;
  end if;

  v_bucket := case v_granularity when 'day' then interval '1 day'
                                 when 'month' then interval '1 month'
                                 else interval '1 year' end;
  v_series_to := v_date_to;
  v_series_from := (date_trunc(v_granularity, v_date_from) - interval '1 year')::date;
  v_first_period := date_trunc(v_granularity, v_date_from)::date;
  v_last_period := date_trunc(v_granularity, v_date_to)::date;

  with orders_ext as (
    select o.order_id,
           public.normalize_code(o.product_code) as product_key,
           o.product_code, o.product_name,
           public.normalize_batch(o.batch) as batch_key, o.batch,
           o.event_type,
           o.app_status, o.quantity, o.gross_amount,
           (coalesce(o.source_created_at, o.created_at) at time zone 'Asia/Jakarta')::date as order_date
      from public.orders o
     where o.product_parse_status = 'valid'
       and public.normalize_code(o.advertiser_code) = v_advertiser_key
       and (v_product_key is null or public.normalize_code(o.product_code) = v_product_key)
       and (v_batch_key is null or public.normalize_batch(o.batch) = v_batch_key)
       and (v_event_type is null or o.event_type = v_event_type)
       and public.actor_can_product(v_actor, o.product_code)
       and coalesce(o.source_created_at, o.created_at) >= (v_series_from::timestamp at time zone 'Asia/Jakarta')
       and coalesce(o.source_created_at, o.created_at) < ((v_series_to + 1)::timestamp at time zone 'Asia/Jakarta')
  ),
  orders_base as (
    select * from orders_ext
     where order_date between v_date_from and v_date_to
  ),
  reports_ext as (
    select r.id, r.batch, public.normalize_batch(r.batch) as batch_key,
           r.event_type,
           r.date_from, r.date_to, r.spend::numeric(18,2) as spend,
           round(r.spend * r.tax_percent / 100, 2)::numeric(18,2) as tax_amount,
           p.code_normalized as product_key, p.code as product_code, p.name as product_name
      from public.ad_spend_reports r
      join public.products p on p.id = r.product_id
      join public.advertisers a on a.id = r.advertiser_id
     where a.code_normalized = v_advertiser_key
       and public.actor_can_product(v_actor, p.code)
       and (v_product_key is null or p.code_normalized = v_product_key)
       and (v_batch_key is null or r.batch = v_batch_key)
       and (v_event_type is null or r.event_type = v_event_type)
       and r.date_from <= v_series_to
       and r.date_to >= v_series_from
    union all
    select r.id, r.batch, public.normalize_batch(r.batch) as batch_key,
           r.event_type,
           r.date_from, r.date_to, r.spend::numeric(18,2) as spend,
           r.tax_amount::numeric(18,2) as tax_amount,
           public.normalize_code(r.product_code) as product_key, r.product_code, r.product_name
      from public.ad_spend_resumes r
     where (
             r.card_id is null
             or not exists (
               select 1 from public.ad_spend_reports ar where ar.card_id = r.card_id
             )
           )
       and public.normalize_code(r.advertiser_code) = v_advertiser_key
       and public.actor_can_product(v_actor, r.product_code)
       and (v_product_key is null or public.normalize_code(r.product_code) = v_product_key)
       and (v_batch_key is null or public.normalize_batch(r.batch) = v_batch_key)
       and (v_event_type is null or r.event_type is null or r.event_type = v_event_type)
       and r.date_from <= v_series_to
       and r.date_to >= v_series_from
  ),
  reports_base as (
    select * from reports_ext
     where date_from <= v_date_to and date_to >= v_date_from
  ),
  periods as (
    select gs::date as period_start,
           least((gs + v_bucket - interval '1 day')::date, v_series_to) as period_end
      from generate_series(date_trunc(v_granularity, v_series_from), v_last_period, v_bucket) gs
  ),
  reports_ext_clipped as (
    select r.*,
           greatest(r.date_from, v_series_from) as alloc_from,
           least(r.date_to, v_series_to) as alloc_to
      from reports_ext r
  ),
  order_periods_ext as (
    select date_trunc(v_granularity, order_date)::date as period_start,
           count(*)::int as leads,
           count(*) filter (where app_status = 'Paid')::int as paid,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
      from orders_ext
     where order_date between v_series_from and v_series_to
     group by date_trunc(v_granularity, order_date)::date
  ),
  spend_periods_ext as (
    select p.period_start,
           sum(r.spend * (least(r.alloc_to, p.period_end) - greatest(r.alloc_from, p.period_start) + 1)::numeric
               / (r.date_to - r.date_from + 1))::numeric(18,2) as spend,
           sum(r.tax_amount * (least(r.alloc_to, p.period_end) - greatest(r.alloc_from, p.period_start) + 1)::numeric
               / (r.date_to - r.date_from + 1))::numeric(18,2) as tax_amount
      from periods p
      join reports_ext_clipped r
        on r.alloc_from <= p.period_end
       and r.alloc_to >= p.period_start
     group by p.period_start
  ),
  metrics_ext as (
    select p.period_start,
           coalesce(sp.spend, 0)::numeric(18,2) as spend,
           coalesce(sp.tax_amount, 0)::numeric(18,2) as tax_amount,
           coalesce(op.leads, 0) as leads,
           coalesce(op.paid, 0) as paid,
           coalesce(op.tickets, 0) as tickets,
           coalesce(op.omzet, 0)::numeric(18,2) as omzet,
           (coalesce(op.omzet, 0) - (coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0)))::numeric(18,2) as profit,
           case when coalesce(op.leads, 0) > 0
             then coalesce(op.tickets, 0)::numeric / op.leads else null end as closing_rate,
           case when coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0) > 0
             then coalesce(op.omzet, 0) / (coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0)) else null end as roas
      from periods p
      left join order_periods_ext op on op.period_start = p.period_start
      left join spend_periods_ext sp on sp.period_start = p.period_start
  ),
  metrics_ext_with_prev as (
    select m.period_start,
           lag(m.spend) over w as prev_spend,
           lag(m.tax_amount) over w as prev_tax_amount,
           lag(m.leads) over w as prev_leads,
           lag(m.paid) over w as prev_paid,
           lag(m.tickets) over w as prev_tickets,
           lag(m.omzet) over w as prev_omzet,
           lag(m.profit) over w as prev_profit,
           lag(m.closing_rate) over w as prev_closing_rate,
           lag(m.roas) over w as prev_roas,
           y.spend as yoy_spend,
           y.tax_amount as yoy_tax_amount,
           y.leads as yoy_leads,
           y.paid as yoy_paid,
           y.tickets as yoy_tickets,
           y.omzet as yoy_omzet,
           y.profit as yoy_profit,
           y.closing_rate as yoy_closing_rate,
           y.roas as yoy_roas
      from metrics_ext m
      left join metrics_ext y on y.period_start = (m.period_start - interval '1 year')::date
      window w as (order by m.period_start)
  ),
  reports_selected_clipped as (
    select r.*,
           greatest(r.date_from, v_date_from) as alloc_from,
           least(r.date_to, v_date_to) as alloc_to
      from reports_base r
  ),
  order_periods_selected as (
    select date_trunc(v_granularity, order_date)::date as period_start,
           count(*)::int as leads,
           count(*) filter (where app_status = 'Paid')::int as paid,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
      from orders_base
     group by date_trunc(v_granularity, order_date)::date
  ),
  spend_periods_selected as (
    select p.period_start,
           sum(r.spend * (least(r.alloc_to, p.period_end) - greatest(r.alloc_from, p.period_start) + 1)::numeric
               / (r.date_to - r.date_from + 1))::numeric(18,2) as spend,
           sum(r.tax_amount * (least(r.alloc_to, p.period_end) - greatest(r.alloc_from, p.period_start) + 1)::numeric
               / (r.date_to - r.date_from + 1))::numeric(18,2) as tax_amount
      from periods p
      join reports_selected_clipped r
        on r.alloc_from <= p.period_end
       and r.alloc_to >= p.period_start
     group by p.period_start
  ),
  metrics_selected as (
    select p.period_start, p.period_end,
           coalesce(sp.spend, 0)::numeric(18,2) as spend,
           coalesce(sp.tax_amount, 0)::numeric(18,2) as tax_amount,
           (coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0))::numeric(18,2) as total_spend,
           coalesce(op.leads, 0) as leads,
           coalesce(op.paid, 0) as paid,
           coalesce(op.tickets, 0) as tickets,
           coalesce(op.omzet, 0)::numeric(18,2) as omzet,
           (coalesce(op.omzet, 0) - (coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0)))::numeric(18,2) as profit,
           case when coalesce(op.leads, 0) > 0
             then coalesce(op.tickets, 0)::numeric / op.leads else null end as closing_rate,
           case when coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0) > 0
             then coalesce(op.omzet, 0) / (coalesce(sp.spend, 0) + coalesce(sp.tax_amount, 0)) else null end as roas
      from periods p
      left join order_periods_selected op on op.period_start = p.period_start
      left join spend_periods_selected sp on sp.period_start = p.period_start
  ),
  selected_rows as (
    select ms.period_start, ms.period_end,
           ms.spend, ms.tax_amount, ms.total_spend, ms.leads, ms.paid, ms.tickets,
           ms.omzet, ms.profit, ms.closing_rate, ms.roas,
           (ms.period_start < v_date_from
            or ms.period_end < (ms.period_start + v_bucket - interval '1 day')::date) as is_partial,
           me.prev_spend, me.prev_tax_amount, me.prev_leads, me.prev_paid, me.prev_tickets,
           me.prev_omzet, me.prev_profit, me.prev_closing_rate, me.prev_roas,
           me.yoy_spend, me.yoy_tax_amount, me.yoy_leads, me.yoy_paid, me.yoy_tickets,
           me.yoy_omzet, me.yoy_profit, me.yoy_closing_rate, me.yoy_roas
      from metrics_selected ms
      left join metrics_ext_with_prev me on me.period_start = ms.period_start
     where ms.period_start between v_first_period and v_last_period
  ),
  coverage_total as (
    select coalesce(sum(o.quantity), 0)::int as tickets
      from orders_base o
     where o.app_status = 'Paid'
       and exists (
         select 1 from reports_base r
          where r.product_key = o.product_key
            and r.batch_key = o.batch_key
            and (r.event_type is null or o.event_type is null or r.event_type = o.event_type)
            and o.order_date between r.date_from and r.date_to
       )
  ),
  product_totals as (
    select product_key,
           max(product_code) as product_code,
           max(product_name) as product_name,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
      from orders_base
     group by product_key
    having coalesce(sum(quantity) filter (where app_status = 'Paid'), 0) > 0
  ),
  batch_totals as (
    select batch_key, event_type, max(batch) as batch,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18,2) as omzet
      from orders_base
     group by batch_key, event_type
    having coalesce(sum(quantity) filter (where app_status = 'Paid'), 0) > 0
  ),
  batch_spend as (
    select batch_key, event_type,
           sum(spend * (least(date_to, v_date_to) - greatest(date_from, v_date_from) + 1)::numeric
               / (date_to - date_from + 1))::numeric(18,2) as spend,
           sum(tax_amount * (least(date_to, v_date_to) - greatest(date_from, v_date_from) + 1)::numeric
               / (date_to - date_from + 1))::numeric(18,2) as tax_amount
      from reports_base
     group by batch_key, event_type
  ),
  discipline as (
    select * from public.ad_calendar_scores(v_actor, v_date_from, v_date_to, v_advertiser_key, v_product_key, v_batch_key, v_event_type)
  ),
  summary as (
    select coalesce(sum(spend), 0)::numeric(18,2) as spend,
           coalesce(sum(tax_amount), 0)::numeric(18,2) as tax_amount,
           coalesce(sum(total_spend), 0)::numeric(18,2) as total_spend,
           coalesce(sum(leads), 0)::int as leads,
           coalesce(sum(paid), 0)::int as paid,
           coalesce(sum(tickets), 0)::int as tickets,
           coalesce(sum(omzet), 0)::numeric(18,2) as omzet,
           coalesce(sum(profit), 0)::numeric(18,2) as profit,
           case when coalesce(sum(leads), 0) > 0
             then coalesce(sum(tickets), 0)::numeric / sum(leads) else null end as closing_rate,
           case when coalesce(sum(total_spend), 0) > 0
             then coalesce(sum(omzet), 0) / sum(total_spend) else null end as roas,
           case when coalesce(sum(tickets), 0) > 0
             then (select tickets from coverage_total)::numeric / sum(tickets) else null end as coverage
      from metrics_selected
     where period_start between v_first_period and v_last_period
  )
  select jsonb_build_object(
    'summary', (select to_jsonb(s) || jsonb_build_object(
      'discipline_rate', (select case when batches > 0 then total_score::numeric / (batches * 10) else null end from discipline),
      'discipline_score', (select coalesce(total_score, 0) from discipline),
      'discipline_batches', (select coalesce(batches, 0) from discipline),
      'discipline_on_time', (select coalesce(on_time, 0) from discipline),
      'discipline_late', (select coalesce(late, 0) from discipline),
      'discipline_unpublished', (select coalesce(unpublished, 0) from discipline),
      'discipline_upcoming', (select coalesce(upcoming, 0) from discipline)
    ) from summary s),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period_start', r.period_start,
        'period_end', r.period_end,
        'is_partial', r.is_partial,
        'spend', r.spend,
        'tax_amount', r.tax_amount,
        'total_spend', r.total_spend,
        'leads', r.leads,
        'paid', r.paid,
        'tickets', r.tickets,
        'omzet', r.omzet,
        'profit', r.profit,
        'closing_rate', r.closing_rate,
        'roas', r.roas,
        'prev', case when r.is_partial then null else jsonb_build_object(
          'spend', r.prev_spend, 'tax_amount', r.prev_tax_amount,
          'leads', r.prev_leads, 'paid', r.prev_paid, 'tickets', r.prev_tickets,
          'omzet', r.prev_omzet, 'profit', r.prev_profit,
          'closing_rate', r.prev_closing_rate, 'roas', r.prev_roas
        ) end,
        'yoy', case when r.is_partial then null else jsonb_build_object(
          'spend', r.yoy_spend, 'tax_amount', r.yoy_tax_amount,
          'leads', r.yoy_leads, 'paid', r.yoy_paid, 'tickets', r.yoy_tickets,
          'omzet', r.yoy_omzet, 'profit', r.yoy_profit,
          'closing_rate', r.yoy_closing_rate, 'roas', r.yoy_roas
        ) end
      ) order by r.period_start)
        from selected_rows r
    ), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_code', p.product_code,
        'product_name', p.product_name,
        'tickets', p.tickets,
        'omzet', p.omzet
      ) order by p.tickets desc, p.omzet desc, p.product_name)
        from (select * from product_totals order by tickets desc, omzet desc, product_name limit 2) p
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_code', p.product_code,
        'product_name', p.product_name,
        'tickets', p.tickets,
        'omzet', p.omzet
      ) order by p.tickets desc, p.omzet desc, p.product_name)
        from product_totals p
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch', b.batch,
        'event_type', b.event_type,
        'spend', coalesce(bs.spend, 0),
        'tax_amount', coalesce(bs.tax_amount, 0),
        'total_spend', coalesce(bs.spend, 0) + coalesce(bs.tax_amount, 0),
        'tickets', b.tickets,
        'omzet', b.omzet,
        'profit', b.omzet - (coalesce(bs.spend, 0) + coalesce(bs.tax_amount, 0)),
        'roas', case when coalesce(bs.spend, 0) + coalesce(bs.tax_amount, 0) > 0
          then b.omzet / (coalesce(bs.spend, 0) + coalesce(bs.tax_amount, 0)) else null end
      ) order by b.tickets desc, b.omzet desc, b.batch, b.event_type)
        from batch_totals b
        left join batch_spend bs
          on bs.batch_key = b.batch_key
         and bs.event_type is not distinct from b.event_type
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.advertiser_performance(text, text, text, date, date, text, text) from public, anon, authenticated;
grant execute on function public.advertiser_performance(text, text, text, date, date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. advertiser_breakdown: tambah p_event_type & pecah per (produk, batch, event_type)
-- ---------------------------------------------------------------------------
drop function if exists public.advertiser_breakdown(text, text, text, integer, integer, integer);

create or replace function public.advertiser_breakdown(
  p_advertiser_code text default null,
  p_product_code text default null,
  p_batch text default null,
  p_limit integer default 200,
  p_recent_batches_per_product integer default null,
  p_batch_limit integer default null,
  p_event_type text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_own_advertiser_key text;
  v_advertiser_key text;
  v_product_key text;
  v_batch_key text;
  v_event_type text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_recent_per_product integer := case
    when p_recent_batches_per_product is null then null
    else least(greatest(p_recent_batches_per_product, 1), 50) end;
  v_batch_limit integer := case
    when p_batch_limit is null then null
    else least(greatest(p_batch_limit, 1), 50) end;
  v_result jsonb;
begin
  if not public.has_permission('operasional.analytics') then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  select a.code_normalized into v_own_advertiser_key
    from public.users u
    join public.advertisers a on a.id = u.advertiser_id
   where u.id = v_actor;

  v_advertiser_key := case when nullif(btrim(coalesce(p_advertiser_code, '')), '') is null
    then null else public.normalize_code(btrim(p_advertiser_code)) end;
  v_product_key := case when nullif(btrim(coalesce(p_product_code, '')), '') is null
    then null else public.normalize_code(btrim(p_product_code)) end;
  v_batch_key := case when nullif(btrim(coalesce(p_batch, '')), '') is null
    then null else public.normalize_batch(btrim(p_batch)) end;

  if v_own_advertiser_key is not null then
    if v_advertiser_key is not null and v_advertiser_key <> v_own_advertiser_key then
      raise exception using errcode = 'DF006', message = 'FORBIDDEN';
    end if;
    v_advertiser_key := v_own_advertiser_key;
  end if;

  if v_advertiser_key is null then
    raise exception using errcode = 'DF011', message = 'INVALID_ARGUMENT';
  end if;

  with orders_all as (
    select public.normalize_code(o.product_code) as product_key,
           o.product_code,
           o.product_name,
           public.normalize_batch(o.batch) as batch_key,
           o.batch,
           o.event_type,
           o.app_status,
           o.quantity,
           o.gross_amount,
           (coalesce(o.source_created_at, o.created_at) at time zone 'Asia/Jakarta')::date as order_date
      from public.orders o
     where o.product_parse_status = 'valid'
       and public.normalize_code(o.advertiser_code) = v_advertiser_key
       and (v_product_key is null or public.normalize_code(o.product_code) = v_product_key)
       and (v_batch_key is null or public.normalize_batch(o.batch) = v_batch_key)
       and (v_event_type is null or o.event_type = v_event_type)
       and public.actor_can_product(v_actor, o.product_code)
  ),
  reports_all as (
    select r.batch as batch_key,
           r.batch,
           r.event_type,
           p.code_normalized as product_key,
           p.code as product_code,
           p.name as product_name,
           r.spend,
           round(r.spend * r.tax_percent / 100, 2) as tax_amount,
           r.date_to as report_date
      from public.ad_spend_reports r
      join public.products p on p.id = r.product_id
      join public.advertisers a on a.id = r.advertiser_id
     where a.code_normalized = v_advertiser_key
       and (v_product_key is null or p.code_normalized = v_product_key)
       and (v_batch_key is null or r.batch = v_batch_key)
       and (v_event_type is null or r.event_type = v_event_type)
       and public.actor_can_product(v_actor, p.code)
  ),
  batch_activity as (
    select product_key, batch_key, event_type,
           max(order_date) as last_order_date,
           max(report_date) as last_report_date
      from (
        select product_key, batch_key, event_type, order_date, null::date as report_date from orders_all
        union all
        select product_key, batch_key, event_type, null::date, report_date from reports_all
      ) u
     group by product_key, batch_key, event_type
  ),
  batch_rank as (
    select product_key, batch_key, event_type,
           greatest(last_order_date, last_report_date) as last_activity,
           row_number() over (
             partition by product_key
             order by greatest(last_order_date, last_report_date) desc nulls last, batch_key desc, event_type
           )::int as product_rank,
           row_number() over (
             order by greatest(last_order_date, last_report_date) desc nulls last, batch_key desc, product_key, event_type
           )::int as overall_rank
      from batch_activity
  ),
  orders_scoped as (
    select o.*
      from orders_all o
      join batch_rank br
        on br.product_key = o.product_key
       and coalesce(br.batch_key, '') = coalesce(o.batch_key, '')
       and br.event_type is not distinct from o.event_type
     where v_recent_per_product is null or br.product_rank <= v_recent_per_product
  ),
  reports_scoped as (
    select r.*
      from reports_all r
      join batch_rank br
        on br.product_key = r.product_key
       and coalesce(br.batch_key, '') = coalesce(r.batch_key, '')
       and br.event_type is not distinct from r.event_type
     where v_recent_per_product is null or br.product_rank <= v_recent_per_product
  ),
  order_products as (
    select product_key,
           max(product_code) as product_code,
           max(product_name) as product_name,
           count(*)::int as leads,
           count(*) filter (where app_status = 'Paid')::int as paid,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18, 2) as omzet
      from orders_scoped
     group by product_key
  ),
  report_products as (
    select product_key,
           max(product_code) as product_code,
           max(product_name) as product_name,
           coalesce(sum(spend), 0)::numeric(18, 2) as spend,
           coalesce(sum(tax_amount), 0)::numeric(18, 2) as tax_amount
      from reports_scoped
     group by product_key
  ),
  product_totals as (
    select coalesce(o.product_key, r.product_key) as product_key,
           coalesce(o.product_code, r.product_code) as product_code,
           coalesce(o.product_name, r.product_name) as product_name,
           coalesce(o.leads, 0) as leads,
           coalesce(o.paid, 0) as paid,
           coalesce(o.tickets, 0) as tickets,
           coalesce(o.omzet, 0)::numeric(18, 2) as omzet,
           coalesce(r.spend, 0)::numeric(18, 2) as spend,
           coalesce(r.tax_amount, 0)::numeric(18, 2) as tax_amount,
           (coalesce(o.omzet, 0) - (coalesce(r.spend, 0) + coalesce(r.tax_amount, 0)))::numeric(18, 2) as profit
      from order_products o
      full join report_products r on r.product_key = o.product_key
     where coalesce(o.tickets, 0) > 0 or coalesce(r.spend, 0) > 0
  ),
  order_batches as (
    select product_key, batch_key, event_type,
           max(batch) as batch,
           max(product_code) as product_code,
           max(product_name) as product_name,
           count(*)::int as leads,
           count(*) filter (where app_status = 'Paid')::int as paid,
           coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::int as tickets,
           coalesce(sum(gross_amount) filter (where app_status = 'Paid'), 0)::numeric(18, 2) as omzet
      from orders_all
     group by product_key, batch_key, event_type
  ),
  report_batches as (
    select product_key, batch_key, event_type,
           max(batch) as batch,
           max(product_code) as product_code,
           max(product_name) as product_name,
           coalesce(sum(spend), 0)::numeric(18, 2) as spend,
           coalesce(sum(tax_amount), 0)::numeric(18, 2) as tax_amount
      from reports_all
     group by product_key, batch_key, event_type
  ),
  batch_totals as (
    select coalesce(o.product_key, r.product_key) as product_key,
           coalesce(o.batch_key, r.batch_key) as batch_key,
           coalesce(o.event_type, r.event_type) as event_type,
           coalesce(o.batch, r.batch) as batch,
           coalesce(o.product_code, r.product_code) as product_code,
           coalesce(o.product_name, r.product_name) as product_name,
           coalesce(o.leads, 0) as leads,
           coalesce(o.paid, 0) as paid,
           coalesce(o.tickets, 0) as tickets,
           coalesce(o.omzet, 0)::numeric(18, 2) as omzet,
           coalesce(r.spend, 0)::numeric(18, 2) as spend,
           coalesce(r.tax_amount, 0)::numeric(18, 2) as tax_amount,
           (coalesce(o.omzet, 0) - (coalesce(r.spend, 0) + coalesce(r.tax_amount, 0)))::numeric(18, 2) as profit
      from order_batches o
      full join report_batches r
        on r.product_key = o.product_key
       and coalesce(r.batch_key, '') = coalesce(o.batch_key, '')
       and r.event_type is not distinct from o.event_type
     where coalesce(o.tickets, 0) > 0 or coalesce(r.spend, 0) > 0
  )
  select jsonb_build_object(
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_code', p.product_code,
        'product_name', p.product_name,
        'leads', p.leads,
        'paid', p.paid,
        'tickets', p.tickets,
        'omzet', p.omzet,
        'spend', p.spend,
        'tax_amount', p.tax_amount,
        'total_spend', p.spend + p.tax_amount,
        'profit', p.profit,
        'roas', case when p.spend + p.tax_amount > 0
          then p.omzet / (p.spend + p.tax_amount) else null end
      ) order by p.spend desc, p.tickets desc, p.product_name)
        from (select * from product_totals order by spend desc, tickets desc, product_name limit v_limit) p
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch', b.batch,
        'event_type', b.event_type,
        'product_code', b.product_code,
        'product_name', b.product_name,
        'last_activity', b.last_activity,
        'leads', b.leads,
        'paid', b.paid,
        'tickets', b.tickets,
        'omzet', b.omzet,
        'spend', b.spend,
        'tax_amount', b.tax_amount,
        'total_spend', b.spend + b.tax_amount,
        'profit', b.profit,
        'roas', case when b.spend + b.tax_amount > 0
          then b.omzet / (b.spend + b.tax_amount) else null end
      ) order by
        case when v_batch_limit is not null then b.last_activity end desc nulls last,
        case when v_batch_limit is null then b.spend end desc,
        b.tickets desc,
        b.batch,
        b.event_type)
        from (
          select bt.*, br.last_activity, br.overall_rank
            from batch_totals bt
            join batch_rank br
              on br.product_key = bt.product_key
             and coalesce(br.batch_key, '') = coalesce(bt.batch_key, '')
             and br.event_type is not distinct from bt.event_type
           where v_batch_limit is null or br.overall_rank <= v_batch_limit
           order by
             case when v_batch_limit is not null then br.last_activity end desc nulls last,
             case when v_batch_limit is null then bt.spend end desc,
             bt.tickets desc,
             bt.batch,
             bt.event_type
           limit v_limit
        ) b
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;
revoke all on function public.advertiser_breakdown(text, text, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.advertiser_breakdown(text, text, text, integer, integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. recent_batches: pecah per (batch_key, event_type) & dukung p_event_type
-- ---------------------------------------------------------------------------
drop function if exists public.recent_batches(text, text, integer);

create or replace function public.recent_batches(
  p_product_code text,
  p_advertiser_code text default null,
  p_limit integer default 3,
  p_event_type text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 3), 1), 10);
  v_product_key text := nullif(public.normalize_code(p_product_code), '');
  v_advertiser_key text := nullif(public.normalize_code(p_advertiser_code), '');
  v_event_type text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_result jsonb;
begin
  if not (
    public.has_permission('operasional.advertiser_notes') or public.has_permission('operasional.order')
    or public.has_permission('operasional.order_refund') or public.has_permission('operasional.dashboard')
    or public.has_permission('operasional.presensi') or public.has_permission('operasional.report_spend')
    or public.has_permission('operasional.analytics') or public.has_permission('config.report_tax')
    or public.has_permission('action.ots')
  ) then
    raise exception using errcode = 'DF006', message = 'FORBIDDEN';
  end if;

  if v_product_key is null then
    return jsonb_build_object('batches', '[]'::jsonb);
  end if;

  with filtered as (
    select
      public.normalize_batch(o.batch) as batch_key,
      o.batch, o.event_type, o.product_code, o.product_name,
      o.advertiser_code, o.advertiser_name,
      o.created_at, o.quantity, o.app_status
    from public.orders o
    where public.actor_can_product(v_actor, o.product_code)
      and o.product_parse_status = 'valid'
      and coalesce(o.source, 'orderonline') = 'orderonline'
      and public.normalize_code(o.product_code) = v_product_key
      and nullif(btrim(o.batch), '') is not null
      and (v_advertiser_key is null or public.normalize_code(o.advertiser_code) = v_advertiser_key)
      and (v_event_type is null or o.event_type = v_event_type)
  ),
  latest as (
    select distinct on (batch_key, event_type)
      batch_key, event_type, batch, product_code, product_name,
      advertiser_code, advertiser_name, created_at as last_activity
    from filtered
    order by batch_key, event_type, created_at desc
  ),
  stats as (
    select
      batch_key, event_type,
      count(*)::integer as orders,
      coalesce(sum(quantity) filter (where app_status = 'Paid'), 0)::integer as tickets
    from filtered
    group by batch_key, event_type
  ),
  result as (
    select
      l.batch, l.event_type, l.product_code, l.product_name,
      l.advertiser_code, l.advertiser_name, l.last_activity,
      s.orders, s.tickets
    from latest l
    join stats s
      on s.batch_key = l.batch_key
     and s.event_type is not distinct from l.event_type
    order by l.last_activity desc, l.batch, l.event_type
    limit v_limit
  )
  select jsonb_build_object(
    'batches',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'batch', r.batch,
        'event_type', r.event_type,
        'product_code', r.product_code,
        'product_name', r.product_name,
        'advertiser_code', r.advertiser_code,
        'advertiser_name', r.advertiser_name,
        'last_activity', r.last_activity,
        'orders', r.orders,
        'tickets', r.tickets
      ) order by r.last_activity desc, r.batch, r.event_type)
      from result r
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;
revoke all on function public.recent_batches(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.recent_batches(text, text, integer, text) to authenticated, service_role;

notify pgrst, 'reload schema';
