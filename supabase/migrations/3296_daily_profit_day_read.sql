-- 3296_daily_profit_day_read.sql — daily profit: one day of one project, with the records behind each cost group (REQ-37).
--
-- The amount of a group always comes from dp_day_figures. The records explain it, so they add up to it:
--   1. each record gets its own amount where the record alone decides it: hours times rate, quantity times rate, a stock issue, a claim line;
--   2. one record without an amount of its own takes the rest of the group;
--   3. a rest of at most one cent for each record goes to the largest record (rounding of a split);
--   4. any other rest is one row with recordId null: a bill that changed an estimate, or cost that no single record carries;
--   5. hours of people paid by the day or hour are priced without overtime. When those amounts do not add up to the group, none is shown.
-- A group with nothing to say has no record, and a group that could not be read has none. Litres on a machine, while fuel costs come from stock,
-- come back as a record without an amount, for information. So does an expense line whose purchase carries the spending (countedWithPurchase).
-- A label is text from the records: a name, an item, a machine, a document number. It is never a translated word.
--
-- Without the pay right (REQ-29, INV-4): dp_day_records does not read people at all. Each people group is one people_total row without hours. A machine
-- without a field record keeps its name and loses its amount. The text of an expense line, which may name a person, stays out. The correction
-- notes lose both profits and their groups: the log holds totals that include pay.
--
-- The place, the rate and the day part come from dp_person_days (3282) and dp_machine_days (3285), the live bills and payments from 3285, the
-- vendor work from dp_vendor_work (3288) and the purchases of goods from dp_goods_purchases (3289). So a record follows the rules of the cost.
-- A day after today has no figures, as on the page: the read refuses it with DP_BAD_DATE.
--
-- changes holds the corrections of the day after it was settled, newest first, each with its id. It is the one read of that log, so the function
-- daily_profit_changes of 3271 goes. reports holds the reports of the day with their state: the ones that dp_day_state counts, without a replaced one.
--
-- New internal function: dp_day_records.
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3296_daily_profit_day_read_down.sql.
--
-- The empty body of 3271 goes:
-- drops: daily_profit_day(jsonb) | "declare v_org uuid; v_date date;" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "if not public.dp_may_read((p ->> 'project_id')::uuid) then" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "end if;" | the right is checked by dp_read_project, which raises the same refusal
-- drops: daily_profit_day(jsonb) | "v_date := (p ->> 'date')::date;" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'payAccess', case when public.daily_profit_sees_pay() then 'full' else 'total' end," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'cells', (select jsonb_build_object(" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'date', w.day, 'working', w.is_working, 'state', case when w.is_working then 'no_report' else 'non_working' end, 'costIncomplete', false," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'revenueMissingCount', 0, 'failed', false, 'revenueValidated', null, 'revenueWaiting', null, 'fixed', 0, 'variable', 0, 'unused', null," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'estimate', 0, 'foreign', '[]'::jsonb, 'profit', null, 'margin', null, 'expectedProfit', null, 'counted', false," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'byGroup', (select jsonb_object_agg(g.group_key, '{\"amount\": 0, \"unused\": null, \"unusedPeople\": null, \"unusedMachines\": null, \"estimate\": 0," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "\"missingCount\": 0, \"foreignCount\": 0, \"foreign\": [], \"failed\": false, \"peopleCount\": null}'::jsonb) from public.dp_cost_groups(v_org) g))" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "from public.org_working_days(v_org, v_date, v_date) w)," | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "'records', '[]'::jsonb, 'changes', '[]'::jsonb);" | the empty answer is replaced by the figures

