-- Keep the canonical active-member guard directly in the authenticated labour-class writer.
-- Restates the 3030 body with one added gate before its helper; behavior and grants are unchanged.
-- Rollback: supabase/migrations/rollback/3038_labour_class_direct_active_member_guard_down.sql
create or replace function public.create_labour_class_if_absent(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.labour_class_conditional_gate();
  insert into public.labour_cost_classes (org_id, code, name)
    values (v_org, btrim(p_code), btrim(p_name))
    on conflict (org_id, code) do nothing returning id into v_id;
  if v_id is null then
    raise exception 'labour class code changed' using errcode = '40001';
  end if;
  return v_id;
end $$;
