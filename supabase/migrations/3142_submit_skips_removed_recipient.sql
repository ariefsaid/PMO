-- 3142 (#2490): a submit for approval goes through when a member who would be told is removed at that same moment.
-- notify_workflow_user read the profile and then inserted the notice. A removal stored between the two made the insert fail its foreign key,
-- and that refused the whole submit. The function now locks the profile first, and skips a recipient whose profile is gone.
-- The body is the newest definition, from 2047_document_category_hidden_job_roles.sql, with that one step added.
-- One comparison is written in the form that check:slow-sql requires. It gives the same answer.
-- The insert already took this same lock, so no other work waits longer. Any other error of the insert still refuses the submit.
-- The signature stays, so the grants stay: no client role may call the function. No policy changes.
-- Test: supabase/tests/3142_submit_skips_removed_recipient.test.sql. Rollback: rollback/3142_submit_skips_removed_recipient_down.sql.
-- drops: notify_workflow_user(uuid,uuid,text,text,text,text,uuid,text,text) | "if p_owner is null or p_owner is not distinct from auth.uid() then return; end if;" | the same comparison, written as check:slow-sql requires
CREATE OR REPLACE FUNCTION public.notify_workflow_user(p_org uuid, p_owner uuid, p_title text, p_body text, p_severity text, p_entity_type text, p_entity_id uuid, p_label text, p_email_event text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_event text := coalesce(p_email_event, public.notification_email_event(p_title, p_entity_type));
begin
  -- Same org as the record AND an active member; never the acting user.
  if p_owner is null or p_owner is not distinct from (select auth.uid()) then return; end if;
  if not exists (select 1 from public.profiles p where p.id = p_owner and p.org_id = p_org) then return; end if;
  if not public.is_active_member(p_owner) then return; end if;
  -- #2579: a notification that names a register document goes only to a recipient whose role may view its category
  if p_entity_type = 'project_document' and not exists (
       select 1 from public.project_documents d
         join public.profiles pr on pr.id = p_owner
         join public.document_category_roles r on r.category_id = d.category_id and r.org_id = d.org_id and r.role = pr.role
         join public.document_categories c on c.id = d.category_id
        where d.id = p_entity_id and d.org_id = p_org
          and not coalesce(pr.built_in_role = any (c.hidden_job_roles), false)) then return;
  end if;
  -- 3142: take the lock that the foreign key check takes. It waits for a removal in progress, and finds no row once that is stored.
  perform 1 from public.profiles p where p.id = p_owner and p.org_id = p_org for key share;                                  -- mut:gone_recipient
  if not found then return; end if;
  insert into public.notifications (org_id, owner_id, severity, title, body, metadata)
  values (p_org, p_owner, p_severity, p_title, nullif(p_body, ''),
          jsonb_build_object('entity', jsonb_build_object('type', p_entity_type, 'id', p_entity_id, 'label', p_label))
          || case when v_event is null then '{}'::jsonb else jsonb_build_object('email_event', v_event) end);
end; $function$
;
