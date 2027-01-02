-- 3296_daily_profit_day_read.sql — daily profit: one day of one project, with the records behind each cost group (REQ-37).
--
-- The amount of a group always comes from dp_day_figures. The records explain it, so they add up to it:
--   1. each record gets its own amount where the record alone decides it: hours times rate, quantity times rate, a stock issue, a claim line;
--   2. one record without an amount of its own takes the rest of the group;
--   3. a rest of at most one cent for each record goes to the largest record (rounding of a split);
--   4. any other rest is one row with recordId null: a bill that changed an estimate, or cost that no single record carries;
--   5. hours of people paid by the day or hour are priced without overtime. When those amounts do not add up to the group, none is shown.
-- A group with nothing to say has no record, and a group that could not be read has none. Litres on a machine, while fuel costs come from stock,
-- come back as a record without an amount, for information.
-- A label is text from the records: a name, an item, a machine, a document number. It is never a translated word.
--
-- Without the pay right (REQ-29, INV-4): dp_day_records does not read people at all. Each people group is one people_total row without hours. A machine
-- without a field record keeps its name and loses its amount. The text of an expense line, which may name a person, stays out. The correction
-- notes lose both profits and their groups, whatever daily_profit_changes returned.
--
-- New internal function: dp_day_records.
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3296_daily_profit_day_read_down.sql.
--
-- The empty body of 3271 goes:
-- drops: daily_profit_day(jsonb) | "declare v_org uuid; v_date date;" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "if not public.dp_may_read((p ->> 'project_id')::uuid) then" | the empty answer is replaced by the figures
-- drops: daily_profit_day(jsonb) | "raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';" | the empty answer is replaced by the figures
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
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_currency text; v_zone text; v_day_hours numeric; v_fuel text; v_fuel_items uuid[]; v_month date := date_trunc('month', p_date::timestamp)::date;
        v_working boolean; v_days integer; v_last boolean; v_first_day date; v_last_day date; v_foreign boolean; v_workers uuid[] := '{}';
