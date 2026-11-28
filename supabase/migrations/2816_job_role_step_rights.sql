-- 2816_job_role_step_rights.sql: job roles gain the rights their steps need; access levels are unchanged.
-- engineer: capture and edit a Draft work order, read the rate catalogue, set a work order's area and check-in point, write its plan,
--   read progress claims and billing steps. planner: link tasks to a work order, write task dependencies. hr_officer: read crew
--   attendance. project_administrator: read work-order equipment hours, manage the scheduled reports that role created.
--   engineer also reads the work order cost amounts (a money-visibility change: masked like a Project Manager's read, price-hiding rule kept in front).
--   equipment_officer: read and renew equipment documents (never archive, never a person's document).
-- Every grant is held-only (actor_holds_job_role): a person with no job role gains nothing. Issuing a work order stays with
-- transition_work_order; the engineer never writes claims, steps or the catalogue. Organisation isolation and active membership hold.
-- Restated from the latest bodies, every line kept: set_work_order_area_group (1384), set_work_order_check_in_area (1550), set_work_order_plan (1170),
-- check_task_work_order, enforce_assignee_status_only (1152), and the five claim read-scope policies as 2044 left them.
-- Rollback: rollback/2816_job_role_step_rights_down.sql
-- drops: check_task_work_order() | "and (new.work_order_id is not null or new.proof_required)" | the planner may name a work order on a new task, so the test also asks who holds the planner key
-- drops: work_order_cost_amounts_unrounded(uuid) | "or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then" | the engineer, reading through the masked wrapper, passes the gate
-- drops: work_order_cost_amounts(uuid) | "or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then" | the engineer passes the gate
-- drops: work_order_cost_amounts(uuid) | "return query" | the query is wrapped so an engineer reads only the work orders they work on
-- drops: work_order_cost_amounts(uuid) | "group by x.work_order_id, x.discipline_id, x.class_id;" | the same query continues into its wrapper (the group by is kept, the semicolon moves after the filter)
-- drops: work_order_cost_amounts(uuid) | "v_pm := public.auth_role() = 'Project Manager';" | the engineer is masked like a Project Manager
-- drops: get_project_finances(uuid) | "if v_role is null or v_role not in ('Admin','Finance','Executive','Project Manager') then" | the engineer passes only inside the cost read (never when it calls this directly)
-- drops: project_finance_actuals(uuid) | "if v_role is null or v_role not in ('Admin','Finance','Executive','Project Manager') then" | the engineer passes only inside the cost read (never when it calls this directly)
-- drops: work_order_cost_amounts_unpriced(uuid) | "if public.auth_role() is null or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then" | the engineer passes only inside the cost read (never when it calls this directly)
-- drops: stock_issue_cost_lines_core(uuid) | "if not public.is_active_member() or public.auth_role() is null or public.auth_role() not in ('Admin','Executive','Finance','Project Manager') then" | the engineer passes only inside the cost read (never when it calls this directly)
-- drops: archive_scheduled_report(uuid) | "v_is_pcm := public.actor_holds_job_role('project_control_manager')" | the project administrator may also manage schedules; the Project Control Manager test is kept inside the new line
-- drops: archive_scheduled_report(uuid) | "and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false);" | kept, re-wrapped inside the new line
-- drops: save_scheduled_report(uuid,text,text,text,integer,time,uuid[],text[],boolean) | "v_is_pcm := public.actor_holds_job_role('project_control_manager')" | the project administrator may also manage schedules; the Project Control Manager test is kept inside the new line
-- drops: save_scheduled_report(uuid,text,text,text,integer,time,uuid[],text[],boolean) | "and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false);" | kept, re-wrapped inside the new line
-- drops: save_scheduled_report(uuid,text,text,text,integer,time,uuid[],text[],boolean) | "case when v_is_admin then 'admin' else 'project_control_manager' end)" | a schedule records the creator's own job role
-- drops: scheduled_report_pcm_may_change(uuid,uuid) | "select sr.managed_by = 'project_control_manager'" | a manager changes the schedules their own job role created
-- drops: set_scheduled_report_enabled(uuid,boolean) | "v_is_pcm := public.actor_holds_job_role('project_control_manager')" | the project administrator may also manage schedules; the Project Control Manager test is kept inside the new line
-- drops: set_scheduled_report_enabled(uuid,boolean) | "and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false);" | kept, re-wrapped inside the new line

-- ── hr_officer reads crew attendance, project_administrator reads equipment hours ──────────────────────────────────────────
create policy attendance_hr_officer_read on public.attendance_days for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.actor_holds_job_role('hr_officer')));

create policy equipment_usage_entries_project_administrator_read on public.equipment_usage_entries for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.actor_holds_job_role('project_administrator')));

-- ── project_administrator manages the scheduled reports it created ────────────────────────────────────────────────────────
-- Managers may change only schedules owned by their own job role; existing recipient checks apply.
alter table public.scheduled_reports drop constraint scheduled_reports_managed_by_check;
alter table public.scheduled_reports add constraint scheduled_reports_managed_by_check check (managed_by in ('admin', 'project_control_manager', 'project_administrator'));
create policy scheduled_reports_project_administrator_read on public.scheduled_reports for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('project_administrator'))
    and kind in ('daily_progress', 'overdue_tasks') and managed_by = 'project_administrator');

create or replace function public.scheduled_report_pcm_may_change(p_id uuid, p_org uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select sr.managed_by = public.actor_built_in_role()
    from public.scheduled_reports sr
   where sr.id = p_id and sr.org_id = p_org and sr.archived_at is null
     and sr.kind in ('daily_progress', 'overdue_tasks')
$$;
revoke all on function public.scheduled_report_pcm_may_change(uuid, uuid) from public, anon, authenticated;
grant execute on function public.scheduled_report_pcm_may_change(uuid, uuid) to service_role;

create or replace function public.save_scheduled_report(
  p_id uuid, p_name text, p_kind text, p_frequency text, p_weekday integer, p_send_time time,
  p_user_ids uuid[], p_roles text[], p_enabled boolean
) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_is_admin boolean;
  v_is_pcm boolean;
  v_users uuid[];
  v_roles text[];
  v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := public.auth_role() = 'Admin';
  v_is_pcm := (public.actor_holds_job_role('project_administrator') or (public.actor_holds_job_role('project_control_manager')
    and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false)));
  if not (v_is_admin or v_is_pcm) then raise exception 'admin only' using errcode = '42501'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  -- Kinds the Project Control Manager may not read are refused as "admin only" (not "unknown"). The kinds that role reads are
  -- named here, apart from the full list on the next line, so a kind added to the full list is not handed to that role as well.
  if not v_is_admin and p_kind not in ('daily_progress','overdue_tasks') then raise exception 'admin only' using errcode = '42501'; end if;
  if p_kind not in ('daily_progress','overdue_tasks') then raise exception 'unknown report kind' using errcode = '22023'; end if;
  if p_frequency not in ('daily','weekly') then raise exception 'unknown frequency' using errcode = '22023'; end if;
  if (p_frequency = 'weekly') <> (p_weekday is not null) or (p_weekday is not null and p_weekday not between 1 and 7) then
    raise exception 'weekday is required for weekly and only then' using errcode = '22023';
  end if;
  if p_send_time is null or p_enabled is null then raise exception 'invalid setting' using errcode = '22023'; end if;
  -- PCM may pick only active (non-banned), non-light members of their own organisation who can read this report, and non-light base roles.
  if not v_is_admin then
    if exists (
      select 1 from unnest(coalesce(p_user_ids, '{}')) u
       where not public.scheduled_report_may_read(p_kind, v_org, u)
    ) then
      raise exception 'SCH_RECIPIENT_FORBIDDEN: every recipient must be an active member of your organisation who can read this report' using errcode = '42501';
    end if;
    if exists (
      select 1 from unnest(coalesce(p_roles, '{}')) x
       where btrim(x) <> ''
         and btrim(x) not in ('Admin', 'Project Manager', 'Finance', 'Executive', 'Engineer')
    ) then
      raise exception 'SCH_RECIPIENT_FORBIDDEN: every recipient role must be a non-field role that can read this report' using errcode = '42501';
    end if;
  end if;
  -- recipients: people of this organisation only; roles trimmed and de-duplicated
  select coalesce(array_agg(distinct pr.id), '{}') into v_users from public.profiles pr
    where pr.org_id = v_org and pr.id = any (coalesce(p_user_ids, '{}'));
  select coalesce(array_agg(distinct btrim(x)), '{}') into v_roles from unnest(coalesce(p_roles, '{}')) x where btrim(x) <> '';
  if cardinality(v_users) + cardinality(v_roles) not between 1 and 50 then
    raise exception 'between 1 and 50 recipients are required' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.scheduled_reports (org_id, name, kind, frequency, weekday, send_time, recipient_user_ids, recipient_roles, enabled, created_by, managed_by)
      values (v_org, btrim(p_name), p_kind, p_frequency, p_weekday, p_send_time, v_users, v_roles, p_enabled, auth.uid(),
              case when v_is_admin then 'admin' else public.actor_built_in_role() end)
      returning id into v_id;
  else
    -- PCM manages only schedules created by the project_control_manager role; Admin-created schedules remain read-only to PCM.
    if not v_is_admin and public.scheduled_report_pcm_may_change(p_id, v_org) is not true then
      raise exception 'admin only' using errcode = '42501';
    end if;
    update public.scheduled_reports set name = btrim(p_name), kind = p_kind, frequency = p_frequency, weekday = p_weekday,
           send_time = p_send_time, recipient_user_ids = v_users, recipient_roles = v_roles, enabled = p_enabled, updated_at = now()
     where id = p_id and org_id = v_org and archived_at is null returning id into v_id;
    if v_id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;
