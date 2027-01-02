-- 3321_work_order_cost_base_read_first.sql — the work order cost read ends its base read before it reads the labour lines. No row, no mask and no refusal changes.
--   The base read holds the purchase, claim, stock and project cost reads. It ran while the labour lines were kept in the same statement.
--   Its rows now wait in one array for each column, which keeps the type and every null.
-- Proven by supabase/tests/3321_work_order_cost_base_read_first.test.sql. Reverse: rollback/3321_work_order_cost_base_read_first_down.sql.
-- drops: work_order_cost_amounts(uuid) | "select b.source, b.record_id, b.project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency," | the base rows come from arrays
-- drops: work_order_cost_amounts(uuid) | "from public.work_order_cost_amounts_pre_labour(p_project_id) b" | the base rows come from arrays

create or replace function public.work_order_cost_amounts(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid, labour_class_id uuid, before_start boolean)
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
  v_start date := public.labour_project_cost_from(v_org);   -- null while labour is not part of project cost
  -- 3321: the rows of the base read, one array for each column
  b_source text[]; b_record_id uuid[]; b_work_order_id uuid[]; b_discipline_id uuid[]; b_occurred_on date[]; b_reference text[]; b_currency text[]; b_amount text[]; b_reason text[]; b_quantity numeric[]; b_quantity_unit text[]; b_person_id uuid[];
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

  -- 3321: the base read holds the purchase, claim, stock and project cost reads. It ends here, before the labour lines are read, so the memory of
  -- the one does not come on top of the other.
  select array_agg(b.source), array_agg(b.record_id), array_agg(b.work_order_id), array_agg(b.discipline_id), array_agg(b.occurred_on), array_agg(b.reference), array_agg(b.currency), array_agg(b.amount), array_agg(b.reason), array_agg(b.quantity), array_agg(b.quantity_unit), array_agg(b.person_id)
    into b_source, b_record_id, b_work_order_id, b_discipline_id, b_occurred_on, b_reference, b_currency, b_amount, b_reason, b_quantity, b_quantity_unit, b_person_id
    from public.work_order_cost_amounts_pre_labour(p_project_id) b;

  -- the engineer reads only the work orders they work on (the project-wide and unattributed lines stay out of their read)
  return query select q.* from (
  with lines as materialized (
    select l.*, l.source = 'timesheet_entry' as sheet, coalesce(l.work_date < v_start, false) as early from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.source <> 'timesheet_entry' or l.rate_id is not null
  )
  -- 1721: the labour lines. Per row, except a masked reader's priced money. Timesheet hours without a rate come from the base read below.
  select l.source, l.record_id, p_project_id, l.work_order_id, l.discipline_id, l.work_date, null::text,
         case when l.amount is null then null::text else v_cur end, l.amount::text,
         case when l.amount is null then 'no-rate' else 'counted' end,
         -- a head count without a rate has no hours: before the start date it shows people times 8, as project cost counts them
         case when l.early and l.source = 'headcount_day' and l.amount is null then (select h.head_count * 8 from public.headcount_days h where h.id = l.record_id) else l.hours end, 'hours'::text,   -- mut:crowd_hours
         case when v_pm then null::uuid when l.sheet then l.profile_id else l.worker_id end, l.class_id, l.early
    from lines l
   where not v_pm or l.amount is null
  union all
  -- 1933: a masked reader's labour money is one row per source, work order, discipline and before_start, with no class and no quantity.
  -- Its sum is the per-row sum Admin, Executive and Finance read. Timesheets follow the same rule as attendance and head counts.
  select l.source, null::uuid, p_project_id, l.work_order_id, l.discipline_id, null::date, null::text, v_cur,
         sum(l.amount)::text, 'counted', null::numeric, 'hours'::text, null::uuid, null::uuid, l.early      -- mut:pm_mask
    from lines l
   where v_pm and l.amount is not null
   group by l.source, l.work_order_id, l.discipline_id, l.early                                       -- mut:mask_start
  union all
  -- 2909: the project manager's (or deputy's) crew hours on those lines, one row per source and work order, with no money,
  -- class, discipline, record, date or person (reason 'hours-only', never summed as cost), so their crew hours are complete.
  -- Timesheet hours go to every masked reader, as before: they read those hours until now.
  select l.source, null::uuid, p_project_id, l.work_order_id, null::uuid, null::date, null::text, null::text,
         null::text, 'hours-only', sum(l.hours), 'hours'::text, null::uuid, null::uuid, l.early       -- mut:hours_only_no_money
    from lines l
   where v_pm and (v_hours or l.sheet) and l.amount is not null                                     -- mut:hours_of_sheets
   group by l.source, l.work_order_id, l.early
  union all
  select b.source, b.record_id, p_project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency,
         b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid,
         coalesce(b.source = 'timesheet_entry' and b.occurred_on < v_start, false)                           -- a timesheet line without a rate
    from unnest(b_source, b_record_id, b_work_order_id, b_discipline_id, b_occurred_on, b_reference, b_currency, b_amount, b_reason, b_quantity, b_quantity_unit, b_person_id)
         as b(source, record_id, work_order_id, discipline_id, occurred_on, reference, currency, amount, reason, quantity, quantity_unit, person_id)
   where not (b.source = 'timesheet_entry' and exists (select 1 from lines x where x.sheet and x.record_id = b.record_id))
  ) q
  where not v_eng or q.work_order_id in (select public.actor_engineer_work_orders());   -- mut:rr_eng_wo_filter
end $function$;
