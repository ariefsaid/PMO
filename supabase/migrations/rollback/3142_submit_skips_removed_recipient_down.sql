-- Rollback of 3142: the 2047 body.
CREATE OR REPLACE FUNCTION public.notify_workflow_user(p_org uuid, p_owner uuid, p_title text, p_body text, p_severity text, p_entity_type text, p_entity_id uuid, p_label text, p_email_event text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_event text := coalesce(p_email_event, public.notification_email_event(p_title, p_entity_type));
begin
  -- Same org as the record AND an active member; never the acting user.
  if p_owner is null or p_owner is not distinct from auth.uid() then return; end if;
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
  insert into public.notifications (org_id, owner_id, severity, title, body, metadata)
  values (p_org, p_owner, p_severity, p_title, nullif(p_body, ''),
          jsonb_build_object('entity', jsonb_build_object('type', p_entity_type, 'id', p_entity_id, 'label', p_label))
          || case when v_event is null then '{}'::jsonb else jsonb_build_object('email_event', v_event) end);
end; $function$
;