revoke all on function public.save_scheduled_report(uuid, text, text, text, integer, time, uuid[], text[], boolean) from public, anon;
grant execute on function public.save_scheduled_report(uuid, text, text, text, integer, time, uuid[], text[], boolean) to authenticated;

create or replace function public.set_scheduled_report_enabled(p_id uuid, p_enabled boolean) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_is_admin boolean;
  v_is_pcm boolean;
  v_kind text;
  v_users uuid[];
  v_roles text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := public.auth_role() = 'Admin';
  v_is_pcm := (public.actor_holds_job_role('project_administrator') or (public.actor_holds_job_role('project_control_manager')
    and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false)));
  if not (v_is_admin or v_is_pcm) then raise exception 'admin only' using errcode = '42501'; end if;
  if p_enabled is null then raise exception 'invalid setting' using errcode = '22023'; end if;
  -- PCM manages only schedules created by the project_control_manager role; Admin-created schedules remain read-only to PCM.
  if not v_is_admin and public.scheduled_report_pcm_may_change(p_id, v_org) is not true then
    raise exception 'admin only' using errcode = '42501';
  end if;
  -- Switching a schedule on sends it: the recipients saved earlier must each still be allowed to read the report.
  if not v_is_admin and p_enabled then
    select sr.kind, sr.recipient_user_ids, sr.recipient_roles
      into v_kind, v_users, v_roles
      from public.scheduled_reports sr
     where sr.id = p_id and sr.org_id = v_org and sr.archived_at is null;
    if v_kind is not null then
      if exists (
        select 1 from unnest(coalesce(v_users, '{}')) u
         where not public.scheduled_report_may_read(v_kind, v_org, u)
      ) or exists (
        select 1 from unnest(coalesce(v_roles, '{}')) x
         where btrim(x) <> ''
           and btrim(x) not in ('Admin', 'Project Manager', 'Finance', 'Executive', 'Engineer')
      ) then
        raise exception 'SCH_RECIPIENT_FORBIDDEN: every recipient must be an active member of your organisation who can read this report' using errcode = '42501';
      end if;
    end if;
  end if;
  update public.scheduled_reports set enabled = p_enabled, updated_at = now()
   where id = p_id and org_id = v_org and archived_at is null;
  if not found then raise exception 'report not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_scheduled_report_enabled(uuid, boolean) from public, anon;
grant execute on function public.set_scheduled_report_enabled(uuid, boolean) to authenticated;

create or replace function public.archive_scheduled_report(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_is_admin boolean;
  v_is_pcm boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := public.auth_role() = 'Admin';
  v_is_pcm := (public.actor_holds_job_role('project_administrator') or (public.actor_holds_job_role('project_control_manager')
    and coalesce((select o.pcm_scheduled_reports_enabled from public.organizations o where o.id = v_org), false)));
  if not (v_is_admin or v_is_pcm) then raise exception 'admin only' using errcode = '42501'; end if;
  -- PCM manages only schedules created by the project_control_manager role; Admin-created schedules remain read-only to PCM.
  if not v_is_admin and public.scheduled_report_pcm_may_change(p_id, v_org) is not true then
    raise exception 'admin only' using errcode = '42501';
  end if;
  update public.scheduled_reports set archived_at = now(), enabled = false, updated_at = now()
   where id = p_id and org_id = v_org and archived_at is null;
  if not found then raise exception 'report not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.archive_scheduled_report(uuid) from public, anon;
grant execute on function public.archive_scheduled_report(uuid) to authenticated;

-- ── engineer: capture and edit a Draft work order (issuing stays with transition_work_order) ──────────────────────────────────
create policy work_orders_engineer_insert on public.work_orders for insert to authenticated
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer'))                                                  -- mut:rr_eng_wo_insert
    and exists (select 1 from public.projects p where p.id = work_orders.project_id and p.org_id = (select public.auth_org_id())));
create policy work_orders_engineer_update on public.work_orders for update to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer')) and status = 'Draft')                           -- mut:rr_eng_wo_draft
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer')) and status = 'Draft'
    and exists (select 1 from public.projects p where p.id = work_orders.project_id and p.org_id = (select public.auth_org_id())));

-- ── engineer reads the rate catalogue (rates and stage weights follow their items; the price-visibility gate still applies) ───
create policy rate_catalogue_items_engineer_read on public.rate_catalogue_items for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer')));                                                -- mut:rr_eng_catalogue
create policy rate_catalogue_variants_engineer_read on public.rate_catalogue_variants for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer')));

-- ── engineer sets a work order's area, group and check-in point ────────────────────────────────────────────────────────────────
create or replace function public.set_work_order_area_group(p_work_order uuid, p_area uuid DEFAULT NULL::uuid, p_group uuid DEFAULT NULL::uuid, p_set_area boolean DEFAULT true, p_set_group boolean DEFAULT true)
 returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  if public.auth_org_id() is null or not public.is_active_member()
     or public.auth_role() not in ('Admin','Executive','Project Manager','Finance') then
    if not (public.auth_org_id() is not null and public.is_active_member()
            and public.actor_holds_job_role('engineer')) then                                            -- mut:rr_eng_area
      raise exception 'only an Admin, Executive, Project Manager or Finance member can set a work order''s area or group' using errcode = '42501';
    end if;
  end if;
  update public.work_orders w
     set area_id  = case when p_set_area  then p_area  else w.area_id  end,
         group_id = case when p_set_group then p_group else w.group_id end
   where w.id = p_work_order and w.org_id = public.auth_org_id();
  if not found then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.set_work_order_check_in_area(
  p_work_order uuid, p_lat double precision, p_lng double precision, p_radius_m double precision) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();
  if v_org is null or public.auth_role() not in ('Admin', 'Executive', 'Project Manager', 'Finance') then      -- mut:area_role
    if not (v_org is not null and public.actor_holds_job_role('engineer')) then                         -- mut:rr_eng_checkin
      raise exception 'only an Admin, Executive, Project Manager or Finance member can set a work order''s check-in area' using errcode = '42501';
    end if;
  end if;
  if not ((p_lat is null and p_lng is null and p_radius_m is null)
          or coalesce(p_lat between -90 and 90 and p_lng between -180 and 180 and p_radius_m > 0 and p_radius_m <= 50000, false)) then
    raise exception 'WO_AREA: give latitude -90 to 90, longitude -180 to 180 and a radius above 0 up to 50000 metres, or all three empty'
      using errcode = '22023';
  end if;
  update public.work_orders w
     set area_lat = p_lat, area_lng = p_lng, area_radius_m = p_radius_m
   where w.id = p_work_order and w.org_id = v_org;                                                               -- mut:area_org
  if not found then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  perform public.log_audit('work_order.check_in_area_set', v_org, auth.uid(), p_work_order,
            jsonb_build_object('lat', p_lat, 'lng', p_lng, 'radius_m', p_radius_m));
end $$;

-- The engineer reads cost and revenue only for the work orders they work on: the work order's responsible person, or a member of a crew
-- assigned to it today. Everywhere else they read nothing. A work-order-level scope (not the project-level actor_money_projects used for a
-- Project Manager), because that rule would hand an engineer every work order of a project they only touch through one; the project itself
-- is in scope only when at least one of its work orders is. It returns only the caller's own work order ids, so the plan-line rules may call it directly.
create function public.actor_engineer_work_orders() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select w.id from public.work_orders w
   where public.assert_not_light() and public.is_active_member() and w.org_id = public.auth_org_id()
     and (w.responsible_person_id = auth.uid()                                                         -- mut:rr_eng_scope_resp
          or exists (select 1 from public.work_order_crews c
                       join public.crew_members m on m.crew_id = c.crew_id and m.org_id = c.org_id
                       join public.people pe on pe.id = m.worker_id and pe.org_id = m.org_id
                      where c.work_order_id = w.id and pe.profile_id = auth.uid() and pe.archived_at is null
                        and c.valid_from <= public.native_org_today(w.org_id)
                        and (c.valid_to is null or c.valid_to >= public.native_org_today(w.org_id))
                        and m.valid_from <= public.native_org_today(w.org_id)
                        and (m.valid_to is null or m.valid_to >= public.native_org_today(w.org_id))))  -- mut:rr_eng_scope_crew
$$;
revoke all on function public.actor_engineer_work_orders() from public, anon;
grant execute on function public.actor_engineer_work_orders() to authenticated, service_role;   -- the plan-line rules ask it once per query; it returns only the caller's own ids

-- One question the client rules may ask: does the signed-in engineer work on this work order? (a select form, so it runs once per query)
create function public.actor_engineer_works_on(p_work_order uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_work_order in (select public.actor_engineer_work_orders()), false)
$$;
revoke all on function public.actor_engineer_works_on(uuid) from public, anon;
grant execute on function public.actor_engineer_works_on(uuid) to authenticated, service_role;

