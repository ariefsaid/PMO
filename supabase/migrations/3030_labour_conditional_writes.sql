-- Conditional settings and existing class writes. Rates and assignments are separate work.
-- The switch placeholder serializes the previously absent row against the existing upsert.
-- Reversal: rollback/3030_labour_conditional_writes_down.sql.
create function public.set_labour_cost_enabled_if_current(p_expected boolean, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid;
  v_current boolean;
begin
  perform public.assert_not_light();
  v_org := public.labour_cost_gate();
  perform public.assert_is_active_member();
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023'; end if;
  if p_expected is null then raise exception 'expected enabled is required' using errcode = '22023'; end if;
  insert into public.labour_cost_settings (org_id, enabled, updated_by)
    values (v_org, false, auth.uid()) on conflict (org_id) do nothing;
  select enabled into v_current from public.labour_cost_settings where org_id = v_org for update;
  if v_current is distinct from p_expected then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  perform public.save_labour_cost_settings(p_enabled);
end $$;
revoke all on function public.set_labour_cost_enabled_if_current(boolean, boolean) from public, anon;
grant execute on function public.set_labour_cost_enabled_if_current(boolean, boolean) to authenticated;

-- A class draft is valid only while this organisation's switch stays enabled.
-- Lock the switch before the class, in the same order as the switch writer.
create function public.labour_class_conditional_gate() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate(); v_enabled boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select enabled into v_enabled from public.labour_cost_settings where org_id = v_org for share;
  if v_enabled is distinct from true then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  return v_org;
end $$;
revoke all on function public.labour_class_conditional_gate() from public, anon, authenticated;

-- The unique index serializes with legacy direct inserts, including absent codes.
create function public.create_labour_class_if_absent(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid;
begin
  perform public.assert_not_light();
  v_org := public.labour_class_conditional_gate();
  insert into public.labour_cost_classes (org_id, code, name)
    values (v_org, btrim(p_code), btrim(p_name))
    on conflict (org_id, code) do nothing returning id into v_id;
  if v_id is null then
    raise exception 'labour class code changed' using errcode = '40001';
  end if;
  return v_id;
end $$;
revoke all on function public.create_labour_class_if_absent(text, text) from public, anon;
grant execute on function public.create_labour_class_if_absent(text, text) to authenticated;

create function public.rename_labour_class_if_current(p_id uuid, p_expected_name text,
  p_expected_archived_at timestamptz, p_name text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid;
  v_row public.labour_cost_classes%rowtype;
begin
  perform public.assert_not_light();
  v_org := public.labour_class_conditional_gate();
  perform public.assert_is_active_member();
  select * into v_row from public.labour_cost_classes where id = p_id and org_id = v_org for update;
  if not found or v_row.name is distinct from p_expected_name
    or v_row.archived_at is distinct from p_expected_archived_at then
    raise exception 'labour class changed' using errcode = '40001';
  end if;
  update public.labour_cost_classes set name = btrim(p_name) where id = p_id and org_id = v_org;
end $$;
revoke all on function public.rename_labour_class_if_current(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.rename_labour_class_if_current(uuid, text, timestamptz, text) to authenticated;

create function public.set_labour_class_archived_if_current(p_id uuid, p_expected_name text,
  p_expected_archived_at timestamptz, p_archived boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid;
  v_row public.labour_cost_classes%rowtype;
begin
  perform public.assert_not_light();
  v_org := public.labour_class_conditional_gate();
  perform public.assert_is_active_member();
  if p_archived is null then raise exception 'archived is required' using errcode = '22023'; end if;
  select * into v_row from public.labour_cost_classes where id = p_id and org_id = v_org for update;
  if not found or v_row.name is distinct from p_expected_name
    or v_row.archived_at is distinct from p_expected_archived_at then
    raise exception 'labour class changed' using errcode = '40001';
  end if;
  update public.labour_cost_classes set archived_at = case when p_archived then now() else null end
    where id = p_id and org_id = v_org;
end $$;
revoke all on function public.set_labour_class_archived_if_current(uuid, text, timestamptz, boolean) from public, anon;
grant execute on function public.set_labour_class_archived_if_current(uuid, text, timestamptz, boolean) to authenticated;
