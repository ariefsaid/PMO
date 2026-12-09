-- #3128: optional organisation targets; hours are stored as whole minutes.
alter table public.organizations add column safety_targets jsonb not null default '{}'::jsonb
  check (jsonb_typeof(safety_targets) = 'object');

create trigger organizations_audit_safety_targets after update on public.organizations
  for each row execute function public.audit_org_setting_change('safety_targets');

create function public.get_safety_targets() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return (select safety_targets from public.organizations where id = public.auth_org_id());
end $$;

create function public.set_safety_targets(p_targets jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare item record; n numeric;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin'::public.user_role then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_targets is null or jsonb_typeof(p_targets) <> 'object' then
    raise exception 'invalid safety targets' using errcode = '22023';
  end if;
  for item in select key, value from jsonb_each(p_targets) loop
    if item.key not in ('workedMinutes', 'safeMinutes', 'lostTimeIncidents', 'recordableIncidents',
                         'nearMisses', 'toolboxTalks', 'completeDays', 'daysWithoutRecord')
       or jsonb_typeof(item.value) <> 'number' then
      raise exception 'invalid safety targets' using errcode = '22023';
    end if;
    n := (item.value #>> '{}')::numeric;
    if n < 0 or n > 2147483647 or trunc(n) <> n then
      raise exception 'invalid safety targets' using errcode = '22023';
    end if;
  end loop;
  update public.organizations set safety_targets = p_targets where id = public.auth_org_id();
end $$;

revoke all on function public.get_safety_targets(), public.set_safety_targets(jsonb) from public, anon, authenticated;
grant execute on function public.get_safety_targets(), public.set_safety_targets(jsonb) to authenticated;