-- ── engineer writes the work order plan (cost against revenue): the setter, then the plan table it writes as the caller ────────
create or replace function public.set_work_order_plan(p_project_id uuid, p_work_order_id uuid, p_changes jsonb)
 returns integer language plpgsql set search_path = public, pg_temp as $$
declare
  v_change jsonb;
  v_kind text;
  v_value text;
  v_note text;
  v_section uuid;
  v_id uuid;
  v_count integer := 0;
begin
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    if not (public.is_active_member() and public.actor_holds_job_role('engineer')                         -- mut:rr_eng_plan
            and (select public.actor_engineer_works_on(p_work_order_id))) then                         -- mut:rr_eng_plan_scope
      raise exception 'not authorized' using errcode = '42501';
    end if;
  end if;
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.project_id = p_project_id
                  and w.org_id = public.auth_org_id()) then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) not between 1 and 200 then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_changes) x
              where jsonb_typeof(x) <> 'object' or not x ? 'value'
                 or x->>'kind' is null or x->>'kind' not in ('direct_budget', 'indirect_budget', 'equipment_hours', 'crew_hours')
                 or (x ? 'note' and jsonb_typeof(x->'note') not in ('string', 'null'))
                 or (x ? 'section_id' and jsonb_typeof(x->'section_id') not in ('string', 'null'))
                 or jsonb_typeof(x->'value') not in ('string', 'null'))
     or (select count(*) <> count(distinct (x->>'kind', x->>'section_id')) from jsonb_array_elements(p_changes) x) then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_kind := v_change->>'kind';
    v_value := v_change->>'value';
    v_note := v_change->>'note';
    v_section := nullif(v_change->>'section_id', '')::uuid;
    if v_value is not null and v_value !~ '^\d{1,15}(\.\d{1,2})?$' then
      raise exception 'invalid plan figure' using errcode = '23514';
    end if;
    select l.id into v_id from public.work_order_plan_lines l
     where l.org_id = public.auth_org_id() and l.project_id = p_project_id and l.work_order_id = p_work_order_id
       and l.discipline_id is null and l.kind = v_kind and l.section_id is not distinct from v_section for update;
    if v_value is null then
      if v_id is not null then
        delete from public.work_order_plan_lines where id = v_id;
        v_count := v_count + 1;
      end if;
    elsif v_id is null then
      insert into public.work_order_plan_lines (project_id, work_order_id, section_id, discipline_id, kind, value, note)
        values (p_project_id, p_work_order_id, v_section, null, v_kind, v_value::numeric, v_note);
      v_count := v_count + 1;
    else
      update public.work_order_plan_lines set value = v_value::numeric, note = v_note where id = v_id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

create policy work_order_plan_lines_engineer_select on public.work_order_plan_lines for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer'))
    and work_order_id in (select public.actor_engineer_work_orders()));                                          -- mut:rr_eng_plan_rows
create policy work_order_plan_lines_engineer_insert on public.work_order_plan_lines for insert to authenticated
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer'))
    and work_order_id in (select public.actor_engineer_work_orders()));
create policy work_order_plan_lines_engineer_update on public.work_order_plan_lines for update to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer'))
    and work_order_id in (select public.actor_engineer_work_orders()))
  with check (org_id = (select public.auth_org_id()) and work_order_id in (select public.actor_engineer_work_orders()));
create policy work_order_plan_lines_engineer_delete on public.work_order_plan_lines for delete to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('engineer'))
    and work_order_id in (select public.actor_engineer_work_orders()));

-- ── engineer reads progress claims and billing steps (read only: no write policy, and the run right stays out) ─────────────────
insert into public.built_in_role_capabilities (role_key, capability) values
('engineer','billing_steps_view');

alter policy progress_claims_engineer_read_scope on public.progress_claims
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('quantity_surveyor'))
         or (select public.actor_holds_job_role('engineer')));                                            -- mut:rr_eng_claims
alter policy progress_claim_lines_engineer_read_scope on public.progress_claim_lines
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('quantity_surveyor'))
         or (select public.actor_holds_job_role('engineer')));
alter policy progress_claim_evidence_engineer_read_scope on public.progress_claim_evidence
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('quantity_surveyor'))
         or (select public.actor_holds_job_role('engineer')));
alter policy claim_billing_stages_engineer_read_scope on public.claim_billing_stages
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('quantity_surveyor'))
         or (select public.actor_holds_job_role('engineer')));
alter policy claim_billing_stage_documents_engineer_read_scope on public.claim_billing_stage_documents
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('quantity_surveyor'))
         or (select public.actor_holds_job_role('engineer')));

-- ── planner: links tasks to a work order and writes task dependencies ──────────────────────────────────────────────────────────
-- Insert guard: a planner may name a work order on a new task; proof_required stays with managers.
create or replace function public.check_task_work_order() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_project uuid; v_status public.work_order_status;
begin
  -- Structure columns on INSERT: an Engineer/Finance creator (0204) may not set either, except the planner's work-order link. No auth.uid() = server authority.
  -- 2680: so is a task written by another trigger (trigger depth 2+), e.g. the standard checks a new Draft copies.
  if tg_op = 'INSERT' and auth.uid() is not null
     and pg_trigger_depth() < 2
     and ((new.work_order_id is not null and not public.actor_holds_job_role('planner')) or new.proof_required)   -- mut:rr_planner_insert
     and auth_role() not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may link a task to a work order or require proof' using errcode = '42501';
  end if;

  if new.work_order_id is null then
    return new;
  end if;

  -- Moving a linked task to another project: name the way out (FR-TWOP-004).
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id
     and new.work_order_id is not distinct from old.work_order_id then
    raise exception 'task is linked to a work order of its current project; clear the work order before moving it'
      using errcode = '23514';
  end if;

  if new.project_id is null then
    raise exception 'a task without a project cannot name a work order' using errcode = '23514';
  end if;

  select w.org_id, w.project_id, w.status into v_org, v_project, v_status
    from public.work_orders w where w.id = new.work_order_id;
  if v_org is distinct from new.org_id or v_project is distinct from new.project_id then
    raise exception 'work order must belong to the task''s own project' using errcode = '23514';
  end if;
  if v_status = 'Cancelled'
     and (tg_op = 'INSERT' or new.work_order_id is distinct from old.work_order_id) then
    raise exception 'a cancelled work order takes no new tasks' using errcode = '23514';
  end if;
  return new;
end $$;

-- Update: the planner may change a task's work-order link and nothing else on a task they neither created nor are assigned to.
create policy tasks_planner_update on public.tasks for update to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('planner')) and not public.task_domain_externally_owned(project_id)   -- mut:rr_planner_update
    and (project_id is null or exists (select 1 from public.projects p where p.id = tasks.project_id and p.org_id = (select public.auth_org_id()))))
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('planner')) and not public.task_domain_externally_owned(project_id)
    and (project_id is null or exists (select 1 from public.projects p where p.id = tasks.project_id and p.org_id = (select public.auth_org_id()))));

create or replace function public.enforce_assignee_status_only()
  returns trigger language plpgsql set search_path = public as $$
declare
  k_external_allowed constant text[] :=
    array['milestone_id','completed_at','tombstoned_at','source_updated_at'];
  k_assignee_allowed constant text[] := array['status','completed_at'];
  k_creator_allowed constant text[] :=
    array['name','description','priority','status','assignee_id','milestone_id','parent_task_id',
          'project_id','start_date','end_date','completed_at','last_update','meeting_id',
          'procurement_id','expense_claim_id','material_request_id'];
  k_close_allowed constant text[] :=
    array['status','completed_at','closed_by_record_type','closed_by_record_status','closed_by_record_at'];
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role'
     and public.task_domain_externally_owned(new.project_id) then
    return new;
  end if;

  if public.task_domain_externally_owned(new.project_id) then
    if to_jsonb(new) - k_external_allowed is distinct from to_jsonb(old) - k_external_allowed then
      -- Message byte-preserved from 0093/0140/0146/0199 — asserted verbatim elsewhere.
      raise exception 'task native fields are read-only while tasks are externally-owned'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- FR-RLT-014: a linked task may move to Done while its record is in an end state (status + close columns only).
  if new.status = 'Done' and old.status is distinct from 'Done'
     and num_nonnulls(new.procurement_id, new.expense_claim_id, new.material_request_id) = 1
     and (new.procurement_id, new.expense_claim_id, new.material_request_id)
         is not distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id)
     and to_jsonb(new) - k_close_allowed is not distinct from to_jsonb(old) - k_close_allowed
     and public.task_link_record_ended(new.procurement_id, new.expense_claim_id, new.material_request_id) then
    return new;
  end if;

  if auth_role() in ('Admin','Executive','Project Manager') then
    return new;
  end if;

  -- The planner's one extra write: the work-order link.
  if public.actor_holds_job_role('planner')
     and to_jsonb(new) - 'work_order_id' is not distinct from to_jsonb(old) - 'work_order_id' then      -- mut:rr_planner_link_only
    return new;
  end if;

  if old.created_by is not null and old.created_by = (select auth.uid()) then
    if to_jsonb(new) - k_creator_allowed is distinct from to_jsonb(old) - k_creator_allowed then
      raise exception 'creator may edit task fields, not lifecycle or provenance columns'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if auth.uid() is null then
    return new;
  end if;

  if to_jsonb(new) - k_assignee_allowed is distinct from to_jsonb(old) - k_assignee_allowed then
    -- Message byte-preserved from 0016 onward — first_class_tasks.test.sql matches it verbatim.
    raise exception 'only the task status may be changed by its assignee' using errcode = '42501';
  end if;
  return new;
