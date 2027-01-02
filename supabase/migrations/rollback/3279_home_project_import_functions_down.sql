-- Rollback of 3279: the bodies of 3271 return, and the functions that it added go. Saved rows stay in their tables.
drop function if exists public.people_import_row_save(jsonb, jsonb);
drop function if exists public.equipment_import_row_save(jsonb, jsonb);
create or replace function public.equipment_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.equipment_home_project_check(p_rows);
end $$;
create or replace function public.equipment_home_project_check(p_rows jsonb) returns jsonb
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
create or replace function public.people_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.people_home_project_check(p_rows);
end $$;
create or replace function public.people_home_project_check(p_rows jsonb) returns jsonb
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
drop function if exists public.dp_home_import_cases(uuid, text, jsonb, boolean, boolean);
