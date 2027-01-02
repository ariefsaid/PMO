-- 3206_work_order_cost_masked_labour.sql — a masked reader's timesheet money follows the rule of class-priced labour (1933, 2909).
--   work_order_cost_amounts: timesheet money for a masked reader is one row per source, work order and discipline, with no class and
--   no quantity. The hours stand in the hours-only rows, for the same readers as before: timesheet hours for every masked reader,
--   crew and head count hours for the project's named manager or deputy.
--   Rows of Admin, Finance and Executive do not change. The read calls labour_cost_lines once.
--   work_order_idle_cost, work_order_idle_cost_from_input: the average labour cost of an hour reads labour_cost_lines for every
--   source, because a masked cost read carries no timesheet hours now. The same figures as before, for every role.
-- Proven by supabase/tests/3206_work_order_cost_masked_labour.test.sql. Reverse: rollback/3206_work_order_cost_masked_labour_down.sql.

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid, labour_class_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_eng boolean;
  v_hours boolean;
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
  v_pm := (select public.auth_role()) = 'Project Manager' or public.auth_role() not in ('Admin', 'Executive', 'Finance');   -- the engineer reads masked, like a Project Manager   -- mut:rr_eng_mask
  v_eng := public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager');   -- reaching here through the engineer key only
  -- 2909: the hours-only rows go to the project's named manager or deputy at Project Manager level, never the engineer key.
  v_hours := (select public.auth_role()) = 'Project Manager'
             and exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org
                          and (select auth.uid()) in (p.project_manager_id, p.deputy_manager_id));                  -- mut:hours_only_named

  -- the engineer reads only the work orders they work on (the project-wide and unattributed lines stay out of their read)
  return query select q.* from (
  with lines as materialized (
    select l.*, l.source = 'timesheet_entry' as sheet from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.source <> 'timesheet_entry' or l.rate_id is not null
  )
  -- 1721: the labour lines. Per row, except a masked reader's priced money. Timesheet hours without a rate come from the base read below.
  select l.source, l.record_id, p_project_id, l.work_order_id, l.discipline_id, l.work_date, null::text,
         case when l.amount is null then null::text else v_cur end, l.amount::text,
         case when l.amount is null then 'no-rate' else 'counted' end, l.hours, 'hours'::text,
         case when v_pm then null::uuid when l.sheet then l.profile_id else l.worker_id end, l.class_id
    from lines l
   where not v_pm or l.amount is null
  union all
  -- 1933: a masked reader's labour money is one row per source, work order and discipline, with no class and no quantity.
  -- Its sum is the per-row sum Admin, Executive and Finance read. Timesheets follow the same rule as attendance and head counts.
  select l.source, null::uuid, p_project_id, l.work_order_id, l.discipline_id, null::date, null::text, v_cur,
         sum(l.amount)::text, 'counted', null::numeric, 'hours'::text, null::uuid, null::uuid               -- mut:pm_mask
    from lines l
   where v_pm and l.amount is not null
   group by l.source, l.work_order_id, l.discipline_id
  union all
  -- 2909: the project manager's (or deputy's) crew hours on those lines, one row per source and work order, with no money,
  -- class, discipline, record, date or person (reason 'hours-only', never summed as cost), so their crew hours are complete.
  -- Timesheet hours go to every masked reader, as before: they read those hours until now.
  select l.source, null::uuid, p_project_id, l.work_order_id, null::uuid, null::date, null::text, null::text,
         null::text, 'hours-only', sum(l.hours), 'hours'::text, null::uuid, null::uuid                -- mut:hours_only_no_money
    from lines l
   where v_pm and (v_hours or l.sheet) and l.amount is not null                                     -- mut:hours_of_sheets
   group by l.source, l.work_order_id
  union all
  select b.source, b.record_id, b.project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency,
         b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid
    from public.work_order_cost_amounts_pre_labour(p_project_id) b
   where not (b.source = 'timesheet_entry' and exists (select 1 from lines x where x.sheet and x.record_id = b.record_id))
  ) q
  where not v_eng or q.work_order_id in (select public.actor_engineer_work_orders());   -- mut:rr_eng_wo_filter