end; $$;

-- Two policies, not one ALL policy: the ALL-policy allowlist (0825) stays as it is. A dependency is only added or removed.
create policy task_dependencies_planner_insert on public.task_dependencies for insert to authenticated
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('planner'))                                                   -- mut:rr_planner_deps
    and exists (select 1 from public.tasks t where t.id = task_dependencies.task_id and t.org_id = (select public.auth_org_id()))
    and exists (select 1 from public.tasks t where t.id = task_dependencies.depends_on_id and t.org_id = (select public.auth_org_id())));
create policy task_dependencies_planner_delete on public.task_dependencies for delete to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
    and (select public.actor_holds_job_role('planner')));

-- ── equipment_officer reads and renews equipment documents ─────────────────────────────────────────────────────────────────────
-- Policies restated as 1536 (select) and 2360 (update) left them, plus one equipment-only term. No insert and no delete term: the officer
-- renews what exists (new expiry date, number, place, attachment) and never adds, archives or touches a person's document.
alter policy expiry_documents_select on public.expiry_documents using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and ((select public.auth_role()) = 'Admin'
       or (subject_kind = 'equipment' and (select public.auth_role()) = 'Project Manager')
       or (subject_kind = 'equipment' and (select public.actor_holds_job_role('equipment_officer')))        -- mut:rr_eo_doc_read
       or (not is_medical and person_id is not null and exists
           (select 1 from public.people p where p.id = person_id and p.manager_id = (select auth.uid())))
       or (not is_medical and subject_kind = 'person' and (select public.actor_has_person_documents_access()))
       or (is_medical and (select public.actor_may_see_medical_documents()))));
alter policy expiry_documents_update on public.expiry_documents using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and ((select public.auth_role()) = 'Admin'
       or ((select public.auth_role()) = 'Project Manager' and subject_kind = 'equipment')
       or (subject_kind = 'equipment' and (select public.actor_holds_job_role('equipment_officer')))        -- mut:rr_eo_doc_renew
       or (subject_kind = 'person' and ((not is_medical and (select public.actor_has_person_documents_access()))
         or (is_medical and ((select public.actor_holds_job_role('hr_officer')) or (select public.actor_holds_job_role('hr_manager'))))) /* mut:hr_medical_write */)));

-- The officer's update may not archive: the guard keeps the document in the list. (0970 body, every line kept.)
create or replace function public.expiry_documents_guard() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
declare t record;
begin
  select * into t from public.document_types where id = new.type_id;
  if not found or t.org_id <> new.org_id or t.applies_to <> new.subject_kind then
    raise exception 'document type does not match this subject' using errcode = '22023';
  end if;
  if new.person_id is not null and not exists (select 1 from public.people p where p.id = new.person_id and p.org_id = new.org_id) then
    raise exception 'person not found' using errcode = '22023';
  end if;
  if new.asset_id is not null and not exists (select 1 from public.equipment_assets a where a.id = new.asset_id and a.org_id = new.org_id) then
    raise exception 'equipment asset not found' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.archived_at is distinct from old.archived_at and auth.uid() is not null
     and public.auth_role() not in ('Admin', 'Project Manager') and public.actor_holds_job_role('equipment_officer') then   -- mut:rr_eo_doc_archive
    raise exception 'EXPD_RENEW_ONLY: the equipment officer renews a document; an Admin or Project Manager archives it' using errcode = '42501';
  end if;
  new.is_medical := t.is_medical;
  return new;
end $$;

-- Attachments: the equipment officer reads equipment files and uploads the new file of a renewal. No overwrite and no delete: those stay
-- with Admin and Project Manager through expiry_document_object_writable, which is left exactly as it was. A person's files are unchanged.
create function public.expiry_document_object_renewable(p_name text) returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select split_part(p_name, '/', 1) = public.auth_org_id()::text
     and array_length(string_to_array(p_name, '/'), 1) = 5
     and public.is_active_member()
     and split_part(p_name, '/', 2) = 'equipment'
     and public.actor_holds_job_role('equipment_officer')                                              -- mut:rr_eo_doc_file
     and exists (select 1 from public.equipment_assets a where a.id::text = split_part(p_name, '/', 3) and a.org_id = public.auth_org_id())
$$;
revoke all on function public.expiry_document_object_renewable(text) from public, anon;
grant execute on function public.expiry_document_object_renewable(text) to authenticated;
create policy storage_objects_expiry_doc_officer_read on storage.objects for select to authenticated
  using (bucket_id = 'expiry-documents' and public.expiry_document_object_renewable(name));
create policy storage_objects_expiry_doc_officer_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'expiry-documents' and public.expiry_document_object_renewable(name));