begin
  select o.default_currency, coalesce(o.default_timezone, 'UTC'), coalesce(o.equipment_working_hours, 8) into v_currency, v_zone, v_day_hours
    from public.organizations o where o.id = p_org;
  select s.fuel_method, s.fuel_item_ids into v_fuel, v_fuel_items from public.daily_profit_settings s where s.org_id = p_org;
  v_fuel := coalesce(v_fuel, 'stock'); v_fuel_items := coalesce(v_fuel_items, '{}');
  select pr.currency is distinct from v_currency into v_foreign from public.projects pr where pr.id = p_project and pr.org_id = p_org;
  select bool_or(c.is_working) filter (where c.day = p_date), max(c.working_days_in_month), bool_or(c.is_last_working_day) filter (where c.day = p_date),
         min(c.day) filter (where c.is_working), max(c.day) filter (where c.is_working)
    into v_working, v_days, v_last, v_first_day, v_last_day
    from public.org_working_days(p_org, v_month, (v_month + interval '1 month - 1 day')::date) c;
  if p_pay then                                                                                                    -- mut:dpr_records_pay
    v_workers := array(
      select w.id from public.people w
       where w.org_id = p_org and w.kind = 'own' and (w.archived_at is null or p_date < (w.archived_at at time zone v_zone)::date)
         and (exists (select 1 from public.attendance_days a where a.worker_id = w.id and a.org_id = p_org and a.work_date = p_date and a.project_id = p_project)
              or w.profile_id in (select t.user_id from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id
                                   where t.org_id = p_org and t.week_start_date between p_date - 6 and p_date and e.entry_date = p_date and e.project_id = p_project)
              or p_project = (select h.project_id from public.people_home_projects h where h.org_id = p_org and h.worker_id = w.id and h.starts_on <= p_date
                               order by h.starts_on desc limit 1)));
  end if;
  return (
  with
  -- people, read only with the pay right
  segments as materialized (select s.* from public.dp_person_rate_segments(p_org, v_workers, v_month, (v_month + interval '1 month - 1 day')::date) s
                             where cardinality(v_workers) > 0),
  hours as (
    select h.worker_id, array_agg(h.project_id order by h.project_id) as projects, array_agg(h.hours order by h.project_id) as weights,
           sum(h.hours) as total, sum(h.hours) filter (where h.project_id = p_project) as here
      from public.dp_people_hours(p_org, v_workers, p_date, p_date) h where cardinality(v_workers) > 0 and h.hours > 0 group by h.worker_id
  ),
  person_days as (
    select w.id, w.name, s.basis, s.amount as rate, s.day_hours, h.here, h.total, h.projects, h.weights,
           public.dp_month_part(s.amount, v_days, v_last,
             exists (select 1 from segments a where a.worker_id = w.id and a.basis = 'monthly' and a.amount = s.amount and v_first_day between a.valid_from and a.valid_to)
             and exists (select 1 from segments a where a.worker_id = w.id and a.basis = 'monthly' and a.amount = s.amount and v_last_day between a.valid_from and a.valid_to)) as part
      from public.people w
      left join segments s on s.worker_id = w.id and p_date between s.valid_from and coalesce(s.valid_to, 'infinity'::date)
      left join hours h on h.worker_id = w.id
     where w.id = any (v_workers)
  ),
  person_records as (
    select case when d.basis in ('daily', 'hourly') then 'people_day_hour' else 'people_monthly' end as group_key,
           case when a.id is null and d.here > 0 then 'timesheet' else 'attendance' end as kind, case when d.here > 0 then coalesce(a.id, e.id) end as record_id,
           d.name as label, d.here as hours,
           case d.basis when 'monthly' then case when not v_working then 0 when d.total > 0 then (public.dp_split_amount(d.part, d.weights))[array_position(d.projects, p_project)] else d.part end
                        when 'hourly' then round(d.here * d.rate, 2) when 'daily' then round(d.here * d.rate / d.day_hours, 2) end as amount,
           false as is_estimate, d.total is null as unused, d.basis is null as missing, false as is_foreign, false as info
      from person_days d
      left join lateral (select x.id from public.attendance_days x where x.org_id = p_org and x.worker_id = d.id and x.project_id = p_project and x.work_date = p_date
                          and x.status = 'present' and x.approved_at is not null and x.timesheet_entry_id is null limit 1) a on true
      left join lateral (select x.id from public.timesheet_entries x join public.timesheets t on t.id = x.timesheet_id join public.people w on w.profile_id = t.user_id
                          where x.org_id = p_org and w.id = d.id and t.status = 'Approved' and x.project_id = p_project and x.entry_date = p_date and x.hours > 0 order by x.id limit 1) e on true
     where d.here > 0 or (d.total is null and v_working and coalesce(d.basis, 'monthly') = 'monthly')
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
  machine_days as (
    select a.id, a.code || ' · ' || a.name as label, a.ownership, x.here, x.total, x.record_id, x.projects, x.weights,
           coalesce(m.amount, t.rate) as rate, coalesce(m.currency, t.currency) as currency, case when m.id is not null then 'month' else t.basis end as basis,
           coalesce(m.starts_on, t.rented_from) as starts_on, coalesce(case when m.id is not null then m.ends_on else t.rented_to end, 'infinity'::date) as ends_on,
           a.in_service_on, (a.archived_at at time zone v_zone)::date as archived_on, t.id is not null as rented
      from public.equipment_assets a
      left join lateral (select sum(u.hours) filter (where u.project_id = p_project) as here, sum(u.hours) as total, (array_agg(u.id) filter (where u.project_id = p_project))[1] as record_id,
                                array_agg(u.project_id order by u.project_id) as projects, array_agg(u.hours order by u.project_id) as weights
                           from usage u where u.asset_id = a.id and u.hours > 0) x on true
      left join lateral (select c.* from public.equipment_monthly_costs c where a.ownership = 'owned' and c.org_id = p_org and c.asset_id = a.id and c.archived_at is null
                          and p_date between c.starts_on and coalesce(c.ends_on, 'infinity'::date) order by c.starts_on desc limit 1) m on true
      left join lateral (select r.* from public.equipment_rental_terms r where a.ownership = 'rented' and r.org_id = p_org and r.asset_id = a.id
                          and p_date between r.rented_from and coalesce(r.rented_to, 'infinity'::date) order by r.rented_from desc limit 1) t on true
     where a.org_id = p_org and (a.in_service_on is null or p_date >= a.in_service_on) and (a.archived_at is null or p_date < (a.archived_at at time zone v_zone)::date)
       and (x.here > 0 or (x.total is null and p_project = (select h.project_id from public.equipment_home_projects h
                                                              where h.org_id = p_org and h.asset_id = a.id and h.starts_on <= p_date order by h.starts_on desc limit 1)))
  ),
  machine_records as (
    select case when d.basis in ('day', 'hour') then 'machines_day_hour' else 'machines_monthly' end as group_key, case when d.rented then 'rent' else 'machine_use' end as kind,
           d.record_id, d.label, d.here as hours,
           case when v_foreign or d.currency is distinct from v_currency then null
                when d.basis = 'hour' then round(d.here * d.rate, 2)
                when d.basis = 'month' and not v_working then 0
                when d.total is null then pt.part
                else (public.dp_split_amount(pt.part, d.weights))[array_position(d.projects, p_project)] end as amount,
           d.rented and not exists (                                                 -- a live bill that covers the machine and the day ends the estimate
             select 1 from public.procurement_invoices i
              where i.org_id = p_org and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null and i.amount is not null
                and (i.id in (select b.invoice_id from public.dp_bill_covers b where b.org_id = p_org and b.asset_id = d.id and p_date between b.cover_from and b.cover_to)
                  or i.id in (select k.invoice_id from public.hourly_rental_checks k where k.org_id = p_org and k.asset_id = d.id and p_date between k.period_from and k.period_to))) as is_estimate,
           d.total is null as unused, d.basis is null as missing, d.basis is not null and (v_foreign or d.currency is distinct from v_currency) as is_foreign, false as info
      from machine_days d
      cross join lateral (select case when d.basis = 'month' then public.dp_month_part(d.rate, v_days, v_last,
             greatest(d.starts_on, d.in_service_on) <= v_first_day and d.ends_on >= v_last_day and (d.archived_on is null or d.archived_on > v_last_day)) else d.rate end as part) pt
     where d.here > 0 or (d.total is null and v_working and coalesce(d.basis, 'month') = 'month')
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
  purchases as (
    select q.id, coalesce(q.po_number, q.pr_number) as number, q.title from public.procurements q left join public.purchase_types y on y.id = q.purchase_type_id
     where q.org_id = p_org and q.project_id = p_project and not q.is_subcontract and q.origin is distinct from 'erp_link' and not coalesce(y.is_rental, false)
       and not exists (select 1 from public.stock_documents d where d.org_id = p_org and d.procurement_id = q.id and d.kind = 'receive' and d.status = 'Posted')
  ),
  receipts as (
    select r.id, r.procurement_id, coalesce(r.receipt_date, (r.created_at at time zone v_zone)::date) as day, r.gr_number
      from public.procurement_receipts r join purchases q on q.id = r.procurement_id
     where r.org_id = p_org and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
  ),
  goods_records as (                                                                 -- a receipt and a payment take their amount from the group: bills decide it
    select 'materials' as group_key, x.kind, x.record_id, concat_ws(' · ', x.number, q.title) as label, null::numeric as hours, null::numeric as amount,
           (p_groups -> 'materials' ->> 'estimate')::numeric > 0 and x.kind = 'receipt' as is_estimate, false as unused, false as missing, false as is_foreign, false as info
      from (select 'receipt' as kind, r.id as record_id, r.procurement_id, r.gr_number as number from receipts r where r.day = p_date
            union all
            select 'payment', pay.id, pay.procurement_id, pay.pay_number from public.payments pay
             where pay.org_id = p_org and pay.status = 'Paid' and pay.date = p_date and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
               and pay.procurement_id not in (select r.procurement_id from receipts r)) x
      join purchases q on q.id = x.procurement_id
  ),
  subcontract_records as (
    select 'subcontractors' as group_key, 'progress' as kind, l.id as record_id,
           concat_ws(' · ', v.name, b.description, trim_scale(l.quantity) || ' ' || l.unit) as label, null::numeric as hours,
           case when c.currency = v_currency and not v_foreign and c.unit = l.unit then round(l.quantity * c.rate, 2) end as amount,
           (p_groups -> 'subcontractors' ->> 'estimate')::numeric > 0 as is_estimate, false as unused, c.id is null or c.unit <> l.unit or c.currency <> v_currency as missing,
           v_foreign as is_foreign, false as info
      from public.daily_site_reports d join public.dsr_progress_lines l on l.report_id = d.id and l.org_id = p_org and l.quantity > 0
      join public.crews k on k.id = l.crew_id and k.org_id = p_org and k.kind = 'vendor' join public.companies v on v.id = k.vendor_company_id and v.org_id = p_org
      left join public.work_order_lines wl on wl.id = l.work_order_line_id left join public.boq_items b on b.id = wl.boq_item_id
      left join lateral (select r.* from public.subcontractor_rate_lines r where r.org_id = p_org and r.vendor_company_id = k.vendor_company_id and r.boq_item_id = b.id
                          and p_date between r.effective_from and coalesce(r.effective_to, 'infinity'::date) order by r.version desc limit 1) c on true
     where d.org_id = p_org and d.project_id = p_project and d.work_date = p_date and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
  ),
  expense_records as (
    select 'expenses' as group_key, 'expense' as kind, l.id as record_id,
           concat_ws(' · ', c.claim_number, l.expense_type::text, case when p_pay then l.description end) as label, null::numeric as hours,   -- mut:dpr_expense_text
           case when c.currency = v_currency and not v_foreign then l.amount end as amount, false as is_estimate, false as unused, false as missing,
           c.currency <> v_currency or v_foreign as is_foreign, false as info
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
           'isEstimate', s.is_estimate, 'unused', s.unused, 'missing', s.missing, 'foreign', s.is_foreign)
           order by g.sort, s.n >= 1000000, s.amount desc nulls last, s.label, s.record_id), '[]'::jsonb)
    from settled s join public.dp_cost_groups(p_org) g on g.group_key = s.group_key);