end $function$;
revoke all on function public.work_order_cost_amounts(uuid) from public, anon;
grant execute on function public.work_order_cost_amounts(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.work_order_idle_cost(p_project_id uuid)
 RETURNS TABLE(work_order_id uuid, reason_id uuid, reason_label text, minutes bigint, hours text, hourly_cost text, amount text, currency text, reason text, people_amount text, equipment_amount text, headcount_hours text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_full boolean;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if not public.idle_cost_enabled(v_org) then return; end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  v_pm := (select public.auth_role()) = 'Project Manager';
  v_full := coalesce((select s.scope from public.idle_cost_settings s where s.org_id = v_org), 'labour_average') = 'people_and_equipment';

  return query
  with wo_cost as (
    -- The priced labour of the work order, from every source, for every role: a masked reader's cost read carries no hours.
    select l.work_order_id as wo, sum(l.amount) as amt, sum(l.hours) as hrs
      from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.amount is not null and l.work_order_id is not null
     group by l.work_order_id
  ), idle_day as (
    select d.work_order_id as wo, d.work_date as dt, ip.reason_id, sum(ip.minutes)::bigint as mins
      from public.dsr_idle_periods ip
      join public.daily_site_reports d on d.id = ip.report_id
     where d.org_id = v_org and d.project_id = p_project_id and ip.org_id = v_org
       and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
     group by d.work_order_id, d.work_date, ip.reason_id
  ), idle as (
    select x.wo, x.reason_id, sum(x.mins)::bigint as mins from idle_day x group by x.wo, x.reason_id
  ), heads as (
    select h.work_order_id as wo, h.work_date as dt, h.heads from public.idle_headcount_days(v_org, p_project_id) h where v_full
  ), standby as (
    select e.work_order_id as wo, e.work_date as dt, sum(e.quantity * coalesce(v.standby_rate, 0)) as amt
      from public.equipment_usage_entries e
      join public.equipment_settings_effective(v_org, null) v
        on v.basis = 'hire_rate' and v.asset_id = e.asset_id and e.unit = v.rate_unit
       and e.work_date between v.window_from and v.window_to
     where v_full and e.org_id = v_org and e.project_id = p_project_id and e.kind = 'standby'
       and e.status = 'Approved' and e.archived_at is null and e.work_order_id is not null
     group by e.work_order_id, e.work_date
  ), day_total as (
    select x.wo, x.dt, sum(x.mins) as tm from idle_day x group by x.wo, x.dt
  ), per_reason as (
    select x.wo, x.reason_id, x.mins::numeric * coalesce(h.heads, 0) as person_minutes,
           coalesce(s.amt, 0) * x.mins / t.tm as equip
      from idle_day x
      join day_total t on t.wo = x.wo and t.dt = x.dt
      left join heads h on h.wo = x.wo and h.dt = x.dt
      left join standby s on s.wo = x.wo and s.dt = x.dt
  ), shared as (
    select p.wo, p.reason_id, sum(p.person_minutes) as person_minutes, sum(p.equip) as equip
      from per_reason p group by p.wo, p.reason_id
  )
  select i.wo, i.reason_id, r.label, i.mins,
         round(i.mins / 60.0, 2)::text,
         case when v_pm or w.hrs is null or w.hrs <= 0 then null::text else round(w.amt / w.hrs, 2)::text end,
         case when not v_full then case when w.hrs > 0 then round(i.mins / 60.0 * (w.amt / w.hrs), 2)::text end
              when w.hrs > 0 then (round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2) + round(sh.equip, 2))::text
              when sh.equip > 0 then round(sh.equip, 2)::text end,
         v_cur,
         case when w.hrs > 0 then 'counted' else 'no-rate' end,
         case when v_full and w.hrs > 0 then round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2)::text end,
         case when v_full then round(sh.equip, 2)::text end,
         case when v_full then round(sh.person_minutes / 60.0, 2)::text end
    from idle i
    join shared sh on sh.wo = i.wo and sh.reason_id = i.reason_id
    join public.dsr_idle_reasons r on r.id = i.reason_id and r.org_id = v_org
    left join wo_cost w on w.wo = i.wo
   order by i.wo, r.label, i.reason_id;
