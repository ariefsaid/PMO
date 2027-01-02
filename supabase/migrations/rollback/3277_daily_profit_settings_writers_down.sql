-- Rollback of 3277: the bodies of 3271 return, and the functions that it added go. Saved rows stay in their tables.
create or replace function public.get_daily_profit_setup() returns jsonb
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
create or replace function public.save_daily_cost_group(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;
create or replace function public.save_daily_profit_settings(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin') or (public.auth_role() in ('Finance') and not (p ? 'erp_only_accounts')), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;
create or replace function public.archive_fuel_price(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;
create or replace function public.save_fuel_price(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;
drop function if exists public.dp_list_after(text[], text[], jsonb);