-- ── engineer reads the work order cost amounts (money visibility change) ───────────────────────────────────────────────────────
-- The plan block pairs the plan with cost actuals; without them the engineer's plan has no screen. Read only. The engineer holds
-- the key AND is shown prices (the organisation's price-hiding rule decides, as for every other reader). The cost lines come masked as a
-- Project Manager's do (no person, no class rate). get_project_finances admits the engineer only inside this read (money_read_is_internal),
-- never when the engineer calls it directly. Restated from 2768, every other line kept.
create function public.wo_cost_engineer_read(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.actor_holds_job_role('engineer') and public.actor_shown_prices()
                  and exists (select 1 from public.work_orders w
                               where w.project_id = p_project and w.id in (select public.actor_engineer_work_orders())), false)   -- mut:rr_eng_scope
$$;
revoke all on function public.wo_cost_engineer_read(uuid) from public, anon;
grant execute on function public.wo_cost_engineer_read(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts_unrounded(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_fin jsonb;
  v_actual numeric;
  v_currency text;
  v_erp boolean;
begin
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') and not public.wo_cost_engineer_read(p_project_id)) then   -- mut:rr_eng_cost
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  v_fin := public.get_project_finances(p_project_id)->'actuals';
  v_actual := (v_fin->>'total')::numeric;
  v_currency := v_fin->>'currency';
  v_erp := public.org_reads_erp_ledger();

  return query
  with purchase as (
    select p.*, public.procurement_paid_pre_tax(p) as paid
      from public.procurements p
     where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(p.id)
       and exists (select 1 from public.payments x where x.org_id = v_org and x.procurement_id = p.id
                    and x.status = 'Paid' and coalesce(x.erp_docstatus, 1) <> 2 and x.erp_cancelled_at is null)
  ), linked as (
    select pay.procurement_id, pay.invoice_id, sum(pay.amount) as paid,
           bool_or(pay.amount is null or pay.amount::text in ('NaN', 'Infinity', '-Infinity')
                   or pay.currency is distinct from pr.currency) as unreadable
      from public.payments pay join purchase pr on pr.id = pay.procurement_id and pr.org_id = pay.org_id
     where pay.invoice_id is not null and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2
       and pay.erp_cancelled_at is null
     group by pay.procurement_id, pay.invoice_id
  ), bill_amounts as (
    select i.id, i.procurement_id,
           coalesce(i.work_order_id, po.work_order_id, gr.work_order_id, rq.work_order_id) as work_order_id,
           case when i.work_order_id is not null then i.discipline_id
                when po.work_order_id is not null then po.discipline_id
                when gr.work_order_id is not null then gr.discipline_id else rq.discipline_id end as discipline_id,
           i.invoice_date, i.vi_number, i.currency as bill_currency,
           case when l.unreadable or pr.paid is null
                  or i.currency is distinct from pr.currency or i.amount is null
                  or i.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                      - coalesce(i.withheld_amount, 0)) > 0
                then round(l.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                     / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                         - coalesce(i.withheld_amount, 0)), 2)
                else l.paid end as cost
      from linked l join purchase pr on pr.id = l.procurement_id
      join public.procurement_invoices i on i.id = l.invoice_id and i.procurement_id = pr.id and i.org_id = v_org
      left join public.purchase_orders po on po.id = i.po_id and po.procurement_id = pr.id and po.org_id = v_org
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.procurement_receipts x where x.org_id = v_org and x.procurement_id = pr.id and i.po_id is not null and x.po_id = i.po_id
      ) gr on true
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.purchase_requests x where x.org_id = v_org and x.procurement_id = pr.id
      ) rq on true
  ), bill_totals as (
    select b.procurement_id, case when count(*) filter (where b.cost is null) > 0 then null else sum(b.cost) end as cost
      from bill_amounts b group by b.procurement_id
  ), remainders as (
    select pr.id, pr.paid, pr.currency, coalesce(pr.code, pr.title) as reference,
           case when pr.paid is null then null when bt.procurement_id is not null and bt.cost is null then pr.paid
                else pr.paid - coalesce(bt.cost, 0) end as cost,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.work_order_id end as work_order_id,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.discipline_id end as discipline_id
      from purchase pr left join bill_totals bt on bt.procurement_id = pr.id
      left join lateral (
        select case when bool_and(d.work_order_id is not null) and count(distinct d.work_order_id) = 1 then min(d.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct d.discipline_id) = 1 then min(d.discipline_id::text)::uuid end as discipline_id
          from (
            select po.work_order_id, po.discipline_id from public.purchase_orders po
             where po.org_id = v_org and po.procurement_id = pr.id
            union all
            select gr.work_order_id, gr.discipline_id from public.procurement_receipts gr
             where gr.org_id = v_org and gr.procurement_id = pr.id
            union all
            select rq.work_order_id, rq.discipline_id from public.purchase_requests rq
             where rq.org_id = v_org and rq.procurement_id = pr.id
               and not exists (select 1 from public.purchase_orders po where po.org_id = v_org and po.procurement_id = pr.id)
               and not exists (select 1 from public.procurement_receipts gr where gr.org_id = v_org and gr.procurement_id = pr.id)
          ) d
      ) docs on true
  ), rate_entries as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           v.id as setting_id, date_trunc('month', e.work_date)::date as month,
           e.quantity * case when e.kind = 'standby' then coalesce(v.standby_rate, 0) else v.work_rate end as raw_cost
      from public.equipment_settings_effective(v_org, null) v
      join public.equipment_usage_entries e on e.org_id = v_org and e.asset_id = v.asset_id
        and e.project_id = p_project_id and e.status = 'Approved' and e.archived_at is null
        and e.work_date between v.window_from and v.window_to and e.unit = v.rate_unit
     where v.basis = 'hire_rate'
       and v_currency = (select default_currency from public.organizations where id = v_org)
       and exists (select 1 from jsonb_array_elements(v_fin->'categories') c
                    where c->>'category' = v.charge_category::text and (c->>'mapped')::boolean)
  ), rate_grouped as (
    select e.*, sum(e.raw_cost) over (partition by e.setting_id, e.month) as group_raw,
           round(sum(e.raw_cost) over (partition by e.setting_id, e.month), 2) as group_total
      from rate_entries e
  ), rate_shares as (
    select e.*, case when e.raw_cost is null then null when e.group_raw > 0 then e.group_total * 100 * e.raw_cost / e.group_raw else 0 end as exact_cents
      from rate_grouped e
  ), rate_ranked as (
    select e.*, floor(e.exact_cents) as whole_cents,
           row_number() over (partition by e.setting_id, e.month order by e.exact_cents - floor(e.exact_cents) desc, e.id) as remainder_rank,
           sum(floor(e.exact_cents)) over (partition by e.setting_id, e.month) as floor_total
      from rate_shares e
  ), rate_allocated as (
    select e.*, (e.whole_cents + case when e.remainder_rank <= e.group_total * 100 - e.floor_total then 1 else 0 end) / 100 as cost
      from rate_ranked e
  ), equipment as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           case when v_currency = (select default_currency from public.organizations where id = v_org)
                then sum(e.cost) end as cost
      from rate_allocated e
     group by e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit
  ), claim_rows as (
    -- 1263 (#2732, DD-SCWO-4): expense claims that NAME a work order. An unattributed claim adds no line and keeps its
    -- existing treatment. Approved or Paid counts at its amount; in PMO mode it is added to the project figure (it is not
    -- in the PMO-mode actual), in ledger mode only once its approval posting is pushed (so the ledger is never counted twice).
    select c.id, c.work_order_id, c.discipline_id, coalesce((select min(l.expense_date) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = c.org_id), public.native_org_date(c.org_id, c.created_at)) as on_date,
           c.claim_number, c.currency, c.amount,
           c.status in ('Approved', 'Paid') and (not v_erp or exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed')) as counted
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = p_project_id and c.kind = 'claim' and c.work_order_id is not null
  ), allocated as (
    select 'vendor_bill'::text as source, b.id as record_id, p_project_id as project_id, b.work_order_id, b.discipline_id,
           b.invoice_date as occurred_on, b.vi_number as reference, b.bill_currency as currency, b.cost,
           case when b.cost is null and b.work_order_id is not null then 'unresolved-direct'
                when b.cost is null then 'outside-basis' when b.work_order_id is null then 'unassigned' else 'counted' end::text as reason,
           null::numeric as quantity, null::text as quantity_unit
      from bill_amounts b where not v_erp
    union all
    select 'purchase_balance', r.id, p_project_id, r.work_order_id, r.discipline_id, null::date, r.reference, r.currency, r.cost,
           case when r.work_order_id is null then 'unassigned' else 'counted' end, null::numeric, null::text
      from remainders r where not v_erp and (r.cost is null or r.cost <> 0)
    union all
    select 'equipment_usage', e.id, p_project_id, e.work_order_id, e.discipline_id, e.work_date, null::text, v_currency, e.cost,
           'counted'::text, e.quantity, e.unit
      from equipment e
    union all
    select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.amount,
           'counted'::text, null::numeric, null::text
      from claim_rows k where k.counted
    union all
    select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from public.stock_issue_cost_lines(p_project_id) s
  ), allocated_sum as (
    select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis')
       and (a.source <> 'expense_claim' or v_erp)
  )
  select x.source, x.record_id, x.project_id, x.work_order_id, x.discipline_id, x.occurred_on,
         x.reference, x.currency, x.cost::text, x.reason, x.quantity, x.quantity_unit, null::uuid from allocated x
  union all
  select 'project_actuals', p_project_id, p_project_id, null::uuid, null::uuid, null::date, null::text, v_currency,
         case when v_actual is null or a.cost is null then null else (v_actual - a.cost)::text end,
         case when v_erp then 'split-when-custom' else 'unassigned' end, null::numeric, null::text, null::uuid
    from allocated_sum a
   where v_actual is null or a.cost is null or v_actual <> a.cost
  union all
  select u.source, u.record_id, u.project_id, u.work_order_id, u.discipline_id, u.occurred_on, u.reference,
         u.currency, null::text,
         case when u.reason = 'counted' then 'outside-basis' else u.reason end,
         u.quantity, u.quantity_unit, u.person_id
    from public.work_order_cost_amounts_unpriced(p_project_id) u
   where not exists (select 1 from allocated a where a.source = u.source and a.record_id = u.record_id)
  union all
  select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency,
         null::text, 'not-posted', null::numeric, null::text, null::uuid
    from claim_rows k where not k.counted
  union all
  select 'other_revenue', md5(p_project_id::text || ':' || coalesce(w.currency, '?'))::uuid,
         p_project_id, null::uuid, null::uuid, null::date, null::text, w.currency,
         case when count(*) filter (where w.net is null or w.recovery is null
                   or w.net::text in ('NaN', 'Infinity', '-Infinity')
                   or w.recovery::text in ('NaN', 'Infinity', '-Infinity')) > 0 then null
              else sum(w.net + w.recovery)::text end,
         'other-revenue', null::numeric, null::text, null::uuid
    from public.sales_invoice_work_billed w
    join public.sales_invoices i on i.id = w.id and i.org_id = w.org_id
   where i.org_id = v_org and i.project_id = p_project_id and i.billing_kind = 'other'
     and i.status in ('Submitted', 'Unpaid', 'Paid') and coalesce(i.erp_docstatus, 1) <> 2
     and i.erp_cancelled_at is null and i.paired_erp_invoice_id is null and not w.is_down_payment
   group by w.currency;
end $function$;

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid, labour_class_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_eng boolean;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') and not public.wo_cost_engineer_read(p_project_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  v_pm := public.auth_role() = 'Project Manager' or public.auth_role() not in ('Admin', 'Executive', 'Finance');   -- the engineer reads masked, like a Project Manager   -- mut:rr_eng_mask
  v_eng := public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager');   -- reaching here through the engineer key only

  -- the engineer reads only the work orders they work on (the project-wide and unattributed lines stay out of their read)
  return query select q.* from (
  with priced as (select * from public.labour_cost_priced_lines(p_project_id))
  , cls as (select * from public.labour_cost_class_lines(p_project_id))
  -- 1721: class-priced labour lines (costed attendance days). Per row, except a Project Manager's priced money.
  select l.source, l.record_id, p_project_id, l.work_order_id, l.discipline_id, l.occurred_on, null::text,
         case when l.amount is null then null::text else v_cur end, l.amount::text,
         case when l.amount is null then 'no-rate' else 'counted' end, l.quantity, l.quantity_unit,
         case when v_pm then null::uuid else l.worker_id end, l.class_id
    from cls l
   where not v_pm or l.amount is null
  union all
  -- 1933: a Project Manager's class-priced money is one row per source, work order and discipline, with no class and no
  -- quantity, so no class rate can be read from amount over quantity. Its sum is the per-row sum Admin, Executive and Finance read.
  select l.source, null::uuid, p_project_id, l.work_order_id, l.discipline_id, null::date, null::text, v_cur,
         sum(l.amount)::text, 'counted', null::numeric, l.quantity_unit, null::uuid, null::uuid               -- mut:pm_mask
    from cls l
   where v_pm and l.amount is not null
   group by l.source, l.work_order_id, l.discipline_id, l.quantity_unit
  union all
  select b.source, b.record_id, b.project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency,
         b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid
    from public.work_order_cost_amounts_pre_labour(p_project_id) b
   where not (b.source = 'timesheet_entry' and exists (select 1 from priced x where x.entry_id = b.record_id))
  union all
  select 'timesheet_entry', x.entry_id, p_project_id, x.work_order_id, x.discipline_id, x.entry_date, null::text, v_cur,
         x.amount::text, 'counted', x.hours, 'hours', x.person_id, x.class_id
    from priced x
   where not v_pm
  union all
  select 'timesheet_entry', null::uuid, p_project_id, x.work_order_id, x.discipline_id, null::date, null::text, v_cur,
         sum(x.amount)::text, 'counted', sum(x.hours), 'hours', null::uuid, x.class_id
    from priced x
   where v_pm
   group by x.work_order_id, x.discipline_id, x.class_id
  ) q
  where not v_eng or q.work_order_id in (select public.actor_engineer_work_orders());   -- mut:rr_eng_wo_filter
end $function$;

CREATE OR REPLACE FUNCTION public.get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path = public, pg_temp
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = public.auth_org_id()) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = public.auth_org_id() and si.project_id = p_project_id
      and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1) <> 2 and si.erp_cancelled_at is null
      and si.paired_erp_invoice_id is null   -- 0498 (#1602, PD-ECA-11): count the ERP copy once
  ), invoice_gross as (
    select i.*, case
      when i.amount is null or i.amount::text in ('NaN','Infinity','-Infinity') then null
      when i.tax_treatment = 'inclusive' then i.amount
      when i.tax_treatment = 'exclusive' and i.tax_amount is not null
        and i.tax_amount::text not in ('NaN','Infinity','-Infinity') then i.amount + i.tax_amount
      else null end as gross
    from invoice_rows i
  ), inv as (
    select currency,count(*)::int as invoice_count,
      count(*) filter(where gross is null)::int as missing_gross,
      count(*) filter(where amount is null or amount::text in ('NaN','Infinity','-Infinity'))::int as missing_amount,
      count(*) filter(where erp_outstanding_amount is null or erp_outstanding_amount::text in ('NaN','Infinity','-Infinity'))::int as missing_outstanding,
      sum(amount) as invoiced,sum(erp_outstanding_amount) as outstanding,
      sum(gross-erp_outstanding_amount) as settled,
      case when count(distinct tax_treatment) = 1 then min(tax_treatment) else 'mixed' end as tax_basis
    from invoice_gross group by currency
  ), work as (
    select w.currency,
      count(*) filter(where w.net is null or w.net::text in ('NaN','Infinity','-Infinity')
                     or w.recovery is null or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work,
      sum(w.net+w.recovery) as revenue
    from public.sales_invoice_work_billed w join invoice_rows i on i.id = w.id and i.org_id = w.org_id
    where not w.is_down_payment group by w.currency
  ), chosen_budget as (
    select v.* from public.budget_versions v
    where v.org_id = public.auth_org_id() and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), gl as (
    select * from public.project_finance_actuals(p_project_id)
  ), contract_rows as (
    select i.id, i.si_number, i.pmo_number, i.invoice_date,
           case when i.currency <> p.currency or p.tax_treatment not in ('inclusive','exclusive')
                     or i.tax_treatment not in ('inclusive','exclusive') or i.amount is null or i.tax_amount is null
                     or i.amount::text in ('NaN','Infinity','-Infinity') or i.tax_amount::text in ('NaN','Infinity','-Infinity')
                then null
                when i.tax_treatment = p.tax_treatment then i.amount
                when p.tax_treatment = 'inclusive' then i.amount+i.tax_amount
                else i.amount-i.tax_amount end as amount
    from invoice_rows i cross join public.projects p
    -- #1471 FR-006: only Contract billing draws down the contract. `inv`, `work`, settlement, outstanding, cash and
    -- margin inputs keep reading invoice_rows (both kinds), which is what makes FR-007 hold by construction.
    where p.id = p_project_id and i.billing_kind = 'contract'
  ), contract_sum as (
    select case when count(*) filter(where amount is null) > 0 then null
                else coalesce(sum(amount),0) end as amount from contract_rows
  ), target_invoices as (
    select si.*
      from public.sales_invoices si
     where si.org_id = public.auth_org_id() and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = public.auth_org_id() and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = public.auth_org_id()
  ), receipt_allocations as (
    select r.id as receipt_id, r.org_id as receipt_org_id, r.sales_invoice_id as receipt_invoice_id,
           r.currency as receipt_currency, a.ordinality::int as allocation_ordinal,
           ap.invoice_id_text, ap.invoice_number_text, ap.currency_text, ap.allocation_amount,
           coalesce(ap.shape_valid, false) as shape_valid,
           by_id.id as resolved_invoice_id, by_id.project_id as resolved_invoice_project_id,
           by_id.currency as resolved_invoice_currency, by_id.pmo_native as resolved_invoice_native,
           by_id.status as resolved_invoice_status, by_id.erp_docstatus as resolved_invoice_docstatus,
           by_id.erp_cancelled_at as resolved_invoice_cancelled_at,
           by_number.id as number_invoice_id, by_number.project_id as number_invoice_project_id,
           coalesce(by_id.id, by_number.id) as source_invoice_id,
           (by_id.id is not null and by_number.id is not null and by_id.id is distinct from by_number.id) as identity_conflict,
           (by_id.id is not null and
             case when r.pmo_native then
               by_id.pmo_native and by_id.status in ('Unpaid','Paid') and by_id.erp_docstatus is null
                 and by_id.erp_cancelled_at is null and by_id.project_id = p_project_id
             else
               not by_id.pmo_native and by_id.status in ('Submitted','Unpaid','Paid') and by_id.erp_docstatus = 1
                 and by_id.erp_cancelled_at is null
             end) as invoice_lifecycle_valid,
           (ap.currency_text is not null and ap.currency_text ~ '^[A-Z]{3}$'
             and ap.currency_text = r.currency and ap.currency_text = by_id.currency) as currency_valid
      from receipt_scope r
      left join lateral jsonb_array_elements(
        case when not r.pmo_native and jsonb_typeof(r.allocation_details) = 'array'
             then r.allocation_details else '[]'::jsonb end
      ) with ordinality as a(value, ordinality) on true
      cross join lateral (
        select a.value->>'invoice_id' as invoice_id_text,
               a.value->>'invoice_number' as invoice_number_text,
               a.value->>'currency' as currency_text,
               case when length(a.value->>'amount') <= 15
                          and a.value->>'amount' ~ '^[0-9]+[.][0-9]{2}$'
                    then (a.value->>'amount')::numeric end as allocation_amount,
               (jsonb_typeof(a.value) = 'object'
                 and a.value ? 'invoice_id' and jsonb_typeof(a.value->'invoice_id') in ('string','null')
                 and a.value ? 'invoice_number' and jsonb_typeof(a.value->'invoice_number') in ('string','null')
                 and a.value ? 'amount' and jsonb_typeof(a.value->'amount') in ('string','null')
                 and a.value ? 'currency' and jsonb_typeof(a.value->'currency') in ('string','null')) as shape_valid
      ) ap
      left join public.sales_invoices by_id
        on by_id.org_id = r.org_id
       and by_id.id = case when ap.invoice_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then ap.invoice_id_text::uuid end
      left join public.external_refs er
        on er.org_id = r.org_id and er.domain = 'revenue' and er.external_record_id = ap.invoice_number_text
      left join public.sales_invoices by_number
        on by_number.org_id = r.org_id and by_number.id::text = er.pmo_record_id
  ), receipt_allocation_totals as (
    select ra.receipt_id,
           count(ra.allocation_ordinal)::int as allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not ra.shape_valid or ra.allocation_amount is null))::int as invalid_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (ra.resolved_invoice_id is null
               or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id)))::int as unresolved_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not coalesce(ra.currency_valid, false)))::int as currency_mismatch_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
             and not coalesce(ra.invoice_lifecycle_valid, false))::int as invalid_invoice_lifecycle_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id = p_project_id)::int as target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id is distinct from p_project_id)::int as non_target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.identity_conflict)::int as identity_conflict_count,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null), 0::numeric) as allocated_total,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null and ra.resolved_invoice_project_id = p_project_id), 0::numeric) as target_allocated_total,
           coalesce(bool_or(ra.source_invoice_id = ra.receipt_invoice_id) filter (where ra.allocation_ordinal is not null), false) as fk_allocation_matches
      from receipt_allocations ra
     group by ra.receipt_id
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (ni.pmo_native and ni.status in ('Unpaid','Paid') and ni.erp_docstatus is null
                                       and ni.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from ni.currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
      join receipt_scope r on r.id = a.incoming_payment_id
     where a.org_id = public.auth_org_id() and a.reversed_at is null
     group by a.incoming_payment_id
  ), receipt_facts as (
    select r.*,
           coalesce(at.allocation_count, 0) as allocation_count,
           coalesce(at.invalid_allocation_count, 0) as invalid_allocation_count,
           coalesce(at.unresolved_allocation_count, 0) as unresolved_allocation_count,
           coalesce(at.currency_mismatch_count, 0) as currency_mismatch_count,
           coalesce(at.invalid_invoice_lifecycle_count, 0) as invalid_invoice_lifecycle_count,
           coalesce(at.target_allocation_count, 0) as target_allocation_count,
           coalesce(at.non_target_allocation_count, 0) as non_target_allocation_count,
           coalesce(at.identity_conflict_count, 0) as identity_conflict_count,
           coalesce(at.allocated_total, 0::numeric) as allocated_total,
           coalesce(at.target_allocated_total, 0::numeric) as target_allocated_total,
           coalesce(at.fk_allocation_matches, false) as fk_allocation_matches,
           coalesce(na.native_cash, 0::numeric) as native_cash,
           coalesce(na.native_lifecycle_bad, 0) as native_lifecycle_bad,
           coalesce(na.native_currency_bad, 0) as native_currency_bad,
           coalesce((r.cancelled_at is not null or
             (not r.pmo_native and (r.erp_cancelled_at is not null or r.erp_docstatus = 2
               or r.erp_docstatus = 0 or (r.status = 'Scheduled' and r.erp_docstatus is null)))), false) as is_excluded,
           (r.pmo_native and r.status = 'Paid' and r.erp_docstatus is null and r.erp_cancelled_at is null)
             or (not r.pmo_native and r.status = 'Paid' and r.erp_docstatus = 1
               and r.erp_cancelled_at is null and r.cancelled_at is null) as posting_confirmed,
           (r.amount is not null and r.amount::text ~ '^[0-9]+[.][0-9]{2}$' and r.amount < 1000000000000
             and r.received_amount is not null and r.received_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.received_amount < 1000000000000
             and r.withheld_amount is not null and r.withheld_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.withheld_amount < 1000000000000) as header_money_valid,
           (r.currency is not null and r.currency ~ '^[A-Z]{3}$') as receipt_currency_valid
      from receipt_scope r
      left join receipt_allocation_totals at on at.receipt_id = r.id
      left join native_alloc na on na.receipt_id = r.id
  ), receipt_reason_rows as (
    select rf.id as receipt_id, 'posting-unconfirmed'::text as reason
      from receipt_facts rf where not rf.is_excluded and not coalesce(rf.posting_confirmed, false)
    union all
    select rf.id, 'allocation-unreported'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.allocation_details is null
    union all
    select ra.receipt_id, 'allocation-invalid'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (not ra.shape_valid or ra.allocation_amount is null)
    union all
    select ra.receipt_id, 'allocation-unresolved'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (ra.resolved_invoice_id is null
         or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id))
    union all
    select ra.receipt_id, 'currency-mismatch'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and not coalesce(ra.currency_valid, false)
    union all
    select ra.receipt_id, 'source-inconsistent'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.identity_conflict
    union all
    select ra.receipt_id, 'invoice-lifecycle'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
       and not coalesce(ra.invoice_lifecycle_valid, false)
    union all
    select rf.id, 'invoice-lifecycle'
      from receipt_facts rf where not rf.is_excluded and rf.pmo_native and rf.native_lifecycle_bad > 0
    union all
    select rf.id, 'currency-mismatch'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.receipt_currency_valid, false)
         or (rf.pmo_native and rf.native_currency_bad > 0))
    union all
    select rf.id, 'source-inconsistent'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.header_money_valid, false)
         or rf.amount is distinct from (rf.received_amount + rf.withheld_amount)
         or (not rf.pmo_native and rf.allocation_count > 0 and rf.sales_invoice_id is not null
             and not rf.fk_allocation_matches)
         or (not rf.pmo_native and rf.allocated_total > rf.amount)
         or (not rf.pmo_native and rf.withheld_amount = 0 and rf.allocated_total > rf.received_amount)
         or (not rf.pmo_native and rf.withheld_amount > 0 and rf.allocation_count > 0
             and rf.allocated_total <> rf.amount))
    union all
    select rf.id, 'ambiguous-withholding'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.withheld_amount > 0
       and (rf.allocation_count = 0 or rf.target_allocation_count <> rf.allocation_count
         or rf.allocated_total <> rf.amount or rf.invalid_allocation_count > 0
         or rf.unresolved_allocation_count > 0 or rf.currency_mismatch_count > 0
         or rf.invalid_invoice_lifecycle_count > 0)
  ), receipt_classified as (
    select rf.*,
           coalesce((select array_agg(distinct rr.reason order by rr.reason)
                       from receipt_reason_rows rr where rr.receipt_id = rf.id), array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
     where not rf.is_excluded
  ), receipt_cash_buckets as (
    select rc.currency, sum(rc.cash_amount)::text as amount
      from receipt_classified rc
     where cardinality(rc.reasons) = 0
     group by rc.currency
  ), receipt_bucket_json as (
    select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.amount) order by b.currency), '[]'::jsonb) as buckets
      from receipt_cash_buckets b
  ), receipt_cash_payload as (
    select case when count(*) filter (where cardinality(rc.reasons) > 0) > 0 then
      jsonb_build_object('state','incomplete','buckets','[]'::jsonb,'receipt_count',count(*)::int,
        'reasons',coalesce((select jsonb_agg(reason order by reason) from
          (select distinct reason from receipt_reason_rows) distinct_reasons),'[]'::jsonb))
      else jsonb_build_object('state','known','buckets',(select buckets from receipt_bucket_json),'receipt_count',count(*)::int)
      end as payload
      from receipt_classified rc
  )
  select jsonb_build_object(
    'project_id',p.id,
    'contract_invoiced',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                           then null else cs.amount::text end,
    'remaining_to_invoice',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                    or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                               then null else (p.contract_value-cs.amount)::text end,
    -- #1471 FR-009: present only when comparable Contract billing exceeds a known contract value. Built from the same
    -- contract_rows as contract_invoiced, so the list reconciles to contract_billing by construction.
    'contract_excess',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                              or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                              or cs.amount is null or cs.amount <= p.contract_value then null
                      else jsonb_build_object(
                        'amount',(cs.amount-p.contract_value)::text,
                        'contract_billing',cs.amount::text,
                        'contributors',coalesce((select jsonb_agg(jsonb_build_object(
                            'invoice_id',r.id,'invoice_number',coalesce(r.si_number,r.pmo_number),
                            'invoice_date',r.invoice_date,'contribution',r.amount::text)
                          order by r.invoice_date desc nulls last,r.id) from contract_rows r where r.amount <> 0),'[]'::jsonb)) end,
    'cash_received',(select payload from receipt_cash_payload),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'currency',i.currency,'invoice_count',i.invoice_count,'missing_amount',i.missing_amount,
      'missing_outstanding',i.missing_outstanding,'tax_basis',i.tax_basis,
      'invoiced',case when i.missing_amount = 0 then i.invoiced::text end,
      'outstanding',case when i.missing_outstanding = 0 then i.outstanding::text end,
      'settled',case when i.missing_gross = 0 and i.missing_outstanding = 0 then i.settled::text end,
      'work_revenue',case when coalesce(w.missing_work,0) = 0 then coalesce(w.revenue,0)::text end,
      'missing_work',coalesce(w.missing_work,0)
    ) order by i.currency) from inv i left join work w on w.currency = i.currency),'[]'::jsonb),
    'budget',(select jsonb_build_object('id',b.id,'name',b.name,'version',b.version,'status',b.status,
                                      'currency',b.currency,'amount',bs.amount::text)
              from chosen_budget b cross join budget_sum bs),
    'actuals',jsonb_build_object(
      'currency',case when public.org_reads_erp_ledger() then coalesce((select m.attrs->>'currency' from public.external_master_records m where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$' order by m.active desc, m.external_id limit 1), o.default_currency) else p.currency end,'as_of',(select max(actuals_as_of) from gl),
      'excludes_restricted_rows',not coalesce(public.holds_spend_approval_authority(v_role),false),
      'total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and actuals_to_date is null) > 0 then null
                          else sum(actuals_to_date) filter(where mapped) end::text from gl),
      -- 0376 (#1271): the split of `total` into ERP-project-tagged and rule-attributed cost.
      'tagged_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and tagged_to_date is null) > 0 then null
                          else sum(tagged_to_date) filter(where mapped) end::text from gl),
      'attributed_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and attributed_to_date is null) > 0 then null
                          else sum(attributed_to_date) filter(where mapped) end::text from gl),
      -- 0497 (#1519, FR-EQU-051): the hire-rate internal charge, inside `total`, stated on its own.
      'equipment_charge_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and equipment_charge_to_date is null) > 0 then null
                          else sum(equipment_charge_to_date) filter(where mapped) end::text from gl),
      'categories',(select jsonb_agg(jsonb_build_object('category',category,'mapped',mapped,
                                                       'amount',actuals_to_date::text,
                                                       'tagged_amount',tagged_to_date::text,
                                                       'attributed_amount',attributed_to_date::text,
                                                       'equipment_charge_amount',equipment_charge_to_date::text) order by category) from gl where category is not null)  -- 0497
    ) || coalesce((select jsonb_build_object('uncategorized', jsonb_build_object('amount', source_sum::text)) from gl where category is null), '{}'::jsonb)
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.project_finance_actuals(p_project_id uuid)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_role public.user_role := public.auth_role();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_actuals
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = public.auth_org_id()
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id))) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  -- Ledger readers keep the existing mapped snapshot and attribution calculation row for row.
  if public.org_reads_erp_ledger() then
    return query select * from public.project_mapped_actuals(p_project_id, null);
    return;
  end if;

  -- Without an active binding the ledger basis is not selected (0307): no snapshot or attribution term is read,
  -- even when an old snapshot survives a disconnect, so a ledger-posted purchase that PMO also records as paid
  -- counts once. Actuals = PMO paid purchases (pre-tax) + the internal equipment charge, in the project currency.
  -- Procurement.budget_category is the category link. Paid spend with no category is one extra row of its own
  -- (category NULL, category amount unknown, mapped so every by-category total that would include it reads NULL
  -- rather than a partial sum); every category that was read keeps its figure.
  return query
  with target_project as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project_id and p.org_id = public.auth_org_id()
  ), paid_procurements as (
    select pay.procurement_id, max(coalesce(pay.date::timestamp at time zone 'UTC', pay.created_at)) as actuals_as_of
      from public.payments pay join target_project p on pay.org_id = p.org_id
     where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), paid_rows as (
    select pr.budget_category as category,
           case when pr.currency = p.currency then public.procurement_paid_pre_tax(pr) end as amount,
           pp.actuals_as_of
      from paid_procurements pp
      join public.procurements pr on pr.id = pp.procurement_id
      join target_project p on pr.project_id = p.id and pr.org_id = p.org_id
     where pr.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(pr.id)
    union all
    select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s
  ), category_totals as (
    select r.category,
           count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is not null
     group by r.category
  ), uncategorized as (
    select count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is null
  ), charges as (
    -- The hire charge is priced in the org currency; on a project in another currency it is unknown, never relabelled.
    select q.category, q.n, q.as_of,
           case when (select charge_in_project_currency from target_project) then q.amount end as amount
      from public.equipment_charge_project_actuals(p_project_id, null) q
  ), recency as (
    select greatest((select max(r.actuals_as_of) from paid_rows r),
                    (select max(q.as_of) from charges q)) as actuals_as_of
  )
  select c.category,
         true as mapped,
         coalesce(total.purchase_count, 0) > 0 or coalesce(q.n, 0) > 0 as has_rows,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as actuals_to_date,
         recent.actuals_as_of,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as source_sum,
         case when total.purchase_count is null then 0::numeric else total.amount end as tagged_to_date,
         0::numeric as attributed_to_date,
         case when q.n is null then 0::numeric else q.amount end as equipment_charge_to_date
    from unnest(enum_range(null::public.budget_category)) c(category)
    cross join recency recent
    left join category_totals total on total.category = c.category
    left join charges q on q.category = c.category
  union all
  -- The uncategorized paid spend: what was paid is stated in source_sum; where it belongs is unknown.
  select null::public.budget_category, true, true, null::numeric, recent.actuals_as_of, u.amount,
         null::numeric, 0::numeric, 0::numeric
    from uncategorized u cross join recency recent
   where u.purchase_count > 0;
