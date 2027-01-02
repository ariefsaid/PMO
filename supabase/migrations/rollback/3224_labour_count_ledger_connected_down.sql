-- Reverse of 3224_labour_count_ledger_connected.sql. Counting that was turned off stays off. Stored notifications keep their English title.
drop trigger external_org_bindings_labour_count on public.external_org_bindings;

CREATE OR REPLACE FUNCTION public.notifications_message_template_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_budget_owner name; v_leave_owner name;
  v_expiry_owner name;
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
  else
    new.message_key := 'literal'; new.message_params := jsonb_build_object('body', new.body);
  end if;
  return new;
end; $function$;

drop function public.labour_count_ledger_connected();
