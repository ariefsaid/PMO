-- Compare the complete observed category before changing its money routing.
-- The table lock serializes with all existing SQL writers, including inserts into an empty category.
create function public.write_budget_account_map_if_unchanged(
  p_category public.budget_category, p_expected jsonb, p_action text,
  p_id uuid, p_account text, p_push boolean
) returns void
language plpgsql security invoker set search_path = public, pg_temp
as $function$
declare
  v_org uuid := public.auth_org_id();
  v_actual jsonb;
begin
  -- Check before the table lock: a non-admin must not block another organisation's writers.
  if v_org is null or not coalesce(public.is_active_member(), false)
     or public.auth_role() is distinct from 'Admin' then
    raise exception 'not authorized to write budget account mapping' using errcode = '42501';
  end if;
  -- A transaction snapshot fixed before the lock could hide a committed phantom.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'budget account mapping requires read committed' using errcode = '40001';
  end if;
  lock table public.budget_category_account_map in share row exclusive mode;
  select coalesce(jsonb_agg(jsonb_build_array(m.id, m.erp_account, m.is_push_target) order by m.id), '[]'::jsonb)
    into v_actual from public.budget_category_account_map m
   where m.org_id = v_org and m.category = p_category;
  if p_expected is distinct from v_actual then
    raise exception 'budget account mapping changed' using errcode = '40001';
  end if;

  if p_action = 'create' and p_id is null and p_account is not null and p_push is not null then
    insert into public.budget_category_account_map (category, erp_account, is_push_target, updated_by)
      values (p_category, p_account, p_push, auth.uid());
  elsif p_action = 'rename' and p_id is not null and p_account is not null and p_push is null then
    update public.budget_category_account_map set erp_account = p_account, updated_by = auth.uid(), updated_at = now()
     where org_id = v_org and category = p_category and id = p_id;
    if not found then raise exception 'budget account mapping not found' using errcode = 'P0002'; end if;
  elsif p_action = 'remove' and p_id is not null and p_account is null and p_push is null then
    delete from public.budget_category_account_map where org_id = v_org and category = p_category and id = p_id;
    if not found then raise exception 'budget account mapping not found' using errcode = 'P0002'; end if;
  elsif p_action = 'push' and p_id is not null and p_account is null and p_push is null then
    if not exists (select 1 from public.budget_category_account_map where org_id = v_org and category = p_category and id = p_id) then
      raise exception 'budget account mapping not found' using errcode = 'P0002';
    end if;
    perform public.set_budget_push_account(p_id);
  else
    raise exception 'invalid budget account mapping operation' using errcode = '22023';
  end if;
end;
$function$;
revoke all on function public.write_budget_account_map_if_unchanged(public.budget_category,jsonb,text,uuid,text,boolean) from public, anon;
grant execute on function public.write_budget_account_map_if_unchanged(public.budget_category,jsonb,text,uuid,text,boolean) to authenticated;