end;
$function$;

create or replace function public.work_order_cost_amounts_unpriced(p_project_id uuid)
returns table(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date,
              reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_base text;
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if public.auth_role() is null or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_unpriced
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) then
    raise exception 'project not found' using errcode = 'P0002';   -- SECURITY: another org's project reads as absent
  end if;
  select o.default_currency into v_base from public.organizations o where o.id = v_org;

  return query
  with rates as (
    select v.asset_id, v.rate_unit, v.window_from, v.window_to, v.version, v.work_rate, v.standby_rate
      from public.equipment_settings_effective(v_org, null) v where v.basis = 'hire_rate'
  ), purchase as (
    select pr.id, pr.org_id from public.procurements pr where pr.project_id = p_project_id and pr.org_id = v_org
  ), stocked as (
    select distinct d.procurement_id from public.stock_documents d
     where d.org_id = v_org and d.kind = 'receive' and d.status = 'Posted' and d.procurement_id in (select id from purchase)
  )
  select 'purchase_request'::text, r.id, p_project_id, r.work_order_id, r.discipline_id, r.date,
         coalesce(r.pr_number, r.reference_number), r.currency, null::text, 'commitment'::text, null::numeric, null::text, null::uuid
    from public.purchase_requests r join purchase p on p.id = r.procurement_id where r.org_id = v_org
  union all
  select 'purchase_order', r.id, p_project_id, r.work_order_id, r.discipline_id, r.date,
         coalesce(r.po_number, r.reference_number), r.currency, null, 'commitment', null, null, null
    from public.purchase_orders r join purchase p on p.id = r.procurement_id where r.org_id = v_org
  union all
  select 'goods_receipt', r.id, p_project_id, r.work_order_id, r.discipline_id, r.receipt_date,
         r.gr_number, null, null, 'commitment', null, null, null
    from public.procurement_receipts r join purchase p on p.id = r.procurement_id where r.org_id = v_org
  union all
  select 'vendor_bill', i.id, p_project_id, i.work_order_id, i.discipline_id, i.invoice_date, i.vi_number, i.currency,
         case when i.amount is null or i.amount::text in ('NaN', 'Infinity', '-Infinity') then null
              else round(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end, 2)::text end,
         case when i.procurement_id in (select procurement_id from stocked) then 'stocked' else 'counted' end,
         null, null, null
    from public.procurement_invoices i join purchase p on p.id = i.procurement_id
   where i.org_id = v_org and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
  union all
  select 'stock_document', d.id, p_project_id, d.work_order_id, d.discipline_id, d.occurred_on, d.number,
         case when d.kind = 'transfer' then null else v_base end,
         case when d.kind in ('issue', 'return') and d.status = 'Posted'
              then round(-coalesce((select sum(l.value_delta) from public.stock_ledger l where l.document_id = d.id and l.org_id = v_org), 0), 2)::text end,
         case when d.kind = 'transfer' then 'transfer' when d.status = 'Posted' then 'counted' else 'not-posted' end,
         null, null, null
    from public.stock_documents d left join public.stock_warehouses w on w.id = d.to_warehouse_id and w.org_id = d.org_id
   where d.org_id = v_org
     and ((d.kind in ('issue', 'return') and d.project_id = p_project_id)
          or (d.kind = 'transfer' and w.kind = 'site' and w.project_id = p_project_id))
  union all
  select 'timesheet_entry', e.id, p_project_id, e.work_order_id, e.discipline_id, e.entry_date, null, null, null,
         case when t.status = 'Approved' then 'no-rate' else 'not-posted' end, e.hours, 'hours', t.user_id
    from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
   where e.org_id = v_org and e.project_id = p_project_id
  union all
  select 'equipment_usage', u.id, p_project_id, u.work_order_id, u.discipline_id, u.work_date, null,
         case when rate.work_rate is not null and u.status = 'Approved' then v_base end,
         case when rate.work_rate is not null and u.status = 'Approved'
              then round(u.quantity * case when u.kind = 'standby' then coalesce(rate.standby_rate, 0) else rate.work_rate end, 2)::text end,
         case when u.status <> 'Approved' then 'not-posted' when rate.work_rate is null then 'no-rate' else 'counted' end,
         u.quantity, u.unit, null
    from public.equipment_usage_entries u
    left join lateral (
      select v.work_rate, v.standby_rate from rates v
       where v.asset_id = u.asset_id and v.rate_unit = u.unit
         and u.work_date between v.window_from and v.window_to
       order by v.version desc limit 1
    ) rate on true
   where u.org_id = v_org and u.project_id = p_project_id and u.archived_at is null;
