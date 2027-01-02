-- Rollback of 3296: daily_profit_day and daily_profit_changes get the bodies of 3271 back, and the internal functions of 3296 go. No table changed.
create or replace function public.daily_profit_day(p jsonb) returns jsonb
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
drop function if exists public.dp_day_records(uuid, uuid, date, boolean, jsonb);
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
revoke all on function public.daily_profit_changes(jsonb) from public, anon;
grant execute on function public.daily_profit_changes(jsonb) to authenticated, service_role;
