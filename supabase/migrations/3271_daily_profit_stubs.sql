-- 3271_daily_profit_stubs.sql — every other function of the daily profit epic with its final name, arguments, answer type, security mode
-- and grants. A body here answers with the empty form of its contract. The migration that builds a part replaces the body with
-- create or replace, which keeps the grants. The comment above each function is its contract.
--
-- Rules of every public function:
--   1. First perform public.assert_not_light(), then perform public.assert_is_active_member(), then the right. A refusal is DP_ROLE 42501.
--   2. It takes auth_org_id() of the caller and passes it as p_org to the internal functions.
--   3. An id or code of another organisation is DP_NOT_FOUND P0002 in a write, and is left out in a read.
-- Rules of every internal function (dp_*, daily_profit_settle*): every table is filtered on p_org. It never calls auth_org_id() or
-- assert_not_light(), because the settle job has no session. No client role may call it. None returns a person's rate beside a project:
-- only dp_person_rate_segments and dp_people_hours name a person, and only dp_cost_people and dp_left_out_people read them.
-- Keys: a value that goes in (p) uses snake_case keys. A value that comes out uses the camelCase keys of
-- pmo-portal/src/lib/dailyProfit/contract.ts, except the four import functions, which use snake_case both ways.
-- Dates are 'YYYY-MM-DD'. Money is a JSON number in the currency of the organisation with 2 decimals.
-- A period has from at or before to and at most 366 days, else DP_PERIOD 22023. A date that is missing or not real is DP_BAD_DATE 23514.
-- The list of refusal codes is in the header of 3270.
--
-- Test: supabase/tests/3270_daily_profit_contract.test.sql. Rollback: rollback/3271_daily_profit_stubs_down.sql.

-- ── internal: the cost of a day ─────────────────────────────────────────────────────────────────────
-- Each returns rows of dp_cost_row for projects in p_projects and days from p_from to p_to. A group with nothing to say returns no row.
-- Only approved records count in amount. A record that waits adds to pending_amount. Another currency adds to foreign_amounts.

