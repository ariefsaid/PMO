-- Rollback of 3276: the bodies of 3271 return, and the functions that it added go. Saved rows stay in their tables.
create or replace function public.get_equipment_home_projects(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;
create or replace function public.get_people_home_projects(p_worker uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return '[]'::jsonb;
end $$;
create or replace function public.save_equipment_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;
create or replace function public.save_people_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_write_people_home() then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;
drop function if exists public.cancel_equipment_home_project(uuid);
drop function if exists public.cancel_people_home_project(uuid);
drop function if exists public.dp_home_answer(uuid, text, uuid);
drop function if exists public.dp_home_start_check(uuid, text, uuid, uuid, date, jsonb);
drop function if exists public.dp_home_rows(uuid, text, uuid);
drop function if exists public.dp_project_takes_homes(uuid, uuid);
