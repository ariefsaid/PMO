-- 3159_document_expiry_warning_language.sql — #3850: an expiry warning is stored as a template key with its values, so the app shows
-- it in the reader's language. The warnings of one run are read soonest expiry first. The stored English title and text stay: the
-- email uses them. Recipients, severity, email event, record link and grants are unchanged. Stored warnings are not rewritten.
-- Reverse: rollback/3159_document_expiry_warning_language_down.sql

-- drops: run_document_expiry_warnings(date) | "insert into public.notifications (org_id, owner_id, severity, title, body, metadata)" | the same insert, with the template and the order time added
-- drops: run_document_expiry_warnings(date) | "values (d.org_id, r.id, v_sev, v_title, v_body," | the same values, with the template and the order time added
-- drops: run_document_expiry_warnings(date) | "perform public.notify_workflow_user(d.org_id, r.id, v_title, v_body, v_sev, 'expiry_document', d.id," | it cannot carry a template; the insert below keeps its recipient checks and its lock
-- drops: run_document_expiry_warnings(date) | "v_subject || ' — ' || d.type_name, 'document_expiry');" | the end of that call; the insert below stores the same label and email event
CREATE OR REPLACE FUNCTION public.run_document_expiry_warnings(p_today date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  d record; r record; v_sent integer := 0; v_thr integer; v_left integer; v_today date;
  v_subject text; v_inserted integer; v_plain boolean; v_title text; v_body text; v_sev text;
  v_params jsonb; v_at timestamptz;
begin
  for d in
    select x.*, t.name as type_name, t.notify_roles, t.notify_person, t.is_medical as t_medical, o.document_warning_days as days,
           o.default_timezone as tz, pe.name as person_name, pe.manager_id, pe.profile_id as person_profile_id, a.name as asset_name
      from public.expiry_documents x
      join public.document_types t on t.id = x.type_id
      join public.organizations o on o.id = x.org_id
      left join public.people pe on pe.id = x.person_id
      left join public.equipment_assets a on a.id = x.asset_id
     where x.archived_at is null and (pe.id is null or pe.archived_at is null) and (a.id is null or a.archived_at is null)
  loop
    v_today := coalesce(p_today, (now() at time zone coalesce(d.tz, 'UTC'))::date);
    v_left := d.expires_on - v_today;
    continue when v_left < 0;
    select min(z) into v_thr from unnest(d.days) z where z >= v_left;
    continue when v_thr is null;
    v_subject := coalesce(d.person_name, d.asset_name);
    for r in
      select distinct p.id from public.profiles p
       where p.org_id = d.org_id and public.is_active_member(p.id)
         and ((not d.t_medical and (p.id = d.manager_id or p.role::text = any (d.notify_roles)
                    or (d.notify_person and p.id = d.person_profile_id)))
              or (d.t_medical and p.id is distinct from d.person_profile_id -- mut:sr_medical_worker
                  and (p.id = d.manager_id or public.may_see_medical_documents(p.id))))
    loop
      insert into public.document_expiry_notices (document_id, expires_on, threshold, recipient_id, org_id)
        values (d.id, d.expires_on, v_thr, r.id, d.org_id) on conflict do nothing;
      get diagnostics v_inserted = row_count;
      continue when v_inserted = 0;
      -- A manager without the medical right is told who, which type and when, and nothing that opens the document.
      v_plain := d.t_medical and r.id is distinct from d.person_profile_id and not public.may_see_medical_documents(r.id);  -- mut:rr_medical_plain
      v_title := d.type_name || ' expires in ' || v_left || (case when v_left = 1 then ' day' else ' days' end);
      v_body := v_subject || ' — ' || d.type_name || ' expires ' || to_char(d.expires_on, 'FMDD Mon YYYY') || '.';
      v_sev := case when v_thr <= 7 then 'critical' when v_thr <= 14 then 'warning' else 'info' end;
      v_params := jsonb_build_object('subject', v_subject, 'type', d.type_name, 'expires_on', d.expires_on);
      -- The inbox reads the newest row first. Rows of one run share one time, so the days left set their order: soonest expiry first.
      v_at := now() - v_left * interval '1 microsecond';
      if d.t_medical then -- mut:medical_owner_email
        -- Every medical recipient already has a primary notice: email it once to its owner.
        -- Managers without the medical right retain the plain notice without a document link.
        insert into public.notifications (org_id, owner_id, severity, title, body, message_key, message_params, created_at, metadata)
        values (d.org_id, r.id, v_sev, v_title, v_body, 'documentExpiryWarning', v_params, v_at,
                jsonb_build_object('entity', jsonb_build_object('type', case when v_plain then null else 'expiry_document' end, 'id', case when v_plain then null else d.id end, 'label', v_subject || ' — ' || d.type_name),
                                   'email_event', 'document_expiry',
                                   'email_owner_only', true));                                               -- mut:rr_plain_marker
      else
        -- The recipient checks of notify_workflow_user, which cannot carry a template: never the acting user, an active member
        -- of the organisation, and the lock of 3142 that waits for a removal in progress.
        perform 1 from public.profiles p
          where p.id = r.id and p.org_id = d.org_id and public.is_active_member(p.id) and p.id is distinct from (select auth.uid())
          for key share;
        if found then
          insert into public.notifications (org_id, owner_id, severity, title, body, message_key, message_params, created_at, metadata)
          values (d.org_id, r.id, v_sev, v_title, v_body, 'documentExpiryWarning', v_params, v_at,
                  jsonb_build_object('entity', jsonb_build_object('type', 'expiry_document', 'id', d.id, 'label', v_subject || ' — ' || d.type_name),
                                     'email_event', 'document_expiry'));
        end if;
      end if;
      v_sent := v_sent + 1;
    end loop;
  end loop;
  insert into public.ops_job_heartbeats (job_name, last_run_at, last_detail)
    values ('document-expiry-warnings', now(), jsonb_build_object('sent', v_sent))
    on conflict (job_name) do update set last_run_at = excluded.last_run_at, last_detail = excluded.last_detail;
  return v_sent;
end $$;

-- notifications_message_template_guard adds documentExpiryWarning for the owner of the warning run only.
CREATE OR REPLACE FUNCTION public.notifications_message_template_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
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
end; $$;
