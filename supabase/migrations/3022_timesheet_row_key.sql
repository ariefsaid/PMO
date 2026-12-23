-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "if array_length(p_delete_ids, 1) is not null then" | Deletes now require an exact preimage.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "delete from public.timesheet_entries" | Deletes now require an exact preimage.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "where id = any(p_delete_ids) and timesheet_id = v_sheet_id;" | Deletes now require an exact preimage.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "v_attribution record;" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "insert into public.timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours, notes)" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "select v_org, v_sheet_id, u.project_id, u.entry_date, u.hours, u.notes" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "from jsonb_to_recordset(p_upserts)" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "as u(project_id uuid, entry_date date, hours numeric, notes text)" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "on conflict (timesheet_id, project_id, entry_date)" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "do update set hours = excluded.hours, notes = excluded.notes;" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "for v_attribution in" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "select te.id, nullif(e->>'work_order_id', '')::uuid as work_order_id," | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "nullif(e->>'discipline_id', '')::uuid as discipline_id" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "from jsonb_array_elements(p_upserts) e" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "join public.timesheet_entries te on te.timesheet_id = v_sheet_id" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "and te.project_id = (e->>'project_id')::uuid and te.entry_date = (e->>'entry_date')::date" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "where (e ? 'work_order_id' or e ? 'discipline_id')" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "and (te.work_order_id is distinct from nullif(e->>'work_order_id', '')::uuid" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "or te.discipline_id is distinct from nullif(e->>'discipline_id', '')::uuid)" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "loop" | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "perform public.set_cost_attribution('timesheet_entry', array[v_attribution.id]," | Composite cell identity replaces the project-day upsert and attribution pass.
-- drops: save_timesheet_week(uuid,date,jsonb,uuid[]) | "v_attribution.work_order_id, v_attribution.discipline_id);" | Composite cell identity replaces the project-day upsert and attribution pass.
-- 3022: retain one timesheet cell per project, work order, discipline and day.
-- Existing entries are unchanged. NULL attribution is a real, unique key value.
-- Rollback refuses while two rows share the former project/day key.
-- Rollback: supabase/migrations/rollback/3022_timesheet_row_key_down.sql
alter table public.timesheet_entries drop constraint timesheet_entries_cell_uq;
alter table public.timesheet_entries add constraint timesheet_entries_cell_uq
  unique nulls not distinct (timesheet_id, project_id, entry_date, work_order_id, discipline_id);

create or replace function public.save_timesheet_week(
  p_timesheet_id uuid, p_week_start_date date, p_upserts jsonb default '[]'::jsonb,
  p_delete_ids uuid[] default '{}'::uuid[])
  returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid        uuid := auth.uid();
  v_org        uuid := auth_org_id();
  v_sheet_id   uuid := p_timesheet_id;
  v_owner      uuid;
  v_status     timesheet_status;
  v_sheet_org  uuid;
  v_sheet_week date;
  v_bad_proj   int;
  v_bad_date   int;
  v_item jsonb;
  v_project uuid;
  v_date date;
  v_id uuid;
  v_work_order uuid;
  v_discipline uuid;
