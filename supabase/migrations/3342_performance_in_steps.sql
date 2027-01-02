-- The work order performance read works in steps, and not in one large statement with the cost read inside it (#3757).
-- One statement keeps the plans of every function that it calls until it ends. The cost of the project, the claim lines that a purchase
-- already counts, the dated labour and the figures of the work orders were all held at the same time. Now each is a statement of its own.
-- Only a Project Manager needs the dated labour, so only a Project Manager runs it.
-- One connection: 32.9 MB before and 26.4 MB now. The cost read work_order_cost_amounts alone takes 24 MB, and this migration does not change it.
-- The answer, the order of the rows, the rights and the refusals do not change: 3342_performance_in_steps.test.sql.
-- Rollback: rollback/3342_performance_in_steps_down.sql.
-- drops: get_work_order_performance(uuid,date) | "select * from public.work_order_cost_amounts(p_project_id)" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "), carried as materialized (" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "select o.line_id from public.claim_lines_in_work_order_cost(p_project_id, array(select b.record_id from bought b where b.source <> 'purchase_balance')," | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "array(select b.record_id from bought b where b.source = 'purchase_balance')) o" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "and (l.id is null or l.id not in (select x.line_id from carried x))" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "select l.work_order_id, l.entry_date, v_cur, l.amount::text, 'counted'" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "where v_role = 'Project Manager' and l.work_order_id is not null" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "union all" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "select l.work_order_id, l.occurred_on, v_cur, l.amount::text, 'counted'" | The same rule in a statement of its own, so the line has another beginning or end.
-- drops: get_work_order_performance(uuid,date) | "where v_role = 'Project Manager' and l.work_order_id is not null and l.amount is not null" | The same rule in a statement of its own, so the line has another beginning or end.
create or replace function public.get_work_order_performance(p_project_id uuid, p_as_of date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_role public.user_role := public.auth_role();
  v_tz text;
  v_cur text;
  v_enabled boolean; v_low numeric; v_high numeric;
  v_asof date;
  v_total integer;
  v_rows jsonb;
  v_limit constant integer := 500;
  -- The rows of the cost read, one list for each column, and after them the cost lines that count, in the same form.
  s_source text[]; s_record uuid[]; s_order uuid[]; s_day date[]; s_cur text[]; s_amount text[]; s_reason text[];
  v_carried uuid[];
  c_order uuid[]; c_day date[]; c_cur text[]; c_amount text[]; c_reason text[];
begin
  perform public.assert_not_light();
  if v_org is null or auth.uid() is null or not public.is_active_member() then
    raise exception 'active organization required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if v_role not in ('Admin', 'Executive', 'Finance', 'Project Manager')
     or not public.dsr_may_see_revenue(p_project_id) then
    raise exception 'you cannot read revenue and cost on this project' using errcode = '42501';
  end if;

  select o.performance_indices_enabled, o.performance_band_low, o.performance_band_high,
         coalesce(o.default_timezone, 'UTC')
    into v_enabled, v_low, v_high, v_tz
    from public.organizations o where o.id = v_org;
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  select default_currency into v_cur from public.organizations where id = v_org;
  v_asof := coalesce(p_as_of, public.native_org_today(v_org));
  select count(*)::integer into v_total from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org;

  -- One statement for each step. A statement gives back the memory of the functions that it calls when it ends, so the steps do not add up.
  select array_agg(c.source), array_agg(c.record_id), array_agg(c.work_order_id), array_agg(c.occurred_on), array_agg(c.currency), array_agg(c.amount), array_agg(c.reason)
    into s_source, s_record, s_order, s_day, s_cur, s_amount, s_reason
    from public.work_order_cost_amounts(p_project_id) c;

  with cost_source as materialized (
    select * from unnest(s_source, s_record, s_order, s_day, s_amount, s_reason) c(source, record_id, work_order_id, occurred_on, amount, reason)
  ), ends as materialized (                        -- the last day that the figure of each work order holds
    select w.id, case when w.status = 'Closed' and w.closed_at is not null
                      then least(v_asof, (w.closed_at at time zone v_tz)::date) else v_asof end as eff
      from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org
  ), bought as materialized (                      -- 3309: the purchase rows that count on that day. A row without a date counts, and makes the cost incomplete
    select c.source, c.record_id from cost_source c join ends e on e.id = c.work_order_id
     where c.source in ('vendor_bill', 'stock_document', 'purchase_balance') and c.reason in ('counted', 'unresolved-direct')
       and c.amount::numeric is distinct from 0 and (c.occurred_on is null or c.occurred_on <= e.eff)      -- mut:link_wo_as_of
  )                                               -- 3309: the claim lines that add nothing on that day
  select array_agg(o.line_id) into v_carried
    from public.claim_lines_in_work_order_cost(p_project_id, array(select b.record_id from bought b where b.source <> 'purchase_balance'),
                                                                array(select b.record_id from bought b where b.source = 'purchase_balance')) o;

  with cost_source as materialized (
    select * from unnest(s_source, s_record, s_order, s_day, s_cur, s_amount, s_reason) c(source, record_id, work_order_id, occurred_on, currency, amount, reason)
  ), costs as (
    select c.work_order_id, c.occurred_on, c.currency, c.amount, c.reason
      from cost_source c
     where c.work_order_id is not null and c.reason in ('counted', 'unresolved-direct')
       and c.source <> 'expense_claim'
       and not (v_role = 'Project Manager' and c.reason = 'counted'
                and c.source in ('timesheet_entry','attendance_day','headcount_day'))
    union all
    -- Preserve the public claim total while allocating it to the expense days internally.
    select c.work_order_id, coalesce(l.expense_date, public.native_org_date(ec.org_id, ec.created_at)),
           c.currency, case when l.id is null then c.amount else l.amount::text end,
           case when c.reason = 'counted-with-purchase' then 'counted' else c.reason end
      from cost_source c
      join public.expense_claims ec on ec.id = c.record_id and ec.org_id = v_org
      left join public.expense_claim_lines l on l.claim_id = ec.id and l.org_id = ec.org_id
     where c.source = 'expense_claim' and c.work_order_id is not null
       and c.reason in ('counted', 'unresolved-direct', 'counted-with-purchase')                           -- mut:link_wo_recovered. The cost read decides for all dates
       and (l.id is null or l.id not in (select x from unnest(v_carried) x))                                 -- mut:link_wo_performance
  )
  select array_agg(c.work_order_id), array_agg(c.occurred_on), array_agg(c.currency), array_agg(c.amount), array_agg(c.reason)
    into c_order, c_day, c_cur, c_amount, c_reason from costs c;

  -- Only this internal calculation uses dated labour rows. The response exposes work-order totals only.
  if v_role = 'Project Manager' then
    select c_order || array_agg(l.work_order_id), c_day || array_agg(l.on_day), c_cur || array_agg(v_cur), c_amount || array_agg(l.amount::text), c_reason || array_agg('counted'::text)
      into c_order, c_day, c_cur, c_amount, c_reason
      from (
    select l.work_order_id, l.entry_date as on_day, l.amount
      from public.labour_cost_priced_lines(p_project_id) l
     where l.work_order_id is not null
    union all
    select l.work_order_id, l.occurred_on, l.amount
      from public.labour_cost_class_lines(p_project_id) l
     where l.work_order_id is not null and l.amount is not null) l;
  end if;

  with ends as materialized (                        -- the last day that the figure of each work order holds
    select w.id, case when w.status = 'Closed' and w.closed_at is not null
                      then least(v_asof, (w.closed_at at time zone v_tz)::date) else v_asof end as eff
      from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org
  ), costs as materialized (
    select * from unnest(c_order, c_day, c_cur, c_amount, c_reason) c(work_order_id, occurred_on, currency, amount, reason)
  ), wos as (
    select w.id, w.wo_number, w.title, w.status, w.currency, w.start_date, w.end_date, w.created_at,
           b.order_net as bac, e.eff
      from public.work_orders w
      join ends e on e.id = w.id
      join public.work_order_billing b on b.work_order_id = w.id and b.org_id = v_org
     where w.project_id = p_project_id and w.org_id = v_org
     order by w.wo_number nulls last, w.created_at, w.id
     limit v_limit
  ), per as (
    select w.*,
      (select coalesce(sum(l.frozen_amount), 0) from public.dsr_progress_lines l
         join public.daily_site_reports d on d.id = l.report_id
        where d.work_order_id = w.id and d.status = 'validated' and d.superseded_at is null
          and d.archived_at is null and d.work_date <= w.eff) as ev,
      (select count(*)::integer from public.dsr_progress_lines l
         join public.daily_site_reports d on d.id = l.report_id
        where d.work_order_id = w.id and d.status = 'validated' and d.superseded_at is null
          and d.archived_at is null and d.work_date <= w.eff and l.frozen_amount is null) as unrated,
      exists (select 1 from costs c where c.work_order_id = w.id and c.reason = 'counted'
                 and (c.occurred_on is null or c.occurred_on <= w.eff) and c.currency is distinct from w.currency) as other_ccy,
      exists (select 1 from costs c where c.work_order_id = w.id
                 and ((c.reason = 'unresolved-direct')
                      or (c.reason = 'counted' and (c.occurred_on is null or c.amount is null)))) as incomplete,
      (select count(*)::integer from costs c where c.work_order_id = w.id and c.reason = 'counted' and c.occurred_on is null) as undated,
      (select coalesce(sum(c.amount::numeric), 0) from costs c where c.work_order_id = w.id and c.reason = 'counted'
          and c.occurred_on <= w.eff and c.currency = w.currency and c.amount is not null) as ac
    from wos w
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'work_order_id', p.id, 'wo_number', p.wo_number, 'title', p.title, 'status', p.status, 'currency', p.currency,
      'as_of', p.eff, 'start_date', p.start_date, 'end_date', p.end_date,
      'bac', case when p.status in ('Issued', 'Closed') then p.bac::numeric(16,2)::text end,
      'ev',  case when p.status in ('Issued', 'Closed') then p.ev::numeric(16,2)::text end,
      'unrated_lines', case when p.status in ('Issued', 'Closed') then p.unrated else 0 end,
      'pv',  case when p.status in ('Issued', 'Closed') and p.start_date is not null and p.end_date is not null
                   and p.end_date >= p.start_date
                  then (case when v_asof < p.start_date then 0::numeric
                             else round(p.bac * (least(v_asof, p.end_date) - p.start_date + 1)
                                        / (p.end_date - p.start_date + 1), 2) end)::numeric(16,2)::text end,
      'ac',  case when p.status in ('Issued', 'Closed') and not p.other_ccy and not p.incomplete then p.ac::numeric(16,2)::text end,
      'ac_status', case when p.other_ccy then 'not_comparable' when p.incomplete then 'incomplete' else 'complete' end,
      'undated_cost_lines', p.undated
    ) order by p.wo_number nulls last, p.created_at, p.id), '[]'::jsonb)
    into v_rows from per p;

  return jsonb_build_object(
    'enabled', true, 'as_of', v_asof,
    'bands', jsonb_build_object('low', v_low::numeric(3,2)::text, 'high', v_high::numeric(3,2)::text),
    'truncated', v_total > v_limit, 'omitted', greatest(v_total - v_limit, 0),
    'rows', v_rows);
end $function$;
