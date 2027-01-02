-- 3323_work_order_category_rollup_rows_first.sql — the cost categories of a work order read the cost rows first. No figure changes.
--   The cost read ran inside the statement that sorts the rows into categories, on top of its plan (2 MB).
--   Highest private memory of a connection: from 44 MB to 32 MB (with 3320 to 3326).
-- Proven by supabase/tests/3323_work_order_category_rollup_rows_first.test.sql. Reverse: rollback/3323_work_order_category_rollup_rows_first_down.sql.
-- drops: work_order_cost_category_rollup(uuid) | "and c.currency is not distinct from v_currency and not c.before_start" | the rows come from arrays

create or replace function public.work_order_cost_category_rollup(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_project uuid;
  v_currency text;
  v_result jsonb;
  -- 3323: the cost rows of this work order, one array for each column
  c_source text[]; c_record uuid[]; c_day date[]; c_amount text[]; c_class uuid[];
begin
  perform public.assert_not_light();
  select w.project_id, w.currency into v_project, v_currency
    from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if v_project is null then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  -- The readers of work-order money: Admin, Executive, Finance and Project Manager, and an Engineer with the job role
  -- only on a work order they work on (2822). The plan figures below are read for this work order alone.
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager')
         and not public.actor_engineer_works_on(p_work_order_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- The cost read is the gate: it refuses every caller who may not read this project's work-order money, and returns
  -- only the rows (and the masking) this caller may see. The same rows as the work order's direct cost: counted or
  -- unresolved, in the work order's currency.
  -- 3323: it ends before the statement below starts, so its memory does not come on top of the plan of that statement.
  select array_agg(c.source), array_agg(c.record_id), array_agg(c.occurred_on), array_agg(c.amount), array_agg(c.labour_class_id)
    into c_source, c_record, c_day, c_amount, c_class
      from public.work_order_cost_amounts(v_project) c
     where c.work_order_id = p_work_order_id and c.reason in ('counted', 'unresolved-direct')
       and c.currency is not distinct from v_currency and not c.before_start;                               -- mut:rollup_start

  with costs as materialized (
    select c.source, c.record_id, c.occurred_on, c.amount, c.labour_class_id
      from unnest(c_source, c_record, c_day, c_amount, c_class) as c(source, record_id, occurred_on, amount, labour_class_id)
  ), hire as materialized (
    select s.asset_id, s.rate_unit, s.window_from, s.window_to, s.charge_category
      from public.equipment_settings_effective(v_org, null) s
     where s.basis = 'hire_rate'
  ), typed as (
    select c.*,
      case c.source
        when 'vendor_bill' then (select p.budget_category from public.procurement_invoices i
                                   join public.procurements p on p.id = i.procurement_id and p.org_id = v_org
                                  where i.id = c.record_id and i.org_id = v_org)
        when 'purchase_balance' then (select p.budget_category from public.procurements p
                                       where p.id = c.record_id and p.org_id = v_org)
        when 'expense_claim' then (select x.budget_category from public.expense_claims x
                                    where x.id = c.record_id and x.org_id = v_org)
        when 'equipment_usage' then (select case when count(*) > 0 and count(*) = count(h.charge_category)
                                                   and count(distinct h.charge_category) = 1
                                                 then min(h.charge_category::text)::public.budget_category end
                                       from public.equipment_usage_entries e
                                       join hire h on h.asset_id = e.asset_id and e.unit = h.rate_unit
                                                  and e.work_date between h.window_from and h.window_to
                                      where e.id = c.record_id and e.org_id = v_org)
      end as budget_category,
      case when c.source in ('timesheet_entry', 'attendance_day', 'headcount_day') and c.record_id is not null
           then c.labour_class_id end as class_id,
      -- A paid balance carries no date of its own: the purchase's date in the organisation's time zone.
      coalesce(c.occurred_on, case when c.source = 'purchase_balance' then
        (select public.org_date(v_org, p.created_at) from public.procurements p where p.id = c.record_id and p.org_id = v_org) end) as on_date
      from costs c
  ), classified as (
    select t.source, t.record_id, t.amount,
      case when t.on_date is null or (t.budget_category is null and t.class_id is null) then null else (
        select m.category_id from public.work_order_cost_category_maps m
         where m.org_id = v_org and m.effective_from <= t.on_date
           and m.budget_category is not distinct from t.budget_category
           and m.labour_class_id is not distinct from t.class_id
         order by m.effective_from desc limit 1) end as category_id
      from typed t
  ), plan_rows as (
    select l.category_id, l.value from public.work_order_plan_lines l
     where l.org_id = v_org and l.work_order_id = p_work_order_id and l.kind = 'direct_budget'
       and l.section_id is null and l.discipline_id is null
  ), figures as (
    select (select p.value from plan_rows p where p.category_id is null) as total,
           (select sum(p.value) from plan_rows p where p.category_id is not null) as portions
  ), cats as (
    select category_id from classified where category_id is not null
    union
    select category_id from plan_rows where category_id is not null
  )
  select jsonb_build_object(
    'work_order_id', p_work_order_id,
    'currency', v_currency,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'code', k.code, 'name', k.name, 'archived', k.archived_at is not null,
        'plan', (select round(p.value, 2)::text from plan_rows p where p.category_id = k.id),
        'actual', case when exists (select 1 from classified x where x.category_id = k.id and x.amount is null) then null
                       else round(coalesce((select sum(x.amount::numeric) from classified x where x.category_id = k.id), 0), 2)::text end
      ) order by lower(k.name), k.code, k.id)
        from cats join public.work_order_cost_categories k on k.id = cats.category_id and k.org_id = v_org), '[]'::jsonb),
    'uncategorised', case when exists (select 1 from classified x where x.category_id is null) then jsonb_build_object(
        'actual', case when exists (select 1 from classified x where x.category_id is null and x.amount is null) then null
                       else round((select sum(x.amount::numeric) from classified x where x.category_id is null), 2)::text end) end,
    'unallocated', (select case when f.total is not null and f.total - coalesce(f.portions, 0) <> 0
                                then jsonb_build_object('plan', round(f.total - coalesce(f.portions, 0), 2)::text) end from figures f),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'record_id', x.record_id, 'category_id', x.category_id)
                                        order by x.source, x.record_id)
                         from classified x where x.record_id is not null and x.category_id is not null), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $function$;