create function public.dp_day_records(p_org uuid, p_project uuid, p_date date, p_pay boolean, p_groups jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_currency text; v_day_hours numeric; v_fuel text; v_fuel_items uuid[]; v_foreign boolean; v_workers uuid[] := '{}'; v_assets uuid[]; v_buys uuid[];
begin
  select o.default_currency, coalesce(o.equipment_working_hours, 8) into v_currency, v_day_hours from public.organizations o where o.id = p_org;
  select s.fuel_method, s.fuel_item_ids into v_fuel, v_fuel_items from public.daily_profit_settings s where s.org_id = p_org;
  v_fuel := coalesce(v_fuel, 'stock'); v_fuel_items := coalesce(v_fuel_items, '{}');
  select pr.currency is distinct from v_currency into v_foreign from public.projects pr where pr.id = p_project and pr.org_id = p_org;
  if p_pay then v_workers := public.dp_people_scope(p_org, array[p_project], p_date, p_date); end if;              -- mut:dpr_records_pay
  v_assets := array(select u.asset_id from public.equipment_usage_entries u where u.org_id = p_org and u.project_id = p_project and u.work_date = p_date
                    union select h.asset_id from public.equipment_home_projects h where h.org_id = p_org and h.project_id = p_project and h.starts_on <= p_date);
  v_buys := public.dp_goods_purchases(p_org, array[p_project], array(
    select r.procurement_id from public.procurement_receipts r where r.org_id = p_org and coalesce(r.receipt_date, public.org_date(p_org, r.created_at)) = p_date
    union select y.procurement_id from public.dp_live_payments(p_org, array[p_project]) y where y.day = p_date));
  return (
  with
  -- people, read only with the pay right
  who as materialized (select w.id, coalesce(w.profile_id, w.id) as person from public.people w where w.org_id = p_org and w.id = any (v_workers)),
  person_days as materialized (
    select d.*, d.hours[array_position(d.projects, p_project)] as here
      from public.dp_person_days(p_org, v_workers, p_date, p_date) d where cardinality(v_workers) > 0
  ),
  person_records as (
    select case when d.basis in ('daily', 'hourly') then 'people_day_hour' else 'people_monthly' end as group_key,
           case when a.id is null and d.here > 0 then 'timesheet' else 'attendance' end as kind, case when d.here > 0 then coalesce(a.id, e.id) end as record_id,
           n.name as label, d.here as hours,
           case when d.basis = 'monthly' then case when not d.is_working then 0 when cardinality(d.projects) > 1 and d.here > 0 then (public.dp_split_amount(d.day_cost, d.hours))[array_position(d.projects, p_project)] else d.day_cost end
                else round(d.here * d.hourly, 2) end as amount,
           false as is_estimate, d.projects is null as unused, d.basis is null as missing, false as is_foreign, false as info
      from person_days d join public.dp_person_rows(p_org) n on n.person = d.person
      left join lateral (select x.id from public.attendance_days x join who on who.id = x.worker_id and who.person = d.person
                          where x.org_id = p_org and x.project_id = p_project and x.work_date = p_date
                            and x.status = 'present' and x.approved_at is not null and x.timesheet_entry_id is null order by x.id limit 1) a on true
      left join lateral (select x.id from public.timesheet_entries x join public.timesheets t on t.id = x.timesheet_id
                          where x.org_id = p_org and t.user_id = d.person and t.status = 'Approved' and x.project_id = p_project and x.entry_date = p_date and x.hours > 0 order by x.id limit 1) e on true
     where d.here > 0 or (d.projects is null and d.home_project_id = p_project and d.is_working and coalesce(d.basis, 'monthly') = 'monthly')
  ),
  people_totals as (
    select g.key as group_key, 'people_total' as kind, null::uuid as record_id, '' as label, null::numeric as hours, (g.value ->> 'amount')::numeric as amount,
           false as is_estimate, false as unused, (g.value ->> 'missingCount')::integer > 0 as missing, (g.value ->> 'foreignCount')::integer > 0 as is_foreign, false as info
      from jsonb_each(p_groups) g where not p_pay and g.key in ('people_monthly', 'people_day_hour')
  ),
  -- machines
  usage as materialized (
    select u.asset_id, u.project_id, sum(case when u.unit = 'hours' then u.quantity else u.quantity * v_day_hours end) as hours, sum(u.fuel_litres) as litres,
           (array_agg(u.id order by u.id))[1] as id
      from public.equipment_usage_entries u
     where u.org_id = p_org and u.work_date = p_date and u.status = 'Approved' and u.archived_at is null group by u.asset_id, u.project_id
  ),
  covered as (                                                                       -- a live bill that covers the machine and the day ends the estimate
    select k.asset_id from (
      select b.invoice_id, b.asset_id from public.dp_bill_covers b where b.org_id = p_org and b.asset_id = any (v_assets) and p_date between b.cover_from and b.cover_to
      union all
      select h.invoice_id, h.asset_id from public.hourly_rental_checks h where h.org_id = p_org and h.asset_id = any (v_assets) and p_date between h.period_from and h.period_to) k
     where k.invoice_id in (select l.invoice_id from public.dp_live_bills(p_org, null, null, array(
             select b.invoice_id from public.dp_bill_covers b where b.org_id = p_org and b.asset_id = any (v_assets) and p_date between b.cover_from and b.cover_to
             union select h.invoice_id from public.hourly_rental_checks h where h.org_id = p_org and h.asset_id = any (v_assets) and p_date between h.period_from and h.period_to)) l where l.has_machine_days)
  ),
  machine_days as (
    select d.*, a.code || ' · ' || a.name as label, x.here, x.total, x.record_id, x.projects, x.weights, d.currency is distinct from v_currency or v_foreign as is_foreign,
           case d.basis when 'month' then public.dp_month_part(d.rate, d.working_days, d.is_last, d.whole_month) else d.rate end as part
      from public.dp_machine_days(p_org, v_assets, p_date, p_date) d join public.equipment_assets a on a.id = d.asset_id and a.org_id = p_org
      left join lateral (select sum(u.hours) filter (where u.project_id = p_project) as here, sum(u.hours) as total, (array_agg(u.id) filter (where u.project_id = p_project))[1] as record_id,
                                array_agg(u.project_id order by u.project_id) as projects, array_agg(u.hours order by u.project_id) as weights
                           from usage u where u.asset_id = d.asset_id and u.hours > 0) x on true
  ),
  machine_records as (
    select case when d.basis in ('day', 'hour') then 'machines_day_hour' else 'machines_monthly' end as group_key, case when d.rented and d.basis is not null then 'rent' else 'machine_use' end as kind,
           d.record_id, d.label, d.here as hours,
           case when d.is_foreign then null
                when d.basis = 'hour' then round(d.here * d.rate, 2)
                when d.basis = 'month' and not d.is_working then 0
                when d.total is null or cardinality(d.projects) = 1 then d.part
                else (public.dp_split_amount(d.part, d.weights))[array_position(d.projects, p_project)] end as amount,
           d.rented and d.basis is not null and d.asset_id not in (select c.asset_id from covered c) as is_estimate,
           d.total is null as unused, d.basis is null as missing, d.basis is not null and d.is_foreign as is_foreign, false as info
      from machine_days d
     where d.here > 0 or (d.total is null and d.home_project_id = p_project and d.is_working and coalesce(d.basis, 'month') = 'month')
  ),
  fuel_records as (
    select 'fuel' as group_key, 'fuel' as kind, u.id as record_id, a.code || ' · ' || a.name || ' · ' || trim_scale(u.litres) || ' L' as label, null::numeric as hours,
           case when v_fuel = 'price' and not v_foreign and f.currency = v_currency then round(u.litres * f.price_per_litre, 2) end as amount,
           v_fuel = 'price' and f.id is not null as is_estimate, false as unused, v_fuel = 'price' and f.id is null as missing,
           v_fuel = 'price' and f.id is not null and (v_foreign or f.currency <> v_currency) as is_foreign, v_fuel = 'stock' as info
      from usage u join public.equipment_assets a on a.id = u.asset_id and a.org_id = p_org
      left join lateral (select x.* from public.fuel_prices x where x.org_id = p_org and x.archived_at is null and x.starts_on <= p_date order by x.starts_on desc limit 1) f on true
     where u.project_id = p_project and u.litres > 0
  ),
  -- goods
  stock_records as (
    select case when l.item_id = any (v_fuel_items) then 'fuel' else 'materials' end as group_key, 'stock_issue' as kind, d.id as record_id, d.number || ' · ' || i.name as label,
           null::numeric as hours, case when not v_foreign then -sum(l.value_delta) end as amount, false as is_estimate, false as unused, false as missing, v_foreign as is_foreign, false as info
      from public.stock_documents d join public.stock_ledger l on l.document_id = d.id and l.org_id = p_org join public.stock_items i on i.id = l.item_id and i.org_id = p_org
      left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = p_org
     where d.org_id = p_org and d.status = 'Posted' and d.occurred_on = p_date
       and ((d.kind in ('issue', 'return') and d.project_id = p_project) or (d.kind = 'count' and wo.project_id = p_project))
       and not (v_fuel = 'price' and l.item_id = any (v_fuel_items))
     group by d.id, d.number, i.name, l.item_id
  ),
  purchases as (                                                                     -- which groups carry its items: fuel items lie in the fuel group, or under 'price' in none
    select q.id, q.title, exists (select 1 from public.procurement_items i where i.procurement_id = q.id and i.org_id = p_org and i.stock_item_id = any (v_fuel_items)) as has_fuel,
           not exists (select 1 from public.procurement_items i where i.procurement_id = q.id and i.org_id = p_org)
             or exists (select 1 from public.procurement_items i where i.procurement_id = q.id and i.org_id = p_org and (i.stock_item_id = any (v_fuel_items)) is not true) as has_goods
      from public.procurements q where q.org_id = p_org and q.id = any (v_buys)
  ),
  receipts as (
    select r.id, r.procurement_id, coalesce(r.receipt_date, public.org_date(p_org, r.created_at)) as day, r.gr_number
      from public.procurement_receipts r where r.org_id = p_org and r.procurement_id = any (v_buys) and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
  ),
  goods_records as (                                                                 -- a receipt and a payment take their amount from the group: bills decide it
    select k.group_key, x.kind, x.record_id, concat_ws(' · ', x.number, q.title) as label, null::numeric as hours, null::numeric as amount,
           (p_groups -> k.group_key ->> 'estimate')::numeric > 0 and x.kind = 'receipt' as is_estimate, false as unused, false as missing, false as is_foreign, false as info
      from (select 'receipt' as kind, r.id as record_id, r.procurement_id, r.gr_number as number from receipts r where r.day = p_date
            union all
            select 'payment', y.payment_id, y.procurement_id, y.number from public.dp_live_payments(p_org, null, v_buys) y
             where y.day = p_date and y.procurement_id not in (select r.procurement_id from receipts r)) x
      join purchases q on q.id = x.procurement_id
      cross join lateral (select 'materials' as group_key where q.has_goods union all select 'fuel' where q.has_fuel and v_fuel = 'stock') k
  ),
  subcontract_records as (
    select 'subcontractors' as group_key, 'progress' as kind, w.line_id as record_id,
           concat_ws(' · ', v.name, b.description, trim_scale(l.quantity) || ' ' || l.unit) as label, null::numeric as hours,
           case when not v_foreign then w.amount end as amount,
           (p_groups -> 'subcontractors' ->> 'estimate')::numeric > 0 as is_estimate, false as unused, w.amount is null as missing, v_foreign as is_foreign, false as info
      from public.dp_vendor_work(p_org, array[p_project], p_date, p_date) w join public.dsr_progress_lines l on l.id = w.line_id
      join public.companies v on v.id = w.vendor_id and v.org_id = p_org
      left join public.work_order_lines wl on wl.id = w.work_order_line_id left join public.boq_items b on b.id = wl.boq_item_id
     where w.validated
  ),
  expense_records as (
    select 'expenses' as group_key, 'expense' as kind, l.id as record_id,
           concat_ws(' · ', c.claim_number, l.expense_type::text, case when p_pay then l.description end) as label, null::numeric as hours,   -- mut:dpr_expense_text
           case when c.currency = v_currency and not v_foreign then l.amount end as amount, false as is_estimate, false as unused, false as missing,
           c.currency <> v_currency or v_foreign as is_foreign, l.id in (select public.dp_lines_paid_by_purchase(p_org, array[p_project], p_date, p_date)) as info  -- mut:dp_line_shown. Its purchase carries the spending (3290)
      from public.expense_claims c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org
     where c.org_id = p_org and c.project_id = p_project and c.kind = 'claim' and c.status in ('Approved', 'Paid') and l.expense_date = p_date
  ),
  raw as materialized (
    select row_number() over () as n, r.* from (
      select * from person_records union all select * from people_totals union all select * from machine_records union all select * from fuel_records
      union all select * from stock_records union all select * from goods_records union all select * from subcontract_records union all select * from expense_records) r
  ),
  groups as materialized (
    select g.key as group_key, (g.value ->> 'amount')::numeric as amount from jsonb_each(p_groups) g
     where not (g.value ->> 'failed')::boolean and ((g.value ->> 'amount')::numeric <> 0 or (g.value ->> 'missingCount')::integer > 0
        or (g.value ->> 'foreignCount')::integer > 0 or (g.value ->> 'peopleCount')::integer > 0)
  ),
  kept as (                                                                          -- rule 5: amounts without overtime stand only when they add up
    select r.*, case when r.group_key = 'people_day_hour' and r.kind <> 'people_total'
                      and abs(g.amount - sum(coalesce(r.amount, 0)) over (partition by r.group_key)) > 0.01 * count(*) over (partition by r.group_key) then null else r.amount end as own
      from raw r join groups g on g.group_key = r.group_key where not r.info
  ),
  rests as (
    select g.group_key, g.amount - coalesce(sum(k.own), 0) as rest, count(*) filter (where k.n is not null and k.own is null and not k.missing and not k.is_foreign) as open,
           count(k.n) as n, (array_agg(k.n order by k.own desc nulls last, k.n))[1] as largest
      from groups g left join kept k on k.group_key = g.group_key group by g.group_key, g.amount
  ),
  settled as (
    select k.group_key, k.kind, k.record_id, k.label, k.hours,
           case when t.open = 1 and k.own is null and not k.missing and not k.is_foreign then t.rest
                when t.open <> 1 and abs(t.rest) <= 0.01 * t.n and k.n = t.largest then k.own + t.rest else k.own end as amount,
           k.is_estimate, k.unused, k.missing, k.is_foreign, k.n
      from kept k join rests t on t.group_key = k.group_key
    union all
    select t.group_key, case t.group_key when 'people_monthly' then 'people_total' when 'people_day_hour' then 'people_total' when 'machines_monthly' then 'machine_total'
                          when 'machines_day_hour' then 'machine_total' when 'subcontractors' then 'progress' when 'fuel' then 'fuel' when 'materials' then 'receipt' else 'expense' end,
           null, '', null, t.rest, false, false, false, false, 1000000
      from rests t where t.open <> 1 and t.rest <> 0 and (t.n = 0 or abs(t.rest) > 0.01 * t.n)
    union all
    select r.group_key, r.kind, r.record_id, r.label, null, null, false, false, false, false, 1000001 from raw r where r.info
  )
  select coalesce(jsonb_agg(jsonb_build_object('groupKey', s.group_key, 'kind', s.kind, 'recordId', s.record_id, 'label', s.label, 'hours', s.hours,
           'amount', case when p_pay or not s.unused then s.amount end,                                            -- mut:dpr_unused_machine
           'isEstimate', s.is_estimate, 'unused', s.unused, 'missing', s.missing, 'foreign', s.is_foreign, 'countedWithPurchase', s.kind = 'expense' and s.n = 1000001)
           order by g.sort, s.n >= 1000000, case when p_pay or not s.unused then s.amount end desc nulls last, s.label, s.record_id), '[]'::jsonb)   -- mut:dpr_machine_order
    from settled s join public.dp_cost_groups(p_org) g on g.group_key = s.group_key);
end $$;
revoke all on function public.dp_day_records(uuid, uuid, date, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.dp_day_records(uuid, uuid, date, boolean, jsonb) to service_role;

-- random_page_cost: the tables are in memory, so an index lookup costs about as much as a page of a scan. It changes the plan and no figure.
create or replace function public.daily_profit_day(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set random_page_cost = 1.1 as $$
declare v_org uuid; v_project uuid; v_date date; v_later boolean; v_pay boolean; v_day jsonb; v_records jsonb; v_listed boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_project := public.dp_read_project(p);
  v_org := public.auth_org_id();
  v_pay := public.daily_profit_sees_pay();
  select r.p_from, r.p_to < r.p_from into v_date, v_later from public.dp_read_days(v_org, jsonb_build_object('from', public.dp_read_date(p, 'date'), 'to', p -> 'date')) r;
  if v_later then raise exception 'DP_BAD_DATE: a day after today has no figures' using errcode = '23514'; end if;  -- mut:dpr_day_today
  select to_jsonb(f) into v_day from public.dp_day_rows(v_org, array[v_project], v_date, v_date, true) f;
  v_records := public.dp_day_records(v_org, v_project, v_date, v_pay, v_day -> 'by_group');
  -- with the pay right the records already list each unused person, so the count comes from them and the people are not read once more
  v_listed := v_pay and not (v_day -> 'by_group' -> 'people_monthly' ->> 'failed')::boolean;
  return jsonb_build_object(
    'date', v_date,
    'payAccess', case when v_pay then 'full' else 'total' end,
    'cells', (select public.dp_day_json(v_day, v_pay, case when v_listed then (
                         select count(*)::integer from jsonb_array_elements(v_records) r where r ->> 'groupKey' = 'people_monthly' and (r ->> 'unused')::boolean and not (r ->> 'missing')::boolean)
                       else coalesce(max(u.people), 0) end, coalesce(max(u.machines), 0))
                from public.dp_unused_counts(v_org, array[v_project], v_date, v_date, not v_listed) u),
    'records', v_records,
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'status', d.status) order by d.submitted_at, d.id), '[]'::jsonb)
                  from public.daily_site_reports d
                 where d.org_id = v_org and d.project_id = v_project and d.work_date = v_date and d.archived_at is null and d.superseded_at is null
                   and d.status in ('waiting_check', 'submitted', 'returned', 'validated')),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', c.id, 'projectId', c.project_id, 'date', c.work_date, 'settledAt', c.settled_at, 'causes', to_jsonb(c.causes), 'amountsShown', v_pay,
                         'oldProfit', case when v_pay then c.old_profit end, 'newProfit', case when v_pay then c.new_profit end,                  -- mut:dpr_changes_mask
                         'groups', case when v_pay then c.groups else '[]'::jsonb end) order by c.settled_at desc, c.id), '[]'::jsonb)
                  from public.daily_profit_changes c where c.org_id = v_org and c.project_id = v_project and c.work_date = v_date));
end $$;

drop function public.daily_profit_changes(jsonb);
