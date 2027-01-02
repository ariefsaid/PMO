-- Reverse of 3206_work_order_cost_masked_labour.sql: the three reads as they were before.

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
  v_pm := public.auth_role() = 'Project Manager' or public.auth_role() not in ('Admin', 'Executive', 'Finance');   -- the engineer reads masked, like a Project Manager   -- mut:rr_eng_mask
  v_eng := public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager');   -- reaching here through the engineer key only
  -- 2909: the hours-only rows go to the project's named manager or deputy at Project Manager level, never the engineer key.
  v_hours := public.auth_role() = 'Project Manager'
             and exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org
                          and auth.uid() in (p.project_manager_id, p.deputy_manager_id));                  -- mut:hours_only_named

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
  -- 2909: the project manager's (or deputy's) crew hours on those lines, one row per source and work order, with no money,
  -- class, discipline, record, date or person (reason 'hours-only', never summed as cost), so their crew hours are complete.
  select l.source, null::uuid, p_project_id, l.work_order_id, null::uuid, null::date, null::text, null::text,
         null::text, 'hours-only', sum(l.quantity), l.quantity_unit, null::uuid, null::uuid                -- mut:hours_only_no_money
    from cls l
   where v_pm and v_hours and l.amount is not null
   group by l.source, l.work_order_id, l.quantity_unit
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
  v_pm := public.auth_role() = 'Project Manager';
  v_full := coalesce((select s.scope from public.idle_cost_settings s where s.org_id = v_org), 'labour_average') = 'people_and_equipment';

  return query
  with wo_cost as (
    -- 1933: the class-priced lines are read from labour_cost_class_lines (the caller's cost read no longer carries their hours
    -- for a Project Manager), the timesheet lines from the cost read as before. The same rows as before, for every role.
    select y.wo, sum(y.amt) as amt, sum(y.hrs) as hrs from (
      select c.work_order_id as wo, c.amount::numeric as amt, c.quantity as hrs
        from public.work_order_cost_amounts(p_project_id) c
       where c.reason = 'counted' and c.labour_class_id is not null and c.quantity_unit = 'hours' and c.work_order_id is not null
         and c.source = 'timesheet_entry'
      union all
      select l.work_order_id, l.amount, l.quantity
        from public.labour_cost_class_lines(p_project_id) l
       where l.amount is not null and l.class_id is not null and l.quantity_unit = 'hours' and l.work_order_id is not null
    ) y group by y.wo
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
  v_pm := public.auth_role() = 'Project Manager';
  v_full := coalesce((select s.scope from public.idle_cost_settings s where s.org_id = v_org), 'labour_average') = 'people_and_equipment';

  return query
  with wo_cost as (
    -- 1933: the class-priced lines are read from labour_cost_class_lines (the caller's cost read no longer carries their hours
    -- for a Project Manager), the timesheet lines from the cost read as before. The same rows as before, for every role.
    select y.wo, sum(y.amt) as amt, sum(y.hrs) as hrs from (
      select c.work_order_id as wo, c.amount::numeric as amt, c.quantity as hrs
        from jsonb_to_recordset(p_cost) as c(source text, work_order_id uuid, amount text, reason text, quantity numeric, quantity_unit text, labour_class_id uuid)
       where c.reason = 'counted' and c.labour_class_id is not null and c.quantity_unit = 'hours' and c.work_order_id is not null
         and c.source = 'timesheet_entry'
      union all
      select l.work_order_id, l.amount, l.quantity
        from public.labour_cost_class_lines(p_project_id) l
       where l.amount is not null and l.class_id is not null and l.quantity_unit = 'hours' and l.work_order_id is not null
    ) y group by y.wo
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