end $$;
revoke all on function public.dp_day_records(uuid, uuid, date, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.dp_day_records(uuid, uuid, date, boolean, jsonb) to service_role;

create or replace function public.daily_profit_day(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_project uuid; v_date date; v_pay boolean; v_day jsonb; v_changes jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_project := public.dp_read_project(p);
  v_org := public.auth_org_id();
  v_pay := public.daily_profit_sees_pay();
  v_date := public.dp_read_date(p, 'date');
  select to_jsonb(f) into v_day from public.dp_day_figures(v_org, array[v_project], v_date, v_date) f;
  v_changes := public.daily_profit_changes(jsonb_build_object('project_id', v_project, 'from', v_date, 'to', v_date));
  if not v_pay then                                                                                                -- mut:dpr_changes_mask
    select coalesce(jsonb_agg(c.value || '{"oldProfit": null, "newProfit": null, "groups": [], "amountsShown": false}'::jsonb order by c.ordinality), '[]'::jsonb)
      into v_changes from jsonb_array_elements(v_changes) with ordinality c;
  end if;
  return jsonb_build_object(
    'date', v_date,
    'payAccess', case when v_pay then 'full' else 'total' end,
    'cells', (select public.dp_day_json(v_day, v_pay, coalesce(max(u.people), 0), coalesce(max(u.machines), 0))
                from public.dp_unused_counts(v_org, array[v_project], v_date, v_date) u),
    'records', public.dp_day_records(v_org, v_project, v_date, v_pay, v_day -> 'by_group'),
    'changes', v_changes);
end $$;
