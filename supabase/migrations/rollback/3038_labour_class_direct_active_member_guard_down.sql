-- Restore the 3030 body only while the 3038 replacement is still in place.
do $guard$
declare
  v_oid regprocedure := to_regprocedure('public.create_labour_class_if_absent(text,text)');
begin
  if v_oid is null or not exists (
    select 1 from pg_proc
     where oid = v_oid and prosecdef and md5(prosrc) = '43811edaf2e5a1801a598866aa0f72b1'
  ) then
    raise exception '3038 rollback refused: create_labour_class_if_absent is missing or changed';
  end if;
end;
$guard$;

create or replace function public.create_labour_class_if_absent(p_code text, p_name text) returns uuid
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
