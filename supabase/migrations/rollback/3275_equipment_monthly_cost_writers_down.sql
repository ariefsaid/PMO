-- Rollback of 3275: the bodies of 3271 return, and the functions that it added go. Saved rows stay in their tables.
create or replace function public.get_equipment_monthly_costs(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;
create or replace function public.end_equipment_monthly_cost(p_id uuid, p_ends_on date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;
create or replace function public.save_equipment_monthly_cost(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;
drop function if exists public.dp_require_currency(text);
drop function if exists public.dp_require_amount(text, integer, numeric);
drop function if exists public.dp_require_date(text);
