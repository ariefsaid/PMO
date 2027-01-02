-- 3224_labour_count_ledger_connected.sql — a new ledger connection turns labour in project cost off (ADR-0120, amendment).
--   The ledger holds the labour of an organisation that reads one, so labour would count twice. When an organisation starts to read a
--   ledger while labour counts, the trigger turns counting off, records count_auto_off without an actor, and tells each active Admin once.
--   It runs for a job without a signed-in user. Cost in money stays on. A later disconnection turns nothing on.
--   notifications_message_template_guard: adds labourCountAutoOff for the owner of this trigger only (the form of 3159).
--     English: "Labour is no longer counted in project cost". Indonesian: "Tenaga kerja tidak lagi dihitung dalam biaya proyek".
-- Proven by supabase/tests/3224_labour_count_ledger_connected.test.sql. Reverse: rollback/3224_labour_count_ledger_connected_down.sql.

create function public.labour_count_ledger_connected() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_before date;
begin
  if not public.org_has_erp_ledger(new.org_id) then return new; end if;
  perform public.labour_count_lock(new.org_id);
  select s.count_from into v_before from public.labour_cost_settings s where s.org_id = new.org_id and s.count_in_project_cost;
  if v_before is null then return new; end if;
  update public.labour_cost_settings
     set count_in_project_cost = false, count_from = null, updated_at = now(), updated_by = null where org_id = new.org_id;
  perform public.labour_record_change(new.org_id, null, 'count_auto_off', null, null, null,
                                      jsonb_build_object('previous_count_from', v_before, 'reason', 'ledger'));
  insert into public.notifications (org_id, owner_id, severity, title, message_key, message_params, metadata)
    select new.org_id, a.id, 'info', 'Labour is no longer counted in project cost', 'labourCountAutoOff', jsonb_build_object('count_from', v_before),
           jsonb_build_object('entity', jsonb_build_object('type', 'labour_cost_settings', 'id', new.org_id, 'label', 'Labour cost',
                                                           'path', '/administration/labour-cost?tab=settings'))
      -- the lock of 3142 waits for the removal of a member that is in progress
      from (select p.id from public.profiles p
             where p.org_id = new.org_id and p.role = 'Admin' and public.is_active_member(p.id) for key share) a;
  return new;
end $$;
revoke all on function public.labour_count_ledger_connected() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notifications_message_template_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_budget_owner name; v_leave_owner name;
  v_expiry_owner name;
  v_labour_owner name;
begin
  if tg_op = 'UPDATE' then
    if new.message_key is distinct from old.message_key or new.message_params is distinct from old.message_params then
      raise exception 'notification message is immutable' using errcode = '42501';
    end if;
    return new;
  end if;
  select pg_get_userbyid(p.proowner) into v_budget_owner
    from pg_catalog.pg_proc p where p.oid = 'public.archive_budget_version_with_cancel_intent(uuid,boolean,uuid)'::regprocedure;
  select pg_get_userbyid(p.proowner) into v_leave_owner
    from pg_catalog.pg_proc p where p.oid = 'public.leave_request_decide(uuid,text,text)'::regprocedure;
  select pg_get_userbyid(p.proowner) into v_expiry_owner
    from pg_catalog.pg_proc p where p.oid = 'public.run_document_expiry_warnings(date)'::regprocedure;
  select pg_get_userbyid(p.proowner) into v_labour_owner
    from pg_catalog.pg_proc p where p.oid = 'public.labour_count_ledger_connected()'::regprocedure;
  if current_user = v_budget_owner
     and new.metadata->>'action_required' = 'budget-archive-live-erp'
     and new.body = 'ERPNext may still be enforcing a budget for this project after this archive. Cancel the listed ERPNext Budget documents, or activate a new PMO budget.' then
    new.message_key := 'budgetArchiveWarning'; new.message_params := '{}'::jsonb;
  elsif current_user = 'service_role'
     and new.message_key in ('unassignedInvoice', 'budgetCancellationHeld', 'budgetRetryAuthorization', 'budgetPushFailed')
     and jsonb_typeof(new.message_params) = 'object' then
    null;
  elsif current_user = v_leave_owner
     and new.message_key in ('leaveApproved', 'leaveRejected', 'leaveRequestPending')
     and jsonb_typeof(new.message_params) = 'object' then
    null;
  elsif current_user = v_expiry_owner
     and new.message_key = 'documentExpiryWarning'
     and jsonb_typeof(new.message_params) = 'object' then
    null;
  elsif current_user = v_labour_owner
     and new.message_key = 'labourCountAutoOff'
     and jsonb_typeof(new.message_params) = 'object' then
    null;
  else
    new.message_key := 'literal'; new.message_params := jsonb_build_object('body', new.body);
  end if;
  return new;
end; $function$;

create trigger external_org_bindings_labour_count after insert or update of status, external_tier, activated_at, config on public.external_org_bindings
  for each row execute function public.labour_count_ledger_connected();