-- Groups people_monthly and people_day_hour. Totals per project and day. Vendor workers have no labour cost.
create function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Groups machines_monthly and machines_day_hour. A rental term is an estimate until a live bill covers the machine and the day.
create function public.dp_cost_machines(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Group fuel, by the one method of daily_profit_settings.fuel_method: stock issues of the fuel items, or litres times the price of the day.
create function public.dp_cost_fuel(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Group subcontractors: validated quantity times the rate of the vendor on the work date, an estimate until a live certificate bill.
create function public.dp_cost_subcontract(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Group materials: stock issues at stock cost, and direct goods on the receipt day, or on the payment day while no receipt exists.
create function public.dp_cost_materials(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Group expenses: approved claim lines on their expense date. The handover of an advance is never a cost.
create function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- The union of the six. Each runs in its own exception block: on an error it gives one row for each project and group of that function
-- with failed = true and work_date null. The error text goes to the log only.
create function public.dp_cost_core(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;

-- ── internal: revenue, day state and the assembled day ──────────────────────────────────────────────
-- validated: frozen amounts of validated reports, equal to daily_sales_totals over the same period. waiting: the same work that waits.
-- foreign_revenue_count: lines in another currency. no_rate_count: lines without a rate.
create function public.dp_revenue_days(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, validated numeric, waiting numeric, foreign_revenue_count integer, no_rate_count integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- complete: has_validated, and the four counts of records that wait are 0.
create function public.dp_day_state(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, has_validated boolean, pending_reports integer, pending_attendance integer,
                 pending_timesheets integer, pending_machine_use integer, complete boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- One row per project and day, without any mask. The page, the list and the settle run all read it, so the three show one figure.
-- state: complete, not_complete, no_report or non_working. by_group: {"<group key>": GroupCell of contract.ts}.
create function public.dp_day_figures(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, working boolean, state text, cost_incomplete boolean, revenue_missing_count integer,
                 failed boolean, revenue_validated numeric, revenue_waiting numeric, fixed numeric, variable numeric, unused numeric,
                 estimate numeric, pending numeric, profit numeric, expected_profit numeric, counted boolean, by_group jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;

-- ── internal: people and what is left out ───────────────────────────────────────────────────────────
-- The rate of each person as date ranges. The winner comes from labour_own_rate_for, then the role rate, then the class rate.
-- basis: hourly, daily or monthly. source: own, role or class.
create function public.dp_person_rate_segments(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, valid_from date, valid_to date, basis text, amount numeric, day_hours numeric, month_hours numeric,
                 overtime_multiplier numeric, source text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- Approved hours of these people on every project. Hours in attendance and in a timesheet count once.
create function public.dp_people_hours(p_org uuid, p_workers uuid[], p_from date, p_to date)
  returns table (worker_id uuid, project_id uuid, work_date date, hours numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- reason: no_rate_no_home, no_rate, no_record_no_home or uncharged_days, the first that applies. records: approved field records.
create function public.dp_left_out_people(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- reason: no_cost_no_home, no_cost, no_record_no_home or uncharged_days, the first that applies.
create function public.dp_left_out_machines(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;

-- ── internal: figures beside the profit ─────────────────────────────────────────────────────────────
-- Paid advances of the project that are not settled, by currency. No claimant and no claim.
create function public.dp_unsettled_advances(p_org uuid, p_project uuid) returns table (currency text, advance_count integer, outstanding numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- The period's cost in the accounts of daily_profit_settings.erp_only_accounts. No row without a connected ledger or without accounts.
create function public.dp_erp_only_total(p_org uuid, p_project uuid, p_from date, p_to date) returns table (amount numeric, as_of date)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;
-- rental_bills_waiting: rent bills that state no machine and days. bills_without_day: bills with no receipt, work or cover to place them on.
create function public.dp_waiting_bills(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, rental_bills_waiting integer, bills_without_day integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$ begin return; end $$;

-- ── internal: the settle run ────────────────────────────────────────────────────────────────────────
-- Compares the past days of one organisation with their seals, logs each change of a day that had shown a profit and renews the seals.
-- Returns the number of changed days.
create function public.daily_profit_settle(p_org uuid, p_from date, p_to date) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$ begin return 0; end $$;
-- Every organisation, for the 62 days before its own local day.
create function public.daily_profit_settle_all() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$ begin return 0; end $$;

-- ── public: the reads of the screen ─────────────────────────────────────────────────────────────────
-- p: {"project_id": id, "from": date, "to": date}. Answer: DailyProfitPage, with every day of the period in date order.
-- Right: dp_may_read(project). Refusals: DP_ROLE, DP_PERIOD, DP_BAD_DATE.
-- Without the pay right (payAccess 'total') every unused amount is null, and people groups are totals with a head count.
create function public.daily_profit_page(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_read((p ->> 'project_id')::uuid) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  return jsonb_build_object(
    'currency', (select o.default_currency from public.organizations o where o.id = v_org),
    'payAccess', case when public.daily_profit_sees_pay() then 'full' else 'total' end,
    'projectCurrencyMismatch', false,
    'groups', (select jsonb_agg(jsonb_build_object('key', g.group_key, 'name', g.name, 'mark', g.mark) order by g.sort) from public.dp_cost_groups(v_org) g),
    'days', '[]'::jsonb,
    'summary', '{"revenue": null, "fixed": null, "variable": null, "profit": null, "margin": null, "unused": null, "estimate": 0,
                 "countedDays": 0, "averageProfit": null, "best": null, "worst": null, "lossDays": 0, "noReportDays": 0, "noReportCost": 0,
                 "notCompleteDays": 0, "costIncompleteDays": 0, "failedDays": 0, "trend": {"state": "not_enough", "average": null, "days": 0}}'::jsonb,
    'leftOut', '{"people": 0, "machines": 0}'::jsonb,
    'advances', null,
    'notInDailyProfit', null,
    'notices', '{"rentalBillsWaiting": 0, "billsWithoutDay": 0}'::jsonb);
end $$;

-- p: {"from": date, "to": date, "project_ids": [id]}. project_ids is optional. Answer: DailyProfitProjects, negative trend first, then most
-- loss days. Right: each project by dp_may_read. A project the caller may not read is left out and not counted, so nobody is refused.
-- managedOnly is true for a caller who reads only the projects they manage. Refusals: DP_PERIOD, DP_BAD_DATE.
create function public.daily_profit_projects(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return jsonb_build_object(
    'currency', (select o.default_currency from public.organizations o where o.id = (select public.auth_org_id())),
    'rows', '[]'::jsonb, 'managedOnly', false, 'total', '{"profit": null, "revenue": null}'::jsonb);
end $$;

-- p: {"project_id": id, "date": date}. Answer: DailyProfitDay: the day, the records behind each group, the changes of the day.
-- Right: dp_may_read(project). Refusals: DP_ROLE, DP_BAD_DATE.
-- Without the pay right a people group has one people_total record and no name, and an unused machine has no amount.
create function public.daily_profit_day(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_date date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_read((p ->> 'project_id')::uuid) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  v_date := (p ->> 'date')::date;
  return jsonb_build_object(
    'date', v_date,
    'payAccess', case when public.daily_profit_sees_pay() then 'full' else 'total' end,
    'cells', (select jsonb_build_object(
      'date', w.day, 'working', w.is_working, 'state', case when w.is_working then 'no_report' else 'non_working' end, 'costIncomplete', false,
      'revenueMissingCount', 0, 'failed', false, 'revenueValidated', null, 'revenueWaiting', null, 'fixed', 0, 'variable', 0, 'unused', null,
      'estimate', 0, 'foreign', '[]'::jsonb, 'profit', null, 'margin', null, 'expectedProfit', null, 'counted', false,
      'byGroup', (select jsonb_object_agg(g.group_key, '{"amount": 0, "unused": null, "unusedPeople": null, "unusedMachines": null, "estimate": 0,
                   "missingCount": 0, "foreignCount": 0, "foreign": [], "failed": false, "peopleCount": null}'::jsonb) from public.dp_cost_groups(v_org) g))
      from public.org_working_days(v_org, v_date, v_date) w),
    'records', '[]'::jsonb, 'changes', '[]'::jsonb);
end $$;

-- p: {"project_id": id, "from": date, "to": date}. Answer: an array of DailyProfitChange, newest settle run first.
-- Right: dp_may_read(project). Refusals: DP_ROLE, DP_PERIOD, DP_BAD_DATE.
-- Without the pay right oldProfit and newProfit are null, groups is [] and amountsShown is false. Cause and date stay.
create function public.daily_profit_changes(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_read((p ->> 'project_id')::uuid) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return '[]'::jsonb;
end $$;

-- p: {"from": date, "to": date}. Answer: LeftOutList. The two counts always come back, so nobody is refused. No row holds an amount.
-- People rows: the pay right, or actor_may_write_people(). Machine rows: the pay right, equipment_manager_rights or equipment_can_edit_terms.
-- Refusals: DP_PERIOD, DP_BAD_DATE.
create function public.daily_profit_left_out(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_pay boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_pay := public.daily_profit_sees_pay();
  return jsonb_build_object('peopleCount', 0, 'machineCount', 0, 'people', '[]'::jsonb, 'machines', '[]'::jsonb,
    'peopleListed', v_pay or public.actor_may_write_people(),
    'machinesListed', v_pay or public.equipment_manager_rights(public.auth_role()) or public.equipment_can_edit_terms(public.auth_role()));
end $$;

-- ── public: the reads of the set-up ─────────────────────────────────────────────────────────────────
-- Answer: DailyProfitSetup: settings, the eight groups, the live fuel prices newest first, and what the caller may edit.
-- Right: Admin, Finance, Executive, Project Manager, Project Control Manager, Operational Manager. Refusal: DP_ROLE.
-- settings.canEdit: Admin and Finance. canEditGroups and the ledger accounts: Admin. erpConnected: org_reads_erp_ledger().
create function public.get_daily_profit_setup() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance', 'Executive', 'Project Manager')
                  or public.actor_holds_job_role('project_control_manager') or public.actor_holds_job_role('operational_manager'), false) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'settings', jsonb_build_object('fuelMethod', 'stock', 'fuelItemIds', '[]'::jsonb, 'erpOnlyAccounts', '[]'::jsonb,
                                   'canEdit', public.auth_role() in ('Admin', 'Finance'), 'erpConnected', false),
    'groups', (select jsonb_agg(jsonb_build_object('key', g.group_key, 'name', g.name, 'mark', g.mark) order by g.sort)
                 from public.dp_cost_groups((select public.auth_org_id())) g),
    'fuelPrices', '[]'::jsonb,
    'canEditGroups', public.auth_role() in ('Admin'));
end $$;

-- Answer: an array of HomeProjectRow, newest start first. No amount. A caller who may not read the person gets [].
-- Right: the test of the policy people_select for this person.
create function public.get_people_home_projects(p_worker uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;

-- Answer: an array of HomeProjectRow, newest start first. A machine of another organisation gives [].
-- Right: the test of the policy equipment_assets_select: every active member of the organisation.
create function public.get_equipment_home_projects(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;

-- Answer: an array of {"id", "startsOn", "endsOn", "amount", "currency"}, newest start first. A caller without the right gets [].
-- Right: the test of the policy equipment_rental_terms_select, and actor_shown_prices().
create function public.get_equipment_monthly_costs(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;

-- Answer: an array of {"id", "groupKey", "assetId", "coverFrom", "coverTo"}, earliest day first.
-- Right: dp_may_record_bill of the purchase of the bill. Refusals: DP_NOT_FOUND, DP_ROLE.
create function public.get_dp_bill_covers(p_invoice uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.procurement_invoices i where i.id = p_invoice and i.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return '[]'::jsonb;
end $$;

-- ── public: the writes of the set-up ────────────────────────────────────────────────────────────────
-- A write that makes a row returns {"id": id}. The bodies here write nothing and return {"id": null}.

-- p: {"asset_id": id, "starts_on": date, "amount": number, "currency": "IDR"}. Right: equipment_can_edit_terms.
-- A start after the current row ends that row the day before. A start before a later row ends the new row the day before that later row.
-- The same start replaces the amount. No row is deleted. Refusals: DP_ROLE, DP_NOT_FOUND, DP_NOT_OWNED, DP_BAD_DATE, DP_BAD_AMOUNT.
create function public.save_equipment_monthly_cost(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;

-- p_ends_on is the last day that the cost counts. Right: equipment_can_edit_terms. Refusals: DP_ROLE, DP_NOT_FOUND, DP_BAD_DATE.
create function public.end_equipment_monthly_cost(p_id uuid, p_ends_on date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- p: {"worker_id": id, "project_id": id or null, "starts_on": date}. null means no home project from that date.
-- Right: dp_may_write_people_home(). Refusals: DP_ROLE, DP_NOT_FOUND, DP_VENDOR_WORKER, DP_BAD_DATE.
create function public.save_people_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_write_people_home() then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;

-- p: {"asset_id": id, "project_id": id or null, "starts_on": date}. Right: equipment_manager_rights.
-- Refusals: DP_ROLE, DP_NOT_FOUND, DP_BAD_DATE.
create function public.save_equipment_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;

-- p: {"starts_on": date, "price_per_litre": number, "currency": "IDR"}. At most 4 decimals. The same start replaces the price.
-- Right: Admin and Finance. Refusals: DP_ROLE, DP_BAD_DATE, DP_BAD_AMOUNT.
create function public.save_fuel_price(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;

-- Right: Admin and Finance. Refusals: DP_ROLE, DP_NOT_FOUND.
create function public.archive_fuel_price(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- p: any of {"fuel_method": "stock" or "price", "fuel_item_ids": [stock item id], "erp_only_accounts": [account code]}. A key that is
-- absent keeps its value. Right: Admin and Finance. erp_only_accounts: Admin only. Refusals: DP_ROLE, DP_NOT_FOUND.
create function public.save_daily_profit_settings(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin') or (public.auth_role() in ('Finance') and not (p ? 'erp_only_accounts')), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- p: {"group_key": key, "name": text or null, "mark": "fixed" or "variable"}. null gives back the name of the app.
-- Right: Admin. Refusals: DP_ROLE, DP_NOT_FOUND for a key that is not one of the eight.
create function public.save_daily_cost_group(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- p: {"invoice_id": id, "group_key": "machines_monthly", "machines_day_hour" or "fuel", "asset_id": id or null, "cover_from": date,
-- "cover_to": date}. A machine group names a machine and fuel names none. The same bill, group and machine replaces the days.
-- Right: dp_may_record_bill of the purchase of the bill. Refusals: DP_ROLE, DP_NOT_FOUND, DP_BAD_DATE, DP_PERIOD.
create function public.save_dp_bill_cover(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.procurement_invoices i
   where i.id = (p ->> 'invoice_id')::uuid and i.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;

-- Right: dp_may_record_bill of the purchase of the bill. Refusals: DP_ROLE, DP_NOT_FOUND.
create function public.remove_dp_bill_cover(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.dp_bill_covers c join public.procurement_invoices i on i.id = c.invoice_id
   where c.id = p_id and c.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this cover does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- p_weekdays: ISO weekdays, 1 Monday to 7 Sunday, one to seven of them. It keeps the switch of the revenue plan as it is, and makes the
-- settings row with the switch off when there is none. Right: Admin. Refusal: DP_ROLE. A list that is empty or has another number: 23514.
create function public.set_work_weekdays(p_weekdays smallint[]) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

-- ── public: the home project in the two imports ─────────────────────────────────────────────────────
-- p_rows: an array of at most 500 rows, each {"index": 0, "code": "EMP-104", "project_code": "PRJ-0042" or null, "starts_on": date or null,
--   "new_person": false}. Answer: one row for each input row, in the same order:
--   {"index": 0, "case": "new" | "changed" | "unchanged" | "refused", "reason": null or one of the reasons, "earlier_project": null or a name,
--    "ends_on": null or the last day of the earlier project, "first_allowed": null or the first start that is accepted}
-- Reasons, the first that applies: no_right, unknown_person, vendor_worker, project_missing, start_missing, unknown_project, project_closed,
--   bad_start, not_after_current. A row with neither a project nor a start is unchanged.
-- check writes nothing. apply decides again and writes only new and changed rows, through the save function of one row. A row that is
-- already saved comes back unchanged, so a repeated call is safe.
-- People: dp_may_write_people_home() gets the normal answer. actor_may_write_people() alone gets refused with no_right for a row that
-- carries a project or a start. Machines: equipment_manager_rights. Anyone else: DP_ROLE.
-- The bodies here answer unchanged for every row and write nothing.
create function public.people_home_project_check(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not (public.dp_may_write_people_home() or public.actor_may_write_people()) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('index', r.v -> 'index', 'case', 'unchanged', 'reason', null, 'earlier_project', null,
            'ends_on', null, 'first_allowed', null) order by r.n), '[]'::jsonb) from jsonb_array_elements(p_rows) with ordinality r(v, n));
end $$;
create function public.people_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.people_home_project_check(p_rows);
end $$;
create function public.equipment_home_project_check(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('index', r.v -> 'index', 'case', 'unchanged', 'reason', null, 'earlier_project', null,
            'ends_on', null, 'first_allowed', null) order by r.n), '[]'::jsonb) from jsonb_array_elements(p_rows) with ordinality r(v, n));
end $$;
create function public.equipment_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.equipment_home_project_check(p_rows);
end $$;

-- ── grants ──────────────────────────────────────────────────────────────────────────────────────────
revoke all on function public.dp_cost_people(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_machines(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_fuel(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_subcontract(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_materials(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_expenses(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_core(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_revenue_days(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_day_state(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_day_figures(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_person_rate_segments(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_people_hours(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.dp_left_out_people(uuid, date, date) from public, anon, authenticated;
revoke all on function public.dp_left_out_machines(uuid, date, date) from public, anon, authenticated;
revoke all on function public.dp_unsettled_advances(uuid, uuid) from public, anon, authenticated;
revoke all on function public.dp_erp_only_total(uuid, uuid, date, date) from public, anon, authenticated;
revoke all on function public.dp_waiting_bills(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function public.daily_profit_settle(uuid, date, date) from public, anon, authenticated;
revoke all on function public.daily_profit_settle_all() from public, anon, authenticated;
grant execute on function public.dp_cost_people(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_machines(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_fuel(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_subcontract(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_materials(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_expenses(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_cost_core(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_revenue_days(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_day_state(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_day_figures(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_person_rate_segments(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_people_hours(uuid, uuid[], date, date) to service_role;
grant execute on function public.dp_left_out_people(uuid, date, date) to service_role;
grant execute on function public.dp_left_out_machines(uuid, date, date) to service_role;
grant execute on function public.dp_unsettled_advances(uuid, uuid) to service_role;
grant execute on function public.dp_erp_only_total(uuid, uuid, date, date) to service_role;
grant execute on function public.dp_waiting_bills(uuid, uuid[], date, date) to service_role;
grant execute on function public.daily_profit_settle(uuid, date, date) to service_role;
grant execute on function public.daily_profit_settle_all() to service_role;

revoke all on function public.daily_profit_page(jsonb) from public, anon;
revoke all on function public.daily_profit_projects(jsonb) from public, anon;
revoke all on function public.daily_profit_day(jsonb) from public, anon;
revoke all on function public.daily_profit_changes(jsonb) from public, anon;
revoke all on function public.daily_profit_left_out(jsonb) from public, anon;
revoke all on function public.get_daily_profit_setup() from public, anon;
revoke all on function public.get_people_home_projects(uuid) from public, anon;
revoke all on function public.get_equipment_home_projects(uuid) from public, anon;
revoke all on function public.get_equipment_monthly_costs(uuid) from public, anon;
revoke all on function public.get_dp_bill_covers(uuid) from public, anon;
revoke all on function public.save_equipment_monthly_cost(jsonb) from public, anon;
revoke all on function public.end_equipment_monthly_cost(uuid, date) from public, anon;
revoke all on function public.save_people_home_project(jsonb) from public, anon;
revoke all on function public.save_equipment_home_project(jsonb) from public, anon;
revoke all on function public.save_fuel_price(jsonb) from public, anon;
revoke all on function public.archive_fuel_price(uuid) from public, anon;
revoke all on function public.save_daily_profit_settings(jsonb) from public, anon;
revoke all on function public.save_daily_cost_group(jsonb) from public, anon;
revoke all on function public.save_dp_bill_cover(jsonb) from public, anon;
revoke all on function public.remove_dp_bill_cover(uuid) from public, anon;
revoke all on function public.set_work_weekdays(smallint[]) from public, anon;
revoke all on function public.people_home_project_check(jsonb) from public, anon;
revoke all on function public.people_home_project_apply(jsonb) from public, anon;
revoke all on function public.equipment_home_project_check(jsonb) from public, anon;
revoke all on function public.equipment_home_project_apply(jsonb) from public, anon;
grant execute on function public.daily_profit_page(jsonb) to authenticated, service_role;
grant execute on function public.daily_profit_projects(jsonb) to authenticated, service_role;
grant execute on function public.daily_profit_day(jsonb) to authenticated, service_role;
grant execute on function public.daily_profit_changes(jsonb) to authenticated, service_role;
grant execute on function public.daily_profit_left_out(jsonb) to authenticated, service_role;
grant execute on function public.get_daily_profit_setup() to authenticated, service_role;
grant execute on function public.get_people_home_projects(uuid) to authenticated, service_role;
grant execute on function public.get_equipment_home_projects(uuid) to authenticated, service_role;
grant execute on function public.get_equipment_monthly_costs(uuid) to authenticated, service_role;
grant execute on function public.get_dp_bill_covers(uuid) to authenticated, service_role;
grant execute on function public.save_equipment_monthly_cost(jsonb) to authenticated, service_role;
grant execute on function public.end_equipment_monthly_cost(uuid, date) to authenticated, service_role;
grant execute on function public.save_people_home_project(jsonb) to authenticated, service_role;
grant execute on function public.save_equipment_home_project(jsonb) to authenticated, service_role;
grant execute on function public.save_fuel_price(jsonb) to authenticated, service_role;
grant execute on function public.archive_fuel_price(uuid) to authenticated, service_role;
grant execute on function public.save_daily_profit_settings(jsonb) to authenticated, service_role;
grant execute on function public.save_daily_cost_group(jsonb) to authenticated, service_role;
grant execute on function public.save_dp_bill_cover(jsonb) to authenticated, service_role;
grant execute on function public.remove_dp_bill_cover(uuid) to authenticated, service_role;
grant execute on function public.set_work_weekdays(smallint[]) to authenticated, service_role;
grant execute on function public.people_home_project_check(jsonb) to authenticated, service_role;
grant execute on function public.people_home_project_apply(jsonb) to authenticated, service_role;
grant execute on function public.equipment_home_project_check(jsonb) to authenticated, service_role;
grant execute on function public.equipment_home_project_apply(jsonb) to authenticated, service_role;
