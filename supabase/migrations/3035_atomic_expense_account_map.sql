-- The receipt is the audit event itself. UUIDs are global within this operation type.
create unique index audit_expense_map_operation_3035_idx
  on public.audit_events ((detail->>'operation_id'))
  where action = 'integration.expense_account_map.atomic';

create function public.resolve_expense_account_map_operation(
  p_org_id uuid, p_actor_id uuid, p_operation_id uuid, p_account_key text,
  p_expected_account text, p_new_account text
) returns text language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_event public.audit_events%rowtype;
  v_detail jsonb;
begin
  if p_org_id is null or p_actor_id is null or p_operation_id is null or p_account_key is null
     or p_account_key not in ('employee_payable', 'employee_advance', 'project_direct_cost', 'Travel', 'Accommodation', 'Meals', 'Local transport', 'Other')
     or (p_expected_account is not null and (btrim(p_expected_account) = '' or length(p_expected_account) > 140))
     or (p_new_account is not null and (btrim(p_new_account) = '' or length(p_new_account) > 140))
     or (p_expected_account is null and p_new_account is null) then
    raise exception 'invalid expense account request' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = p_actor_id and org_id = p_org_id
    and role = 'Admin' and status = 'active' for share;
  if not found then
    raise exception 'active organisation Admin required' using errcode = '42501';
  end if;
  -- Wait for an in-flight identical operation before deciding whether a receipt exists.
  perform pg_advisory_xact_lock(hashtextextended('expense-map-operation:' || p_operation_id::text, 0));
  select * into v_event from public.audit_events
    where action = 'integration.expense_account_map.atomic' and detail->>'operation_id' = p_operation_id::text;
  if not found then return 'unknown'; end if;
  v_detail := jsonb_build_object('operation_id', p_operation_id::text, 'key', p_account_key,
    'expected_account', p_expected_account, 'account', p_new_account);
  if v_event.org_id is distinct from p_org_id or v_event.actor_id is distinct from p_actor_id
     or v_event.detail is distinct from v_detail then
    raise exception 'operation ID already used for another request' using errcode = '22023';
  end if;
  return 'committed';
end $$;

create function public.write_expense_account_map(
  p_org_id uuid, p_actor_id uuid, p_operation_id uuid, p_account_key text,
  p_expected_account text, p_new_account text
) returns text language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_rows integer;
begin
  if public.resolve_expense_account_map_operation(p_org_id, p_actor_id, p_operation_id,
       p_account_key, p_expected_account, p_new_account) = 'committed' then
    return 'committed';
  end if;
  if p_expected_account is null then
    insert into public.expense_account_map (org_id, account_key, erp_account, updated_by)
      values (p_org_id, p_account_key, p_new_account, p_actor_id)
      on conflict (org_id, account_key) do nothing;
  elsif p_new_account is null then
    delete from public.expense_account_map where org_id = p_org_id
      and account_key = p_account_key and erp_account = p_expected_account;
  else
    update public.expense_account_map set erp_account = p_new_account,
      updated_by = p_actor_id, updated_at = now()
      where org_id = p_org_id and account_key = p_account_key and erp_account = p_expected_account;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'expense-account-changed' using errcode = '40001';
  end if;
  perform public.log_audit('integration.expense_account_map.atomic', p_org_id, p_actor_id, null,
    jsonb_build_object('operation_id', p_operation_id::text, 'key', p_account_key,
      'expected_account', p_expected_account, 'account', p_new_account));
  return 'committed';
end $$;

revoke all on function public.resolve_expense_account_map_operation(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.write_expense_account_map(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.resolve_expense_account_map_operation(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.write_expense_account_map(uuid, uuid, uuid, text, text, text) to service_role;