end $function$;
revoke all on function public.work_order_idle_cost(uuid) from public, anon;
grant execute on function public.work_order_idle_cost(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.work_order_idle_cost_from_input(p_project_id uuid, p_cost jsonb, p_cost_error jsonb)
 RETURNS TABLE(work_order_id uuid, reason_id uuid, reason_label text, minutes bigint, hours text, hourly_cost text, amount text, currency text, reason text, people_amount text, equipment_amount text, headcount_hours text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_full boolean;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if not public.idle_cost_enabled(v_org) then return; end if;
  if p_cost_error is not null then
    raise exception using errcode = (p_cost_error->>'code'), message = (p_cost_error->>'message'),
      detail = coalesce(p_cost_error->>'details', ''), hint = coalesce(p_cost_error->>'hint', '');
  end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  v_pm := (select public.auth_role()) = 'Project Manager';
  v_full := coalesce((select s.scope from public.idle_cost_settings s where s.org_id = v_org), 'labour_average') = 'people_and_equipment';

  return query
  with wo_cost as (
    -- The priced labour of the work order, from every source, for every role: a masked reader's cost read carries no hours.
    select l.work_order_id as wo, sum(l.amount) as amt, sum(l.hours) as hrs
      from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.amount is not null and l.work_order_id is not null
     group by l.work_order_id
  ), idle_day as (
    select d.work_order_id as wo, d.work_date as dt, ip.reason_id, sum(ip.minutes)::bigint as mins
      from public.dsr_idle_periods ip
      join public.daily_site_reports d on d.id = ip.report_id
     where d.org_id = v_org and d.project_id = p_project_id and ip.org_id = v_org
       and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
     group by d.work_order_id, d.work_date, ip.reason_id
  ), idle as (
    select x.wo, x.reason_id, sum(x.mins)::bigint as mins from idle_day x group by x.wo, x.reason_id
  ), heads as (
    select h.work_order_id as wo, h.work_date as dt, h.heads from public.idle_headcount_days(v_org, p_project_id) h where v_full
  ), standby as (
    select e.work_order_id as wo, e.work_date as dt, sum(e.quantity * coalesce(v.standby_rate, 0)) as amt
      from public.equipment_usage_entries e
      join public.equipment_settings_effective(v_org, null) v
        on v.basis = 'hire_rate' and v.asset_id = e.asset_id and e.unit = v.rate_unit
       and e.work_date between v.window_from and v.window_to
     where v_full and e.org_id = v_org and e.project_id = p_project_id and e.kind = 'standby'
       and e.status = 'Approved' and e.archived_at is null and e.work_order_id is not null
     group by e.work_order_id, e.work_date
  ), day_total as (
    select x.wo, x.dt, sum(x.mins) as tm from idle_day x group by x.wo, x.dt
  ), per_reason as (
    select x.wo, x.reason_id, x.mins::numeric * coalesce(h.heads, 0) as person_minutes,
           coalesce(s.amt, 0) * x.mins / t.tm as equip
      from idle_day x
      join day_total t on t.wo = x.wo and t.dt = x.dt
      left join heads h on h.wo = x.wo and h.dt = x.dt
      left join standby s on s.wo = x.wo and s.dt = x.dt
  ), shared as (
    select p.wo, p.reason_id, sum(p.person_minutes) as person_minutes, sum(p.equip) as equip
      from per_reason p group by p.wo, p.reason_id
  )
  select i.wo, i.reason_id, r.label, i.mins,
         round(i.mins / 60.0, 2)::text,
         case when v_pm or w.hrs is null or w.hrs <= 0 then null::text else round(w.amt / w.hrs, 2)::text end,
         case when not v_full then case when w.hrs > 0 then round(i.mins / 60.0 * (w.amt / w.hrs), 2)::text end
              when w.hrs > 0 then (round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2) + round(sh.equip, 2))::text
              when sh.equip > 0 then round(sh.equip, 2)::text end,
         v_cur,
         case when w.hrs > 0 then 'counted' else 'no-rate' end,
         case when v_full and w.hrs > 0 then round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2)::text end,
         case when v_full then round(sh.equip, 2)::text end,
         case when v_full then round(sh.person_minutes / 60.0, 2)::text end
    from idle i
    join shared sh on sh.wo = i.wo and sh.reason_id = i.reason_id
    join public.dsr_idle_reasons r on r.id = i.reason_id and r.org_id = v_org
    left join wo_cost w on w.wo = i.wo
   order by i.wo, r.label, i.reason_id;
