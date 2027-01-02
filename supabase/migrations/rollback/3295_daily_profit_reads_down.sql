-- Rollback of 3295: daily_profit_page, daily_profit_projects, daily_profit_left_out get the bodies of 3271 back, get_dp_bill_covers gets the body of 3278 back, and the internal functions of 3295 go. No table changed.
create or replace function public.daily_profit_page(p jsonb) returns jsonb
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
create or replace function public.daily_profit_projects(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return jsonb_build_object(
    'currency', (select o.default_currency from public.organizations o where o.id = (select public.auth_org_id())),
    'rows', '[]'::jsonb, 'managedOnly', false, 'total', '{"profit": null, "revenue": null}'::jsonb);
end $$;
create or replace function public.daily_profit_left_out(p jsonb) returns jsonb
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
-- the body of 3278
create or replace function public.get_dp_bill_covers(p_invoice uuid) returns jsonb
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
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'groupKey', c.group_key, 'assetId', c.asset_id, 'coverFrom', c.cover_from, 'coverTo', c.cover_to)
                                    order by c.cover_from, c.group_key, c.id), '[]'::jsonb)
            from public.dp_bill_covers c where c.invoice_id = p_invoice);
end $$;
drop function if exists public.dp_left_out_seen(uuid, date, date, boolean);
drop function if exists public.dp_period(uuid, uuid[], date, date, boolean, boolean);
drop function if exists public.dp_day_json(jsonb, boolean, integer, integer);
drop function if exists public.dp_unused_counts(uuid, uuid[], date, date);
drop function if exists public.dp_read_project(jsonb);
drop function if exists public.dp_read_days(uuid, jsonb);
drop function if exists public.dp_read_period(jsonb);
drop function if exists public.dp_read_date(jsonb, text);