end $$;

create or replace function public.stock_issue_cost_lines_core(p_project uuid)
returns table(record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 perform public.assert_not_light();
 if not public.is_active_member() or public.auth_role() is null or (public.auth_role() not in ('Admin','Executive','Finance','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project))) then   -- mut:rr_eng_stock
   raise exception 'not authorized' using errcode='42501';
 end if;
 if not exists(select 1 from public.projects p where p.id=p_project and p.org_id=public.auth_org_id()) then
   raise exception 'project not found' using errcode='P0002';
 end if;
 if public.org_reads_erp_ledger() then return; end if;
 return query select d.id,d.work_order_id,d.discipline_id,d.occurred_on,d.number,p.currency,
    case when p.currency=o.default_currency then -sum(l.value_delta) end
 from public.stock_documents d
 join public.stock_issue_cost_settings s on s.org_id=d.org_id and d.occurred_on>=s.effective_on
 join public.stock_ledger l on l.document_id=d.id and l.org_id=d.org_id
 left join public.work_orders wo on wo.id=d.work_order_id and wo.org_id=d.org_id
 join public.projects p on p.id=coalesce(d.project_id,wo.project_id) and p.org_id=d.org_id
 join public.organizations o on o.id=d.org_id
 where d.org_id=public.auth_org_id() and d.status='Posted'
   and ((d.kind in ('issue','return') and d.project_id=p_project)
        or (d.kind='count' and d.work_order_id is not null and wo.project_id=p_project))
 and (public.auth_role() in ('Admin','Executive','Finance','Project Manager')
        or d.work_order_id in (select public.actor_engineer_work_orders()))   -- mut:rr_eng_stock_filter
 group by d.id,p.currency,o.default_currency;
end $$;
revoke all on function public.stock_issue_cost_lines_core(uuid) from public, anon, authenticated;   -- unchanged: internal, reached only through the definer cost reads