end $function$;
revoke all on function public.work_order_idle_cost_from_input(uuid, jsonb, jsonb) from public, anon, authenticated;

-- drops: work_order_cost_amounts(uuid) | "where v_pm and v_hours and l.amount is not null" | timesheet hours go to every masked reader, as before; crew and head count hours stay with the named manager and deputy
-- drops: work_order_cost_amounts(uuid) | "v_pm := public.auth_role() = 'Project Manager' or public.auth_role() not in ('Admin', 'Executive', 'Finance');" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "v_hours := public.auth_role() = 'Project Manager'" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "and auth.uid() in (p.project_manager_id, p.deputy_manager_id));" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "with priced as (select * from public.labour_cost_priced_lines(p_project_id))" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | ", cls as (select * from public.labour_cost_class_lines(p_project_id))" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "select l.source, l.record_id, p_project_id, l.work_order_id, l.discipline_id, l.occurred_on, null::text," | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "case when l.amount is null then 'no-rate' else 'counted' end, l.quantity, l.quantity_unit," | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "case when v_pm then null::uuid else l.worker_id end, l.class_id" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "from cls l" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "sum(l.amount)::text, 'counted', null::numeric, l.quantity_unit, null::uuid, null::uuid" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "from cls l" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "group by l.source, l.work_order_id, l.discipline_id, l.quantity_unit" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "null::text, 'hours-only', sum(l.quantity), l.quantity_unit, null::uuid, null::uuid" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "from cls l" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "group by l.source, l.work_order_id, l.quantity_unit" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "where not (b.source = 'timesheet_entry' and exists (select 1 from priced x where x.entry_id = b.record_id))" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "union all" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "select 'timesheet_entry', x.entry_id, p_project_id, x.work_order_id, x.discipline_id, x.entry_date, null::text, v_cur," | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "x.amount::text, 'counted', x.hours, 'hours', x.person_id, x.class_id" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "from priced x" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "where not v_pm" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "union all" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "select 'timesheet_entry', null::uuid, p_project_id, x.work_order_id, x.discipline_id, null::date, null::text, v_cur," | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "sum(x.amount)::text, 'counted', sum(x.hours), 'hours', null::uuid, x.class_id" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "from priced x" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "where v_pm" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_cost_amounts(uuid) | "group by x.work_order_id, x.discipline_id, x.class_id" | One read of labour_cost_lines gives every labour row; a masked reader's timesheet money follows the rule of 1933.
-- drops: work_order_idle_cost(uuid) | "v_pm := public.auth_role() = 'Project Manager';" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "select y.wo, sum(y.amt) as amt, sum(y.hrs) as hrs from (" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "select c.work_order_id as wo, c.amount::numeric as amt, c.quantity as hrs" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "from public.work_order_cost_amounts(p_project_id) c" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "where c.reason = 'counted' and c.labour_class_id is not null and c.quantity_unit = 'hours' and c.work_order_id is not null" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "and c.source = 'timesheet_entry'" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "union all" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "select l.work_order_id, l.amount, l.quantity" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "from public.labour_cost_class_lines(p_project_id) l" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | "where l.amount is not null and l.class_id is not null and l.quantity_unit = 'hours' and l.work_order_id is not null" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost(uuid) | ") y group by y.wo" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "v_pm := public.auth_role() = 'Project Manager';" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "select y.wo, sum(y.amt) as amt, sum(y.hrs) as hrs from (" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "select c.work_order_id as wo, c.amount::numeric as amt, c.quantity as hrs" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "from jsonb_to_recordset(p_cost) as c(source text, work_order_id uuid, amount text, reason text, quantity numeric, quantity_unit text, labour_class_id uuid)" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "where c.reason = 'counted' and c.labour_class_id is not null and c.quantity_unit = 'hours' and c.work_order_id is not null" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "and c.source = 'timesheet_entry'" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "union all" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "select l.work_order_id, l.amount, l.quantity" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "from public.labour_cost_class_lines(p_project_id) l" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | "where l.amount is not null and l.class_id is not null and l.quantity_unit = 'hours' and l.work_order_id is not null" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
-- drops: work_order_idle_cost_from_input(uuid,jsonb,jsonb) | ") y group by y.wo" | The average reads labour_cost_lines for every source, because a masked cost read carries no timesheet hours.