begin
  perform public.assert_not_light();
  -- ⚑ 0180 (FR-AMG-001): user-JWT-only caller — this RPC already refuses a NULL auth.uid() below, so
  -- it never had a machine caller to protect. Placed FIRST so an offboarded user gets the offboarding
  -- message rather than a bare 'not authenticated'/'no org context'.
  perform public.assert_is_active_member();
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if v_org is null then
    raise exception 'no org context' using errcode = '42501';
  end if;
  -- 0268: the same role set as timesheet_entries_write (and the FE's timesheet create/edit) —
  -- this definer bypasses that policy, so it must state the set itself.
  if auth_role() is null or auth_role() not in ('Admin','Executive','Project Manager','Engineer') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- 1. Resolve (or create) the Draft sheet. Creating self-stamps user_id = caller.
  if v_sheet_id is null then
    insert into public.timesheets (org_id, user_id, week_start_date, status)
    values (v_org, v_uid, p_week_start_date, 'Draft')
    returning id into v_sheet_id;
  end if;

  -- 2. Ownership + Draft + tenancy re-assertion (mirrors timesheets_insert / entries_write RLS).
  --    (i) week_start_date is read HERE: the sheet — not the caller's argument — defines the week.
  select user_id, status, org_id, week_start_date
    into v_owner, v_status, v_sheet_org, v_sheet_week
    from public.timesheets where id = v_sheet_id for update;
  if v_owner is null then
    raise exception 'timesheet not found' using errcode = 'P0002';
  end if;
  if v_sheet_org is distinct from v_org or v_owner is distinct from v_uid then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_status <> 'Draft' then
    raise exception 'timesheet is not editable (status %)', v_status using errcode = 'P0001';
  end if;

  -- 2b. (ii) The caller named a sheet AND a week; if they disagree, one of them is wrong and the
  --     server must not pick. Silently using v_sheet_week would honour a call whose entries were
  --     authored against a different week — the FE's own week is what it renders and diffs against.
  if p_timesheet_id is not null and p_week_start_date is distinct from v_sheet_week then
    raise exception 'p_week_start_date % does not match the timesheet week %',
      to_char(p_week_start_date, 'YYYY-MM-DD'), to_char(v_sheet_week, 'YYYY-MM-DD')
      using errcode = '22023';
  end if;

  -- 3. Upserts. Every referenced project must be in the caller's org (parent-project
  --    tenancy guard from 0011). Reject BEFORE any write if a foreign project appears.
  if jsonb_array_length(p_upserts) > 0 then
    select count(*) into v_bad_proj
      from jsonb_to_recordset(p_upserts) as u(project_id uuid)
     where not exists (
       select 1 from public.projects p where p.id = u.project_id and p.org_id = v_org);
    if v_bad_proj > 0 then
      raise exception 'not authorized' using errcode = '42501';
    end if;

    -- 3b. (iii) Week-bounds preflight against the SHEET's week. Rejecting before any write keeps
    --     0168's all-or-nothing guarantee (no partial draft). `u.entry_date is null` is explicit:
    --     a missing key compares as NULL, which is not TRUE, so a two-sided comparison alone would
    --     let it through to surface as a bare 23502 not-null violation instead of this reason.
    select count(*) into v_bad_date
      from jsonb_to_recordset(p_upserts) as u(entry_date date)
     where u.entry_date is null
        or u.entry_date < v_sheet_week
        or u.entry_date > (v_sheet_week + 6);
    if v_bad_date > 0 then
      raise exception 'entry_date is outside the timesheet week (%)',
        to_char(v_sheet_week, 'YYYY-MM-DD') using errcode = '23514';
    end if;

    -- Each item is either an explicit composite key, a legacy unkeyed cell, or an
    -- existing entry id with its original key. The id form moves attribution without
    -- deleting the entry and refuses a stale pre-image instead of changing another row.
    for v_item in select value from jsonb_array_elements(p_upserts)
      where coalesce((value->>'delete')::boolean, false) = false loop
      v_project := (v_item->>'project_id')::uuid;
      v_date := (v_item->>'entry_date')::date;
      v_id := nullif(v_item->>'id', '')::uuid;
      v_work_order := nullif(v_item->>'work_order_id', '')::uuid;
      v_discipline := nullif(v_item->>'discipline_id', '')::uuid;

      if coalesce((v_item->>'is_new')::boolean, false) then
        if not (v_item ? 'work_order_id' and v_item ? 'discipline_id') then
          raise exception 'new entry requires its complete attribution' using errcode = '22023';
        end if;
        -- Client-generated ids allow a later edit to carry a preimage before refetch.
        -- The insert never updates an existing id or key, including on retry.
      elsif v_id is not null then
        if not (v_item ? 'work_order_id' and v_item ? 'discipline_id'
          and v_item ? 'original_work_order_id' and v_item ? 'original_discipline_id'
          and v_item ? 'original_hours' and v_item ? 'original_notes') then
          raise exception 'entry id requires its complete original values' using errcode = '22023';
        end if;
        perform 1 from public.timesheet_entries e
         where e.id = v_id and e.timesheet_id = v_sheet_id and e.project_id = v_project
           and e.entry_date = v_date
           and e.work_order_id is not distinct from nullif(v_item->>'original_work_order_id', '')::uuid
           and e.discipline_id is not distinct from nullif(v_item->>'original_discipline_id', '')::uuid
           and e.hours is not distinct from (v_item->>'original_hours')::numeric
           and e.notes is not distinct from v_item->>'original_notes'
         for update;
        if not found then
          raise exception 'timesheet entry changed; reload the week' using errcode = '40001';
        end if;
      else
        -- An old client cannot distinguish an attribution edit from a new sibling.
        -- It may create a first project/day cell, but must reload instead of guessing
        -- when any cell is already present.
        if exists (select 1 from public.timesheet_entries e
          where e.timesheet_id = v_sheet_id and e.project_id = v_project and e.entry_date = v_date) then
          raise exception 'timesheet entry changed; reload the week' using errcode = '40001';
        end if;
      end if;
      if v_id is null or coalesce((v_item->>'is_new')::boolean, false) then
        insert into public.timesheet_entries
          (id, org_id, timesheet_id, project_id, entry_date, hours, notes, work_order_id, discipline_id)
        values (coalesce(v_id, gen_random_uuid()), v_org, v_sheet_id, v_project, v_date, (v_item->>'hours')::numeric,
                v_item->>'notes', v_work_order, v_discipline);
      else
        update public.timesheet_entries set hours = (v_item->>'hours')::numeric, notes = v_item->>'notes',
          work_order_id = v_work_order, discipline_id = v_discipline where id = v_id;
      end if;
    end loop;
  end if;

  -- A bare legacy delete may never remove a cell without a preimage. Foreign ids
  -- remain ignored as before, and guarded deletes are pinned to this sheet.
  if exists (select 1 from public.timesheet_entries e
    where e.timesheet_id = v_sheet_id and e.id = any(p_delete_ids)
      and not exists (select 1 from jsonb_array_elements(p_upserts) d
        where coalesce((d->>'delete')::boolean, false) and nullif(d->>'id', '')::uuid = e.id)) then
    raise exception 'timesheet entry changed; reload the week' using errcode = '40001';
  end if;
  for v_item in select value from jsonb_array_elements(p_upserts)
    where coalesce((value->>'delete')::boolean, false) loop
    if not (v_item ? 'id' and v_item ? 'original_work_order_id' and v_item ? 'original_discipline_id'
      and v_item ? 'original_hours' and v_item ? 'original_notes') then
      raise exception 'entry delete requires its complete original values' using errcode = '22023';
    end if;
    delete from public.timesheet_entries e
     where e.id = nullif(v_item->>'id', '')::uuid and e.timesheet_id = v_sheet_id
       and e.project_id = (v_item->>'project_id')::uuid and e.entry_date = (v_item->>'entry_date')::date
       and e.work_order_id is not distinct from nullif(v_item->>'original_work_order_id', '')::uuid
       and e.discipline_id is not distinct from nullif(v_item->>'original_discipline_id', '')::uuid
       and e.hours is not distinct from (v_item->>'original_hours')::numeric
       and e.notes is not distinct from v_item->>'original_notes';
    if not found then
      raise exception 'timesheet entry changed; reload the week' using errcode = '40001';
    end if;
  end loop;

  return v_sheet_id;
end; $$;
