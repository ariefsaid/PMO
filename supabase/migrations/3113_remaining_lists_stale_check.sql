-- 3113 (#3797): the remaining saved lists refuse an older copy. Each function deletes the saved rows and writes the list it receives, so a
-- person who opened the list before a colleague saved erased the colleague's lines. The screen now sends what it opened, and the function
-- refuses with SAV_CHANGED when the saved list differs. A caller that sends nothing keeps the earlier behaviour (OD-SAV-1).
-- Only the last parameter and the marked check (and, where no lock existed, one advisory lock) are new. Who may save does not change:
-- every role and membership check stays before the new check. Each old form is dropped, so a call without the new parameter is never ambiguous.
-- The budget distribution read also returns the plan's updated_at, the version the screen sends back.
-- Tests: 3113_remaining_lists_stale_check.test.sql. Rollback: rollback/3113_remaining_lists_stale_check_down.sql.

drop function public.mrq_set_chain(jsonb);
create or replace function public.mrq_set_chain(p_steps jsonb, p_expected_step_ids uuid[] default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_uid uuid := auth.uid(); e jsonb; n integer := 0; v_role public.user_role; v_job_role text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if public.auth_role() is distinct from 'Admin' then
    raise exception 'MRQ_ADMIN_ONLY: only an Admin can change the approval chain' using errcode = '42501'; end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 10 then
    raise exception 'MRQ_INVALID: a chain has 0 to 10 steps' using errcode = 'P0001'; end if;
  -- 3113: one chain per organisation. Serialise the replacements, then the steps the person opened must still be the chain.
  -- Every save writes new step ids, so the ids are the version; an opened chain with no steps is [] and is checked too.
  perform pg_advisory_xact_lock(hashtextextended('mrq_chain:' || v_org::text, 0));
  if p_expected_step_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_step_ids) as x(opened_id)), '{}'::uuid[])
     is distinct from coalesce((select array_agg(s.id order by s.id) from public.approval_chain_steps s where s.org_id = v_org), '{}'::uuid[]) then
    raise exception 'SAV_CHANGED: the approval chain changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:approval_chain_stale
  delete from public.approval_chain_steps where org_id = v_org;
  for e in select x from jsonb_array_elements(p_steps) as x loop
    n := n + 1;
    v_job_role := nullif(btrim(coalesce(e->>'job_role', '')), '');
    if v_job_role is not null then
      if not public.org_built_in_roles_enabled(v_org) then                                             -- mut:job_role_setting
        raise exception 'MRQ_JOB_ROLE_OFF: turn on built-in roles before a step can name a job role' using errcode = 'P0001'; end if;
      v_role := public.built_in_role_base(v_job_role);                                                  -- the level follows the job role
      if v_role is null then
        raise exception 'MRQ_JOB_ROLE_UNKNOWN: step % names a job role that does not exist', n using errcode = 'P0001'; end if;
    else
    begin v_role := (e->>'role')::public.user_role;
    exception when others then v_role := null; end;
    end if;
    if v_role is null then raise exception 'MRQ_INVALID: step % names an unknown role', n using errcode = 'P0001'; end if;
    if nullif(btrim(e->>'label'), '') is null or length(btrim(e->>'label')) > 80 then
      raise exception 'MRQ_INVALID: step % needs a label (1 to 80 characters)', n using errcode = 'P0001'; end if;
    insert into public.approval_chain_steps (org_id, position, role, job_role, label, only_over_plan)
    values (v_org, n, v_role, v_job_role, btrim(e->>'label'), coalesce((e->>'only_over_plan')::boolean, false));
  end loop;
  perform public.log_audit('material_request.chain_set', v_org, v_uid, null, jsonb_build_object('steps', p_steps));
end $$;
revoke all on function public.mrq_set_chain(jsonb, uuid[]) from public, anon;
grant execute on function public.mrq_set_chain(jsonb, uuid[]) to authenticated, service_role;

drop function public.save_billing_step_template(uuid, text, jsonb);
CREATE OR REPLACE FUNCTION public.save_billing_step_template(p_template uuid, p_name text, p_steps jsonb, p_expected_step_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_org   uuid      := public.auth_org_id();
  v_role  user_role := public.auth_role();
  v_id    uuid      := p_template;
  v_name  text      := btrim(coalesce(p_name, ''));
  v_stage jsonb; v_doc jsonb; v_pos int := 0; v_dpos int; v_sid uuid; v_days numeric; v_owner user_role;
  v_old_marks jsonb := '{}'::jsonb; v_seen jsonb := '{}'::jsonb;
  v_source text; v_old_mark boolean; v_mark boolean;
begin
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can save a billing step template' using errcode = '42501';
  end if;
  if v_name = '' or length(v_name) > 120 then
    raise exception 'a template needs a name of up to 120 characters' using errcode = '23514', detail = 'template-name-invalid';
  end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 20 then
    raise exception 'a template is a list of at most 20 steps' using errcode = '22023', detail = 'stages-shape';
  end if;
  if (select count(*) from jsonb_array_elements(p_steps) x
       where jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'invoice_step') = 'boolean' and (x ->> 'invoice_step')::boolean) > 1 then
    raise exception 'only one step can be the invoice step' using errcode = '23514', detail = 'invoice-step-repeated';
  end if;
  if v_id is null then
    insert into public.billing_step_templates (org_id, name, created_by) values (v_org, v_name, auth.uid()) returning id into v_id;
  else
    perform 1 from public.billing_step_templates t where t.id = v_id and t.org_id = v_org and t.archived_at is null for update;
    if not found then raise exception 'template not found' using errcode = 'P0002', detail = 'template-not-found'; end if;
    -- 3113: the steps the person opened must still be the template's steps. Every save writes new step ids, so the ids are the version.
    if p_expected_step_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_step_ids) as x(opened_id)), '{}'::uuid[])
       is distinct from coalesce((select array_agg(s.id order by s.id) from public.billing_step_template_steps s where s.template_id = v_id and s.org_id = v_org), '{}'::uuid[]) then
      raise exception 'SAV_CHANGED: this template changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:billing_step_template_stale
    select coalesce(jsonb_object_agg(s.id::text, s.claim_evidence_enabled), '{}'::jsonb) into v_old_marks
      from public.billing_step_template_steps s where s.template_id = v_id and s.org_id = v_org;
    if v_role <> 'Admin'
       and exists (select 1 from jsonb_each_text(v_old_marks) m where m.value = 'true')
       and not exists (select 1 from jsonb_array_elements(p_steps) x where x ? 'template_step_id') then
      raise exception 'WBS_EVIDENCE_MARK: reopen the template before editing its marked steps' using errcode = '42501';
    end if;
    -- A designation belongs to the named step and its document requirements, not
    -- merely to a caller-supplied UUID. Finance may reorder it, but may not
    -- remove it or change what that designation means.
    if v_role <> 'Admin' and exists (
      select 1 from public.billing_step_template_steps marked
       where marked.template_id = v_id and marked.org_id = v_org and marked.claim_evidence_enabled
         and not exists (
           select 1 from jsonb_array_elements(p_steps) candidate
            where candidate ->> 'template_step_id' = marked.id::text
              and btrim(coalesce(candidate ->> 'name', '')) = marked.name
              and (select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'required', d.required) order by d.position), '[]'::jsonb)
                     from public.billing_step_template_documents d where d.step_id = marked.id)
                  = (select coalesce(jsonb_agg(jsonb_build_object('name', btrim(coalesce(doc ->> 'name', '')),
                            'required', coalesce((doc ->> 'required')::boolean, true)) order by ord), '[]'::jsonb)
                       from jsonb_array_elements(case when jsonb_typeof(candidate -> 'documents') = 'array'
                          then candidate -> 'documents' else '[]'::jsonb end) with ordinality as docs(doc, ord))
         )
    ) then
      raise exception 'WBS_EVIDENCE_MARK: only an Admin can remove or repurpose a designated step' using errcode = '42501';
    end if;
    update public.billing_step_templates set name = v_name where id = v_id;
    delete from public.billing_step_template_steps where template_id = v_id;
  end if;
  for v_stage in select x from jsonb_array_elements(p_steps) x loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_stage) <> 'object' or coalesce(btrim(v_stage ->> 'name'), '') = '' then
      raise exception 'every step needs a name' using errcode = '23514', detail = 'stage-name-missing';
    end if;
    v_days := null;
    if v_stage ? 'target_days' and jsonb_typeof(v_stage -> 'target_days') <> 'null' then
      if jsonb_typeof(v_stage -> 'target_days') <> 'number' then
        raise exception 'a step target is a whole number of days, 1 to 365' using errcode = '23514', detail = 'stage-target-invalid';
      end if;
      v_days := (v_stage ->> 'target_days')::numeric;
      if v_days <> trunc(v_days) or v_days < 1 or v_days > 365 then
        raise exception 'a step target is a whole number of days, 1 to 365' using errcode = '23514', detail = 'stage-target-invalid';
      end if;
    end if;
    v_owner := nullif(btrim(coalesce(v_stage ->> 'owner_role', '')), '')::user_role;
    v_source := nullif(v_stage ->> 'template_step_id', '');
    if v_source is not null and (not (v_old_marks ? v_source) or v_seen ? v_source) then
      raise exception 'WBS_EVIDENCE_MARK: template step is invalid or repeated' using errcode = '23514';
    end if;
    if v_source is not null then v_seen := v_seen || jsonb_build_object(v_source, true); end if;
    v_old_mark := coalesce((v_old_marks ->> v_source)::boolean, false);
    if v_stage ? 'claim_evidence_enabled' and jsonb_typeof(v_stage -> 'claim_evidence_enabled') <> 'boolean' then
      raise exception 'WBS_EVIDENCE_MARK: choose on or off' using errcode = '22023';
    end if;
    v_mark := coalesce((v_stage ->> 'claim_evidence_enabled')::boolean, v_old_mark);
    if v_role <> 'Admin' and v_mark is distinct from v_old_mark then
      raise exception 'WBS_EVIDENCE_MARK: only an Admin can choose which step documents count as claim evidence' using errcode = '42501';
    end if;
    insert into public.billing_step_template_steps (org_id, template_id, position, name, owner_role, target_days, client_side, optional, claim_evidence_enabled, invoice_step)
    values (v_org, v_id, v_pos, btrim(v_stage ->> 'name'), v_owner, v_days::smallint,
            coalesce((v_stage ->> 'client_side')::boolean, false), coalesce((v_stage ->> 'optional')::boolean, false), v_mark,
            coalesce((v_stage ->> 'invoice_step')::boolean, false))
    returning id into v_sid;
    v_dpos := 0;
    if jsonb_typeof(v_stage -> 'documents') = 'array' then
      if jsonb_array_length(v_stage -> 'documents') > 20 then
        raise exception 'a step lists at most 20 documents' using errcode = '22023', detail = 'stages-shape';
      end if;
      for v_doc in select x from jsonb_array_elements(v_stage -> 'documents') x loop
        v_dpos := v_dpos + 1;
        if jsonb_typeof(v_doc) <> 'object' or coalesce(btrim(v_doc ->> 'name'), '') = '' then
          raise exception 'every checklist document needs a name' using errcode = '23514', detail = 'document-name-missing';
        end if;
        insert into public.billing_step_template_documents (org_id, step_id, position, name, required)
        values (v_org, v_sid, v_dpos, btrim(v_doc ->> 'name'), coalesce((v_doc ->> 'required')::boolean, true));
      end loop;
    end if;
  end loop;
  perform public.log_audit('billing_step_template.save', v_org, auth.uid(), v_id, jsonb_build_object('steps', v_pos));
  return v_id;
end; $function$;
revoke all on function public.save_billing_step_template(uuid, text, jsonb, uuid[]) from public, anon;
grant execute on function public.save_billing_step_template(uuid, text, jsonb, uuid[]) to authenticated, service_role;

drop function public.set_billing_stage_template(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.set_billing_stage_template(p_project uuid, p_stages jsonb, p_expected_stage_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_org   uuid      := public.auth_org_id();
  v_role  user_role := public.auth_role();
  v_stage jsonb;
  v_doc   jsonb;
  v_pos   int := 0;
  v_dpos  int;
  v_tid   uuid;
  v_days  numeric;
  v_owner user_role;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set a project''s billing stages' using errcode = '42501';
  end if;
  perform 1 from public.projects p where p.id = p_project and p.org_id = v_org for update;
  if not found then raise exception 'project not found' using errcode = 'P0002'; end if;
  if p_stages is null or jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) > 20 then
    raise exception 'the billing stages are a list of at most 20 stages' using errcode = '22023', detail = 'stages-shape';
  end if;

  if (select count(*) from jsonb_array_elements(p_stages) x
       where jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'invoice_step') = 'boolean' and (x ->> 'invoice_step')::boolean) > 1 then
    raise exception 'only one step can be the invoice step' using errcode = '23514', detail = 'invoice-step-repeated';
  end if;
  -- 3113: the stages the person opened must still be the project's stages (the project row is locked above). Every save writes new stage ids.
  if p_expected_stage_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_stage_ids) as x(opened_id)), '{}'::uuid[])
     is distinct from coalesce((select array_agg(s.id order by s.id) from public.billing_stage_templates s where s.project_id = p_project), '{}'::uuid[]) then
    raise exception 'SAV_CHANGED: the billing stages changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:billing_stage_stale
  delete from public.billing_stage_templates t where t.project_id = p_project;
  for v_stage in select x from jsonb_array_elements(p_stages) x loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_stage) <> 'object' or coalesce(btrim(v_stage ->> 'name'), '') = '' then
      raise exception 'every billing stage needs a name' using errcode = '23514', detail = 'stage-name-missing';
    end if;
    v_days := null;
    if v_stage ? 'target_days' and jsonb_typeof(v_stage -> 'target_days') <> 'null' then
      if jsonb_typeof(v_stage -> 'target_days') <> 'number' then
        raise exception 'a stage target is a whole number of days, 1 to 365' using errcode = '23514', detail = 'stage-target-invalid';
      end if;
      v_days := (v_stage ->> 'target_days')::numeric;
      if v_days <> trunc(v_days) or v_days < 1 or v_days > 365 then
        raise exception 'a stage target is a whole number of days, 1 to 365' using errcode = '23514', detail = 'stage-target-invalid';
      end if;
    end if;
    v_owner := nullif(btrim(coalesce(v_stage ->> 'owner_role', '')), '')::user_role;  -- 22P02 for a role that does not exist
    insert into public.billing_stage_templates (org_id, project_id, position, name, client_side, target_days, optional, owner_role, invoice_step)
    values (v_org, p_project, v_pos, btrim(v_stage ->> 'name'), coalesce((v_stage ->> 'client_side')::boolean, false),
            v_days::smallint, coalesce((v_stage ->> 'optional')::boolean, false), v_owner, coalesce((v_stage ->> 'invoice_step')::boolean, false))
    returning id into v_tid;
    v_dpos := 0;
    if jsonb_typeof(v_stage -> 'documents') = 'array' then
      if jsonb_array_length(v_stage -> 'documents') > 20 then
        raise exception 'a billing stage lists at most 20 documents' using errcode = '22023', detail = 'stages-shape';
      end if;
      for v_doc in select x from jsonb_array_elements(v_stage -> 'documents') x loop
        v_dpos := v_dpos + 1;
        if jsonb_typeof(v_doc) <> 'object' or coalesce(btrim(v_doc ->> 'name'), '') = '' then
          raise exception 'every checklist document needs a name' using errcode = '23514', detail = 'document-name-missing';
        end if;
        insert into public.billing_stage_template_documents (org_id, template_id, position, name, required)
        values (v_org, v_tid, v_dpos, btrim(v_doc ->> 'name'), coalesce((v_doc ->> 'required')::boolean, true));
      end loop;
    end if;
  end loop;

  perform public.log_audit('billing_stage_template.set', v_org, auth.uid(), p_project, jsonb_build_object('stages', v_pos));
  return v_pos;
end; $function$;
revoke all on function public.set_billing_stage_template(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.set_billing_stage_template(uuid, jsonb, uuid[]) to authenticated, service_role;

drop function public.set_project_billing_terms(uuid, jsonb, integer, integer, numeric);
create or replace function public.set_project_billing_terms(p_project uuid, p_stages jsonb, p_day integer, p_warn_days integer, p_pct numeric, p_expected_stage_ids uuid[] default null)
  returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_role user_role := public.auth_role();
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  perform public.assert_is_active_member();
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set billing terms' using errcode = '42501';
  end if;
  perform 1 from public.projects p where p.id = p_project and p.org_id = v_org for update;
  if not found then raise exception 'project not found' using errcode = 'P0002'; end if;
  perform public.set_billing_stage_template(p_project, p_stages, p_expected_stage_ids);
  perform public.set_project_invoice_deadline(p_project, p_day, p_warn_days);
  perform public.set_project_retention(p_project, p_pct);
end; $$;
revoke all on function public.set_project_billing_terms(uuid, jsonb, integer, integer, numeric, uuid[]) from public, anon;
grant execute on function public.set_project_billing_terms(uuid, jsonb, integer, integer, numeric, uuid[]) to authenticated, service_role;

drop function public.set_closeout_checklist(jsonb);
create or replace function public.set_closeout_checklist(p_items jsonb, p_expected_item_ids uuid[] default null) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org  uuid      := public.auth_org_id();
  v_role user_role := public.auth_role();
  v_item jsonb;
  v_pos  int := 0;
  v_days text;
  v_owner text;
  v_dep  text;
  v_dep_pos smallint;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if v_role is null or v_role <> 'Admin' then
    raise exception 'only an Admin can set the organisation''s close-out checklist' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception 'the close-out checklist is a list of at most 20 items' using errcode = '22023', detail = 'items-shape';
  end if;
  -- One list per organisation: serialise concurrent replacements on the organisation row.
  perform 1 from public.organizations o where o.id = v_org for update;
  -- 3113: the items the person opened must still be the list (the organisation row is locked above). Every save writes new item ids.
  if p_expected_item_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_item_ids) as x(opened_id)), '{}'::uuid[])
     is distinct from coalesce((select array_agg(s.id order by s.id) from public.closeout_checklist_templates s where s.org_id = v_org), '{}'::uuid[]) then
    raise exception 'SAV_CHANGED: the close-out checklist changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:closeout_checklist_stale
  delete from public.closeout_checklist_templates t where t.org_id = v_org;
  for v_item in select x from jsonb_array_elements(p_items) x loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_item) <> 'object' or coalesce(btrim(v_item ->> 'name'), '') = '' or length(btrim(v_item ->> 'name')) > 120 then
      raise exception 'every close-out item needs a name of 1 to 120 characters' using errcode = '23514', detail = 'item-name-invalid';
    end if;
    v_days := nullif(btrim(v_item ->> 'target_days'), '');
    if v_days is not null and (v_days !~ '^[0-9]{1,3}$' or v_days::int not between 1 and 365) then
      raise exception 'COT_TARGET_DAYS: a target is a whole number of days from 1 to 365' using errcode = '23514', detail = 'item-target-invalid';
    end if;
    v_owner := nullif(btrim(coalesce(v_item ->> 'owner_job_role', '')), '');
    if v_owner is not null and public.built_in_role_base(v_owner) is null then
      raise exception 'COT_OWNER_ROLE: the owner is not a job role' using errcode = '23514', detail = 'item-owner-invalid';
    end if;
    -- #3143: an item waits at most on one earlier item; a later position would make the list wait in a circle.
    v_dep := nullif(btrim(coalesce(v_item ->> 'depends_on', '')), '');
    if v_dep is null then
      v_dep_pos := null;
    elsif v_dep !~ '^[0-9]{1,2}$' or v_dep::int < 1 or v_dep::int >= v_pos then
      raise exception 'an item can wait only for an earlier item in the list' using errcode = '23514', detail = 'item-depends-invalid';
    else
      v_dep_pos := v_dep::smallint;
    end if;
    insert into public.closeout_checklist_templates (org_id, position, name, required, target_days, owner_job_role, depends_on_position)
    values (v_org, v_pos, btrim(v_item ->> 'name'), coalesce((v_item ->> 'required')::boolean, true), v_days::smallint, v_owner, v_dep_pos);
  end loop;
  perform public.log_audit('closeout_checklist.set', v_org, auth.uid(), v_org, jsonb_build_object('items', v_pos));
  return v_pos;
end; $$;
revoke all on function public.set_closeout_checklist(jsonb, uuid[]) from public, anon;
grant execute on function public.set_closeout_checklist(jsonb, uuid[]) to authenticated, service_role;

drop function public.set_site_checkpoint_list(jsonb);
create or replace function public.set_site_checkpoint_list(p_items jsonb, p_expected_item_ids uuid[] default null) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org   uuid      := public.auth_org_id();
  v_role  user_role := public.auth_role();
  v_item  jsonb;
  v_pos   int := 0;
  v_starts int := 0;
  v_time  time;
  v_grace int;
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if v_role is null or v_role <> 'Admin' then
    raise exception 'only an Admin can set the checkpoint list' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 12 then
    raise exception 'the checkpoints are a list of at most 12' using errcode = '22023', detail = 'checkpoints-shape';
  end if;
  perform 1 from public.organizations o where o.id = v_org for update;
  -- 3113: the checkpoints the person opened must still be the list. Every save writes new ids.
  if p_expected_item_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_item_ids) as x(opened_id)), '{}'::uuid[])
     is distinct from coalesce((select array_agg(s.id order by s.id) from public.site_checkpoint_templates s where s.org_id = v_org), '{}'::uuid[]) then
    raise exception 'SAV_CHANGED: the checkpoint list changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:site_checkpoint_stale

  -- Validate everything before the first write, so a refused list leaves the old one in place.
  for v_item in select x from jsonb_array_elements(p_items) x loop
    if jsonb_typeof(v_item) <> 'object' or char_length(btrim(coalesce(v_item ->> 'name', ''))) not between 1 and 120 then
      raise exception 'every checkpoint needs a name of 1 to 120 characters' using errcode = '23514', detail = 'checkpoint-name-invalid';
    end if;
    begin
      v_time := (v_item ->> 'due_time')::time;
      v_grace := coalesce((v_item ->> 'grace_minutes')::int, 0);
      perform coalesce((v_item ->> 'marks_work_start')::boolean, false), coalesce((v_item ->> 'photo_required')::boolean, true);
    exception when others then
      raise exception 'every checkpoint needs a valid time, grace and flags' using errcode = '23514', detail = 'checkpoint-field-invalid';
    end;
    if v_time is null then
      raise exception 'every checkpoint needs a time' using errcode = '23514', detail = 'checkpoint-time-missing';
    end if;
    if v_grace not between 0 and 120 then
      raise exception 'grace is 0 to 120 minutes' using errcode = '23514', detail = 'checkpoint-grace-invalid';
    end if;
    if coalesce((v_item ->> 'marks_work_start')::boolean, false) then v_starts := v_starts + 1; end if;
  end loop;
  if v_starts > 1 then
    raise exception 'only one checkpoint can mark the start of work' using errcode = '23514', detail = 'checkpoint-work-start-duplicate';
  end if;

  delete from public.site_checkpoint_templates t where t.org_id = v_org;
  for v_item in select x from jsonb_array_elements(p_items) x loop
    v_pos := v_pos + 1;
    insert into public.site_checkpoint_templates (org_id, position, name, marks_work_start, due_time, grace_minutes, photo_required)
    values (v_org, v_pos, btrim(v_item ->> 'name'), coalesce((v_item ->> 'marks_work_start')::boolean, false),
            (v_item ->> 'due_time')::time, coalesce((v_item ->> 'grace_minutes')::int, 0),
            coalesce((v_item ->> 'photo_required')::boolean, true));
  end loop;
  perform public.log_audit('site_checkpoint_list.set', v_org, auth.uid(), null, jsonb_build_object('count', v_pos));
  return v_pos;
end; $$;
revoke all on function public.set_site_checkpoint_list(jsonb, uuid[]) from public, anon;
grant execute on function public.set_site_checkpoint_list(jsonb, uuid[]) to authenticated, service_role;

drop function public.qcr_update_draft(uuid, jsonb, text);
create or replace function public.qcr_update_draft(p_request_id uuid, p_lines jsonb default null, p_note text default null, p_expected_line_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id(); v_req record; v_wo_status text;
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Executive','Project Manager','Finance') then
    raise exception 'not authorized to edit a quantity change request' using errcode = '42501';
  end if;
  select r.* into v_req from public.quantity_change_requests r where r.id = p_request_id for update;
  if not found or v_req.org_id is distinct from v_org then raise exception 'request not found' using errcode = 'P0002'; end if;
  if v_req.status not in ('draft','returned') then
    raise exception 'a % request can no longer be edited', v_req.status using errcode = 'P0001';
  end if;
  select w.status into v_wo_status from public.work_orders w where w.id = v_req.work_order_id for update;
  if v_wo_status in ('Closed','Cancelled') then
    raise exception 'a % work order cannot take a quantity change request', v_wo_status using errcode = 'P0001';
  end if;
  if p_lines is not null then
    -- 3113: the lines the person opened must still be the request's lines (the row is locked above). Every save writes new line ids, so the
    -- ids are the version. A save that sends no lines replaces none and is not checked.
    if p_expected_line_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_line_ids) as x(opened_id)), '{}'::uuid[])
       is distinct from coalesce((select array_agg(s.id order by s.id) from public.quantity_change_request_lines s where s.request_id = p_request_id), '{}'::uuid[]) then
      raise exception 'SAV_CHANGED: this request changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:qcr_stale
    delete from public.quantity_change_request_lines where request_id = p_request_id;
    insert into public.quantity_change_request_lines (org_id, request_id, boq_item_id, requested_quantity, reason, trigger_kind,
                                                      trigger_figure, base_quantity, base_version_no)
    select v_org, p_request_id, l.item_id, l.req_qty, l.line_reason, l.kind, l.figure, l.base_qty, l.base_version
      from public.qcr_prepare_lines(v_org, v_req.project_id, v_req.work_order_id, p_lines) l;
  end if;
  update public.quantity_change_requests
     set editor_ids = case when v_uid = any (editor_ids) then editor_ids else array_append(editor_ids, v_uid) end,
         note = case when p_note is null then note else nullif(btrim(p_note), '') end,
         status = 'draft', updated_at = now()
   where id = p_request_id;
  perform public.qcr_log(p_request_id, 'edited', v_req.status, 'draft');
end; $$;
revoke all on function public.qcr_update_draft(uuid, jsonb, text, uuid[]) from public, anon;
grant execute on function public.qcr_update_draft(uuid, jsonb, text, uuid[]) to authenticated, service_role;

drop function public.mrq_save_draft(uuid, jsonb, jsonb, uuid);
create or replace function public.mrq_save_draft(p_request_id uuid, p_header jsonb, p_lines jsonb, p_client_request_id uuid default null, p_expected_line_ids uuid[] default null)
  returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.material_requests; v_wo record; v_to uuid; v_needed date; v_id uuid;
  v_section uuid;
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  if p_request_id is null and p_client_request_id is not null then
    select x.id into v_id from public.material_requests x
     where x.org_id = v_org and x.created_by = v_uid and x.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  if p_request_id is not null then
    select * into r from public.material_requests x where x.id = p_request_id and x.org_id = v_org for update;
    if not found then raise exception 'MRQ_NOT_FOUND: the request is not in your organisation' using errcode = 'P0001'; end if;
    if r.created_by <> v_uid then
      raise exception 'MRQ_NOT_AUTHOR: only the person who raised the request can change or submit it' using errcode = '42501'; end if;
    if r.status <> 'draft' then
      raise exception 'MRQ_NOT_DRAFT: only a draft request can be changed or submitted' using errcode = 'P0001'; end if;
    -- 3113: the lines the person opened must still be the draft's lines (the row is locked above). Every save writes new line ids.
    if p_expected_line_ids is not null and coalesce((select array_agg(distinct x.opened_id order by x.opened_id) from unnest(p_expected_line_ids) as x(opened_id)), '{}'::uuid[])
       is distinct from coalesce((select array_agg(s.id order by s.id) from public.material_request_lines s where s.request_id = r.id), '{}'::uuid[]) then
      raise exception 'SAV_CHANGED: this request changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:mrq_draft_stale
  end if;
  select w.id, w.project_id, w.status into v_wo from public.work_orders w
   where w.id = nullif(p_header->>'work_order_id', '')::uuid and w.org_id = v_org;
  if v_wo.id is null then raise exception 'MRQ_WORK_ORDER: the work order is not in your organisation' using errcode = 'P0001'; end if;
  if v_wo.status not in ('Draft','Issued') then
    raise exception 'MRQ_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;
  v_needed := nullif(p_header->>'needed_by', '')::date;
  if v_needed is null then raise exception 'MRQ_INVALID: a request needs a needed-by date' using errcode = 'P0001'; end if;
  v_to := nullif(p_header->>'to_warehouse_id', '')::uuid;
  if v_to is not null and not exists (select 1 from public.stock_warehouses w
        where w.id = v_to and w.org_id = v_org and w.kind in ('site', 'yard', 'staging') and w.project_id = v_wo.project_id and w.archived_at is null) then
    raise exception 'MRQ_DESTINATION: the destination must be a site, yard or staging location of the work order''s project' using errcode = 'P0001'; end if;
  if p_header->>'note' is not null and length(p_header->>'note') > 1000 then
    raise exception 'MRQ_INVALID: a note is 1000 characters at most' using errcode = 'P0001'; end if;
  -- #2576 FR-WOS-009: an optional section of THIS work order. A live one for a new or changed choice; a draft that
  -- keeps the section it already has may keep it even after the section was archived (records keep it).
  v_section := nullif(p_header->>'section_id', '')::uuid;
  if v_section is not null and (p_request_id is null or r.section_id is distinct from v_section) then
    if not exists (select 1 from public.work_order_sections s
                    where s.id = v_section and s.work_order_id = v_wo.id and s.org_id = v_org and s.archived_at is null) then
      raise exception 'MRQ_SECTION: the section is not a live section of this work order' using errcode = 'P0001'; end if;
  end if;
  perform public.mrq_validate_lines(v_org, p_lines);

  if p_request_id is null then
    insert into public.material_requests (org_id, number, work_order_id, project_id, section_id, to_warehouse_id, needed_by, note,
                                          client_request_id, created_by)
    values (v_org, public.next_procurement_doc_number(v_org, 'MRQ'), v_wo.id, v_wo.project_id, v_section, v_to, v_needed,
            nullif(btrim(p_header->>'note'), ''), p_client_request_id, v_uid)
    on conflict (org_id, created_by, client_request_id) where client_request_id is not null do nothing
    returning * into r;
    if r.id is null then                                                   -- lost a race to a concurrent replay
      select x.id into v_id from public.material_requests x
       where x.org_id = v_org and x.created_by = v_uid and x.client_request_id = p_client_request_id;
      return v_id;
    end if;
    perform public.mrq_log(r, 'created', null, 'draft', null, v_uid, null, null);
  else
    update public.material_requests
       set work_order_id = v_wo.id, project_id = v_wo.project_id, section_id = v_section, to_warehouse_id = v_to, needed_by = v_needed,
           note = nullif(btrim(p_header->>'note'), ''), updated_at = now()
     where id = r.id
    returning * into r;
    delete from public.material_request_lines where request_id = r.id;
  end if;
  insert into public.material_request_lines (org_id, request_id, line_no, item_id, quantity, over_plan_reason)
  select v_org, r.id, t.n::int, (t.e->>'item_id')::uuid, (t.e->>'quantity')::numeric, nullif(btrim(t.e->>'over_plan_reason'), '')
    from jsonb_array_elements(p_lines) with ordinality as t(e, n);
  return r.id;
end $$;
revoke all on function public.mrq_save_draft(uuid, jsonb, jsonb, uuid, uuid[]) from public, anon;
grant execute on function public.mrq_save_draft(uuid, jsonb, jsonb, uuid, uuid[]) to authenticated, service_role;

drop function public.save_equipment_plan(uuid, uuid, date, jsonb);
create or replace function public.save_equipment_plan(p_id uuid, p_project uuid, p_month date, p_lines jsonb, p_expected_lines jsonb default null)
  returns public.equipment_plans language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_org uuid := public.equipment_plan_gate(); v_plan public.equipment_plans%rowtype; v_line jsonb; v_kept jsonb;
  v_shown boolean := public.actor_shown_prices();
begin
  perform public.assert_not_light(); -- retained from 1480's apply-time field-account guard
  perform public.assert_is_active_member();
  if p_id is null or p_project is null or p_month is null or p_month <> date_trunc('month', p_month::timestamp)::date
     or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 200 then
    raise exception 'EQP_INVALID: a plan needs a project, the first day of a month and up to 200 lines' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x where jsonb_typeof(x) <> 'object'
       or exists (select 1 from jsonb_object_keys(x) k where k not in ('id','work_order_id','category_id','equipment_asset_id','description','quantity','rate','vendor_id','date_from','date_to'))
       or jsonb_typeof(x->'id') is distinct from 'string' or jsonb_typeof(x->'quantity') is distinct from 'number'
       or (x ? 'rate' and jsonb_typeof(x->'rate') is distinct from 'number') or (x ? 'vendor_id' and jsonb_typeof(x->'vendor_id') is distinct from 'string')   -- 2702
       or jsonb_typeof(x->'date_from') is distinct from 'string' or jsonb_typeof(x->'date_to') is distinct from 'string') then
    raise exception 'EQP_INVALID: check the plan lines' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects where id = p_project and org_id = v_org) then
    raise exception 'EQP_REFERENCE: the project is not available' using errcode = '23503';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('eqplan:' || v_org || p_project || p_month, 0));
  select * into v_plan from public.equipment_plans where org_id = v_org and project_id = p_project and plan_month = p_month for update;
  if not found then
    insert into public.equipment_plans (id, org_id, project_id, plan_month, created_by) values (p_id, v_org, p_project, p_month, auth.uid())
    returning * into v_plan;
  end if;
  if v_plan.created_by is distinct from (select auth.uid()) then
    raise exception 'EQP_DENIED: only the author can change this plan' using errcode = '42501';
  end if;
  if v_plan.status <> 'Draft' then
    raise exception 'EQP_LOCKED: the plan is not a Draft, so it cannot change' using errcode = '55000';
  end if;
  -- 3113: the lines the person opened must still be the plan's lines. A line keeps its id across saves, so the id alone is no version:
  -- the same id with other values is refused too. The rate and the vendor are compared only for a caller who is shown prices.
  if p_expected_lines is not null and (jsonb_typeof(p_expected_lines) <> 'array' or exists (
       select 1 from (select * from public.equipment_plan_lines where plan_id = v_plan.id) c
         full join jsonb_to_recordset(p_expected_lines) e(id uuid, work_order_id uuid, category_id uuid, equipment_asset_id uuid, description text,
                                                         quantity numeric, rate numeric, vendor_id uuid, date_from date, date_to date) on e.id = c.id
        where c.id is null or e.id is null
           or (c.work_order_id, c.category_id, c.equipment_asset_id, nullif(btrim(c.description), ''), c.quantity, c.date_from, c.date_to)
              is distinct from (e.work_order_id, e.category_id, e.equipment_asset_id, nullif(btrim(e.description), ''), e.quantity, e.date_from, e.date_to)
           or (v_shown and (c.rate, c.vendor_id) is distinct from (e.rate, e.vendor_id)))) then
    raise exception 'SAV_CHANGED: this plan changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:equipment_plan_stale
  -- 2702: the stored price of each line, kept where a caller who may not see prices leaves it out
  select coalesce(jsonb_object_agg(l.id::text, jsonb_build_object('rate', l.rate, 'vendor_id', l.vendor_id)), '{}'::jsonb) into v_kept
    from public.equipment_plan_lines l where l.plan_id = v_plan.id;
  if exists (select 1 from jsonb_array_elements(p_lines) x
              where (not (x ? 'rate') or not (x ? 'vendor_id')) and (v_shown or not (v_kept ? (x->>'id')))) then   -- mut:plan_keep_scope
    raise exception 'EQP_INVALID: check the plan lines' using errcode = '22023';
  end if;
  delete from public.equipment_plan_lines where plan_id = v_plan.id;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    insert into public.equipment_plan_lines (id, org_id, plan_id, work_order_id, category_id, equipment_asset_id, description, quantity, rate, vendor_id, date_from, date_to)
    values ((v_line->>'id')::uuid, v_org, v_plan.id, (v_line->>'work_order_id')::uuid, (v_line->>'category_id')::uuid,
            (v_line->>'equipment_asset_id')::uuid, nullif(btrim(v_line->>'description'), ''), (v_line->>'quantity')::numeric,
            case when v_line ? 'rate' then (v_line->>'rate')::numeric else (v_kept->(v_line->>'id')->>'rate')::numeric end,          -- 2702 mut:plan_keep_rate
            case when v_line ? 'vendor_id' then (v_line->>'vendor_id')::uuid else (v_kept->(v_line->>'id')->>'vendor_id')::uuid end,
            (v_line->>'date_from')::date, (v_line->>'date_to')::date);
  end loop;
  return v_plan;
end $$;
revoke all on function public.save_equipment_plan(uuid, uuid, date, jsonb, jsonb) from public, anon;
grant execute on function public.save_equipment_plan(uuid, uuid, date, jsonb, jsonb) to authenticated, service_role;

drop function public.save_budget_distribution(uuid,text,jsonb,jsonb,jsonb,jsonb);
create or replace function public.save_budget_distribution(
  p_version uuid,
  p_method text,
  p_inputs jsonb,
  p_basis jsonb,
  p_rows jsonb,
  p_category_overrides jsonb default '{}'::jsonb,
  p_expected_updated_at timestamptz default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_initial_project uuid;
  v_initial_org uuid;
  v_project uuid;
  v_org uuid;
  v_project_org uuid;
  v_status public.budget_status;
  v_mode text;
  v_stored_project_start date;
  v_stored_project_end date;
  v_project_start date;
  v_project_end date;
  v_year jsonb;
  v_year_start date;
  v_year_end date;
  v_first_year_start date;
  v_first_year_end date;
  v_last_year_start date;
  v_last_year_end date;
  v_previous_year_end date;
  v_year_name text;
  v_year_count integer := 0;
  v_basis_years text[];
  v_row jsonb;
  v_category text;
  v_fiscal_year text;
  v_ordinal integer;
  v_expected_ordinal integer;
  v_amount numeric;
  v_expected_amount numeric;
  v_actual_amount numeric;
  v_day_weight_sum numeric;
  v_row_count integer;
  v_distinct_year_count integer;
  v_override_key text;
  v_override jsonb;
  v_override_method text;
  v_override_inputs jsonb;
  v_override_total numeric;
  v_declared_method text;
  v_declared_inputs jsonb;
  v_declared_is_override boolean;
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  -- Lock order is project then version. The first read only discovers the project key; after taking
  -- both locks, the version key is rechecked so a concurrent re-parent cannot supply a stale witness.
  select project_id, org_id into v_initial_project, v_initial_org
    from public.budget_versions where id = p_version;
  if not found or v_initial_project is null then
    raise exception 'budget version not found' using errcode = 'P0002';
  end if;
  if v_initial_org is distinct from (select public.auth_org_id())
     or public.auth_role() not in ('Admin','Executive','Project Manager','Finance')
     or not public.is_active_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select org_id into v_project_org from public.projects where id = v_initial_project;
  if not found or v_project_org is distinct from (select public.auth_org_id()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select org_id, start_date, end_date
    into v_project_org, v_stored_project_start, v_stored_project_end
    from public.projects where id = v_initial_project for update;
  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select project_id, org_id, status, budget_mode
    into v_project, v_org, v_status, v_mode
    from public.budget_versions where id = p_version for update;
  if not found or v_project is null then
    raise exception 'budget version not found' using errcode = 'P0002';
  end if;
  if v_project is distinct from v_initial_project then
    raise exception 'budget version project changed while saving distribution' using errcode = 'P0001';
  end if;
  if v_org is distinct from (select public.auth_org_id())
     or public.auth_role() not in ('Admin','Executive','Project Manager','Finance')
     or not public.is_active_member()
  then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_project_org is distinct from (select public.auth_org_id()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_status is distinct from 'Draft' or v_mode is distinct from 'whole_project' then
    raise exception 'only a whole-project Draft can save a distribution' using errcode = 'P0001';
  end if;
  -- 3113: every save moves the plan's updated_at, so it is the version of the distribution the person opened (both rows are locked above).
  -- The epoch means the person opened a version that had no saved distribution yet.
  if p_expected_updated_at is not null and coalesce((select pl.updated_at from public.budget_distribution_plans pl where pl.budget_version_id = p_version), 'epoch'::timestamptz)
       is distinct from p_expected_updated_at then
    raise exception 'SAV_CHANGED: this distribution changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:budget_distribution_stale

  if p_method is null or p_method not in ('by_days','percent_by_year','amount_by_year') then
    raise exception 'budget distribution method is invalid' using errcode = 'P0001';
  end if;
  if p_inputs is null or jsonb_typeof(p_inputs) is distinct from 'object' then
    raise exception 'budget distribution inputs must be an object' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_each(p_inputs) as input(key, value)
     where jsonb_typeof(input.value) is distinct from 'string'
        or (input.value #>> '{}') !~ '^\d+(\.\d{1,4})?$'
  ) then
    raise exception 'budget distribution inputs contain an invalid value' using errcode = 'P0001';
  end if;
  if p_method = 'amount_by_year' and exists (
    select 1 from jsonb_each(p_inputs) as input(key, value)
     where (input.value #>> '{}') !~ '^\d+(\.\d{1,2})?$'
  ) then
    raise exception 'budget distribution inputs contain an invalid value' using errcode = 'P0001';
  end if;
  if p_category_overrides is null or jsonb_typeof(p_category_overrides) is distinct from 'object' then
    raise exception 'budget distribution overrides must be an object' using errcode = 'P0001';
  end if;
  if p_basis is null or jsonb_typeof(p_basis) is distinct from 'object'
     or jsonb_typeof(p_basis -> 'years') is distinct from 'array' then
    raise exception 'budget distribution basis must include a fiscal-year array' using errcode = 'P0001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'budget distribution rows must be an array' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_basis -> 'years') < 1 or jsonb_array_length(p_basis -> 'years') > 100 then
    raise exception 'budget distribution basis must contain between one and 100 fiscal years' using errcode = 'P0001';
  end if;

  if coalesce(p_basis ->> 'projectStart', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or not (p_basis ? 'projectEnd')
     or (p_basis ->> 'projectEnd') is not null
        and (p_basis ->> 'projectEnd') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'budget distribution basis contains an invalid project date' using errcode = 'P0001';
  end if;
  begin
    v_project_start := (p_basis ->> 'projectStart')::date;
    v_project_end := case when p_basis ->> 'projectEnd' is null then null else (p_basis ->> 'projectEnd')::date end;
  exception
    when invalid_datetime_format or datetime_field_overflow then
      raise exception 'budget distribution basis contains an invalid project date' using errcode = 'P0001';
  end;
  if to_char(v_project_start, 'YYYY-MM-DD') is distinct from p_basis ->> 'projectStart'
     or (v_project_end is not null and to_char(v_project_end, 'YYYY-MM-DD') is distinct from p_basis ->> 'projectEnd') then
    raise exception 'budget distribution basis contains an invalid project date' using errcode = 'P0001';
  end if;
  if v_project_end is not null and v_project_end < v_project_start then
    raise exception 'budget distribution basis has reversed project dates' using errcode = 'P0001';
  end if;
  if v_project_start is distinct from v_stored_project_start
     or v_project_end is distinct from v_stored_project_end then
    raise exception 'budget distribution project dates do not match the stored project dates' using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_basis -> 'years') as y(value)
     where jsonb_typeof(y.value) is distinct from 'object'
        or nullif(y.value ->> 'name', '') is null
        or coalesce(y.value ->> 'start', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or coalesce(y.value ->> 'end', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ) then
    raise exception 'budget distribution basis contains an invalid fiscal year' using errcode = 'P0001';
  end if;
  if exists (
    select y.value ->> 'name'
      from jsonb_array_elements(p_basis -> 'years') as y(value)
     group by y.value ->> 'name'
    having count(*) > 1
  ) then
    raise exception 'budget distribution basis repeats a fiscal year name' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(y.value ->> 'name' order by y.ordinality), '{}')
    into v_basis_years
    from jsonb_array_elements(p_basis -> 'years') with ordinality as y(value, ordinality);

  for v_year in select value from jsonb_array_elements(p_basis -> 'years') as years(value)
  loop
    v_year_name := v_year ->> 'name';
    begin
      v_year_start := (v_year ->> 'start')::date;
      v_year_end := (v_year ->> 'end')::date;
    exception
      when invalid_datetime_format or datetime_field_overflow then
        raise exception 'budget distribution basis contains an invalid fiscal year' using errcode = 'P0001';
    end;
    if to_char(v_year_start, 'YYYY-MM-DD') is distinct from v_year ->> 'start'
       or to_char(v_year_end, 'YYYY-MM-DD') is distinct from v_year ->> 'end'
       or v_year_end < v_year_start then
      raise exception 'budget distribution basis contains an invalid fiscal year' using errcode = 'P0001';
    end if;
    if v_year_count = 0 then
      v_first_year_start := v_year_start;
      v_first_year_end := v_year_end;
    elsif v_year_start <> v_previous_year_end + 1 then
      raise exception 'budget distribution basis has overlapping or incomplete fiscal-year coverage' using errcode = 'P0001';
    end if;
    if v_year_end < v_project_start
       or (v_project_end is not null and v_year_start > v_project_end) then
      raise exception 'budget distribution basis includes a fiscal year outside the project date span'
        using errcode = 'P0001';
    end if;
    v_year_count := v_year_count + 1;
    v_last_year_start := v_year_start;
    v_previous_year_end := v_year_end;
    v_last_year_end := v_year_end;
  end loop;

  if v_project_start < v_first_year_start or v_project_start > v_first_year_end
     or (v_project_end is null and v_year_count <> 1)
     or (v_project_end is not null and (v_project_end < v_last_year_start or v_project_end > v_last_year_end)) then
    raise exception 'budget distribution basis does not cover the project dates' using errcode = 'P0001';
  end if;

  -- The open-ended client contract is the containing start year through that fiscal year's end.
  -- Every submitted year must have a positive inclusive intersection; the check above rejects extra
  -- zero-day years instead of permitting them into the allocation denominator.
  select coalesce(sum(
           greatest(
             least((year.value ->> 'end')::date, coalesce(v_project_end, v_last_year_end))
             - greatest((year.value ->> 'start')::date, v_project_start) + 1,
             0
           )
         ), 0)::numeric
    into v_day_weight_sum
    from jsonb_array_elements(p_basis -> 'years') as year(value);
  if v_day_weight_sum <= 0 then
    raise exception 'budget distribution by-days basis must include at least one project day' using errcode = 'P0001';
  end if;

  -- Inputs describe basis years only; an unknown year is never silently dropped.
  if exists (
    select 1 from jsonb_each(p_inputs) as input(key, value)
     where not (input.key = any(v_basis_years))
  ) then
    raise exception 'budget distribution inputs contain a year outside its basis' using errcode = 'P0001';
  end if;
  if p_method = 'percent_by_year' then
    if (select count(*) from jsonb_each(p_inputs)) <> cardinality(v_basis_years) then
      raise exception 'budget distribution inputs must include every basis year' using errcode = 'P0001';
    end if;
    if (select sum((input.value #>> '{}')::numeric) from jsonb_each(p_inputs) as input(key, value)) <> 100 then
      raise exception 'budget distribution inputs must sum to 100' using errcode = 'P0001';
    end if;
  elsif p_method = 'amount_by_year' then
    if (select count(*) from jsonb_each(p_inputs)) <> cardinality(v_basis_years) then
      raise exception 'budget distribution inputs must include every basis year' using errcode = 'P0001';
    end if;
    if (select sum((input.value #>> '{}')::numeric) from jsonb_each(p_inputs) as input(key, value)) <= 0 then
      raise exception 'budget distribution inputs must have a positive total' using errcode = 'P0001';
    end if;
  end if;

  -- Per-category overrides: their own method and their own entered vector, validated exactly here so a
  -- reload and a clone reproduce the approved plan rather than only its resolved amounts.
  for v_override_key, v_override in
    select entry.key, entry.value from jsonb_each(p_category_overrides) as entry
  loop
    v_override_method := v_override ->> 'method';
    v_override_inputs := coalesce(v_override -> 'inputs', '{}'::jsonb);
    if jsonb_typeof(v_override) is distinct from 'object'
       or jsonb_typeof(v_override -> 'method') is distinct from 'string'
       or v_override_method not in ('by_days','percent_by_year','amount_by_year')
       or jsonb_typeof(v_override_inputs) is distinct from 'object' then
      raise exception 'budget distribution override for % is invalid', v_override_key using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from pg_enum e
       where e.enumtypid = 'public.budget_category'::regtype
         and e.enumlabel = v_override_key
    ) then
      raise exception 'budget distribution override for % is invalid', v_override_key using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.budget_line_items li
       where li.budget_version_id = p_version
         and li.category::text = v_override_key
    ) then
      raise exception 'budget distribution has no source lines for category %', v_override_key using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_each(v_override_inputs) as input(key, value)
       where jsonb_typeof(input.value) is distinct from 'string'
          or (input.value #>> '{}') !~ '^\d+(\.\d{1,4})?$'
    ) then
      raise exception 'budget distribution inputs for % contain an invalid value', v_override_key using errcode = 'P0001';
    end if;
    if v_override_method = 'amount_by_year' and exists (
      select 1 from jsonb_each(v_override_inputs) as input(key, value)
       where (input.value #>> '{}') !~ '^\d+(\.\d{1,2})?$'
    ) then
      raise exception 'budget distribution inputs for % contain an invalid value', v_override_key using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_each(v_override_inputs) as input(key, value)
       where not (input.key = any(v_basis_years))
    ) then
      raise exception 'budget distribution inputs for % contain a year outside its basis', v_override_key using errcode = 'P0001';
    end if;
    if v_override_method in ('percent_by_year','amount_by_year')
       and (select count(*) from jsonb_each(v_override_inputs)) <> cardinality(v_basis_years) then
      raise exception 'budget distribution inputs for % must include every basis year', v_override_key using errcode = 'P0001';
    end if;
    if v_override_method = 'percent_by_year'
       and (select sum((input.value #>> '{}')::numeric) from jsonb_each(v_override_inputs) as input(key, value)) <> 100 then
      raise exception 'budget distribution inputs for % must sum to 100', v_override_key using errcode = 'P0001';
    end if;
    if v_override_method = 'amount_by_year' then
      select coalesce(sum(li.budgeted_amount), 0)::numeric
        into v_override_total
        from public.budget_line_items li
       where li.budget_version_id = p_version
         and li.category::text = v_override_key;
      if (select sum((input.value #>> '{}')::numeric) from jsonb_each(v_override_inputs) as input(key, value))
         is distinct from v_override_total then
        raise exception 'budget distribution inputs for % must sum to its source total', v_override_key using errcode = 'P0001';
      end if;
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_rows) as rows(value)
  loop
    v_category := v_row ->> 'category';
    v_fiscal_year := v_row ->> 'fiscal_year';
    if jsonb_typeof(v_row) is distinct from 'object'
       or nullif(v_category, '') is null
       or nullif(v_fiscal_year, '') is null
       or coalesce(v_row ->> 'ordinal', '') !~ '^(0|[1-9][0-9]?)$'
       or jsonb_typeof(v_row -> 'amount') is distinct from 'string'
       or coalesce(v_row ->> 'amount', '') !~ '^(0|[1-9][0-9]{0,11})([.][0-9]{1,2})?$'
       or jsonb_typeof(v_row -> 'method') is distinct from 'string'
       or (v_row ->> 'method') not in ('by_days','percent_by_year','amount_by_year')
       or jsonb_typeof(v_row -> 'is_override') is distinct from 'boolean' then
      raise exception 'budget distribution row for category % is invalid', coalesce(v_category, '(unknown)')
        using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from pg_enum e
       where e.enumtypid = 'public.budget_category'::regtype
         and e.enumlabel = v_category
    ) then
      raise exception 'budget distribution row for category % is invalid', v_category using errcode = 'P0001';
    end if;
    v_amount := (v_row ->> 'amount')::numeric;
    if v_amount < 0 then
      raise exception 'budget distribution row for category % cannot be negative', v_category using errcode = 'P0001';
    end if;
    v_ordinal := (v_row ->> 'ordinal')::integer;
    select (year.value_ordinality - 1)::integer
      into v_expected_ordinal
      from jsonb_array_elements(p_basis -> 'years') with ordinality as year(value, value_ordinality)
     where year.value ->> 'name' = v_fiscal_year;
    if not found then
      raise exception 'budget distribution for % contains a year outside its basis', v_category using errcode = 'P0001';
    end if;
    if v_ordinal is distinct from v_expected_ordinal then
      raise exception 'budget distribution for % has an invalid year order', v_category using errcode = 'P0001';
    end if;
  end loop;

  select d.category into v_category
    from (
      select value ->> 'category' as category, value ->> 'fiscal_year' as fiscal_year
        from jsonb_array_elements(p_rows) as rows(value)
       group by value ->> 'category', value ->> 'fiscal_year'
      having count(*) > 1
    ) d
   order by d.category
   limit 1;
  if v_category is not null then
    raise exception 'budget distribution for % contains duplicate fiscal-year rows', v_category using errcode = 'P0001';
  end if;

  select distinct r.value ->> 'category' into v_category
    from jsonb_array_elements(p_rows) as r(value)
   where not exists (
     select 1 from public.budget_line_items li
      where li.budget_version_id = p_version
        and li.category::text = r.value ->> 'category'
   )
   order by r.value ->> 'category'
   limit 1;
  if v_category is not null then
    raise exception 'budget distribution has no source lines for category %', v_category using errcode = 'P0001';
  end if;

  for v_category in
    select distinct li.category::text
      from public.budget_line_items li
     where li.budget_version_id = p_version
     order by li.category::text
  loop
    v_declared_method := p_method;
    v_declared_inputs := p_inputs;
    v_declared_is_override := false;
    if p_category_overrides ? v_category then
      v_declared_method := p_category_overrides -> v_category ->> 'method';
      v_declared_inputs := coalesce(p_category_overrides -> v_category -> 'inputs', '{}'::jsonb);
      v_declared_is_override := true;
    end if;

    select count(*)::integer,
           count(distinct r.value ->> 'fiscal_year')::integer,
           coalesce(sum((r.value ->> 'amount')::numeric), 0)::numeric
      into v_row_count, v_distinct_year_count, v_actual_amount
      from jsonb_array_elements(p_rows) as r(value)
     where r.value ->> 'category' = v_category;
    if v_row_count <> v_year_count or v_distinct_year_count <> v_year_count then
      raise exception 'budget distribution for % must include every basis year', v_category using errcode = 'P0001';
    end if;
    select coalesce(sum(li.budgeted_amount), 0)::numeric
      into v_expected_amount
      from public.budget_line_items li
     where li.budget_version_id = p_version
       and li.category::text = v_category;
    if v_actual_amount <> v_expected_amount then
      raise exception 'budget distribution for % must reconcile to its source lines', v_category using errcode = 'P0001';
    end if;

    if exists (
      select 1 from jsonb_array_elements(p_rows) as r(value)
       where r.value ->> 'category' = v_category
         and (r.value ->> 'method') is distinct from v_declared_method
    ) then
      raise exception 'budget distribution for % has a row method that does not match its declared method', v_category using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_rows) as r(value)
       where r.value ->> 'category' = v_category
         and ((r.value ->> 'is_override')::boolean) is distinct from v_declared_is_override
    ) then
      raise exception 'budget distribution for % has an override flag that does not match its declaration', v_category using errcode = 'P0001';
    end if;

    -- Resolved rows must equal the exact proposal, not merely sum to the category total. This is the
    -- budgetDistribution.allocate contract in SQL: floor every share at the currency minor unit, then
    -- hand the remaining units to the largest fractional remainders (ties to the earlier fiscal year),
    -- and never hand a unit to a zero weight. Percent inputs are 1e-4 percentage units (sum 1,000,000);
    -- a budget-wide amount vector is a proportion of each category's own total; a category amount
    -- override is compared verbatim to its entered figures.
    if v_declared_method = 'amount_by_year' and v_declared_is_override then
      select r.value ->> 'fiscal_year' into v_year_name
        from jsonb_array_elements(p_rows) as r(value)
       where r.value ->> 'category' = v_category
         and round((r.value ->> 'amount')::numeric * 100)
             is distinct from round((v_declared_inputs ->> (r.value ->> 'fiscal_year'))::numeric * 100)
       order by r.value ->> 'fiscal_year'
       limit 1;
      if v_year_name is not null then
        raise exception 'budget distribution for % has rows that do not match its amount inputs (year %)',
          v_category, v_year_name using errcode = 'P0001';
      end if;
    elsif v_declared_method in ('by_days','percent_by_year','amount_by_year') then
      with years as (
        select y.value ->> 'name' as year_name,
               (y.ordinality - 1)::integer as ordinal,
               (y.value ->> 'start')::date as year_start,
               (y.value ->> 'end')::date as year_end
          from jsonb_array_elements(p_basis -> 'years') with ordinality as y(value, ordinality)
      ),
      weighted as (
        select years.year_name, years.ordinal,
               case v_declared_method
                 when 'by_days' then
                   greatest(
                     least(years.year_end, coalesce(v_project_end, v_last_year_end))
                     - greatest(years.year_start, v_project_start) + 1,
                     0
                   )
                 when 'percent_by_year' then round((v_declared_inputs ->> years.year_name)::numeric * 10000)
                 else round((v_declared_inputs ->> years.year_name)::numeric * 100)
               end as weight
          from years
      ),
      totals as (
        select case when v_declared_method = 'by_days' then v_day_weight_sum
                    else sum(weighted.weight)
               end as weight_sum
          from weighted
      ),
      floored as (
        select weighted.year_name, weighted.ordinal, weighted.weight,
               -- div() truncates the exact integer quotient. Do NOT write trunc(a / b): PostgreSQL's
               -- numeric division rounds to a selected scale first, so at large magnitudes a quotient
               -- just below an integer (…999.9999999999) rounds up and trunc() then hands out a cent
               -- that the largest-remainder step hands out again.
               div(v_expected_amount * 100 * weighted.weight, totals.weight_sum) as base_cents,
               mod(v_expected_amount * 100 * weighted.weight, totals.weight_sum) as remainder
          from weighted cross join totals
      ),
      remainder_order as (
        select floored.year_name,
               row_number() over (order by floored.remainder desc, floored.ordinal asc) as place
          from floored
         where floored.weight > 0
      ),
      leftover as (
        select v_expected_amount * 100 - (select sum(floored.base_cents) from floored) as units
      ),
      expected as (
        select floored.year_name,
               floored.base_cents
                 + case when floored.weight > 0 and units.place <= leftover.units then 1 else 0 end as expected_cents
          from floored
          left join remainder_order units on units.year_name = floored.year_name
          cross join leftover
      )
      select expected.year_name into v_year_name
        from expected
        join jsonb_array_elements(p_rows) as r(value)
          on r.value ->> 'category' = v_category
         and r.value ->> 'fiscal_year' = expected.year_name
       where round((r.value ->> 'amount')::numeric * 100) is distinct from expected.expected_cents
       order by expected.year_name
       limit 1;
      if v_year_name is not null then
        if v_declared_method = 'by_days' then
          raise exception 'budget distribution for % has rows that do not follow its by-days basis (year %)',
            v_category, v_year_name using errcode = 'P0001';
        elsif v_declared_method = 'percent_by_year' then
          raise exception 'budget distribution for % has rows that do not follow its percentage inputs (year %)',
            v_category, v_year_name using errcode = 'P0001';
        else
          raise exception 'budget distribution for % has rows that do not follow its amount proportions (year %)',
            v_category, v_year_name using errcode = 'P0001';
        end if;
      end if;
    end if;
  end loop;

  delete from public.budget_year_distributions where budget_version_id = p_version;
  delete from public.budget_distribution_plans where budget_version_id = p_version;
  insert into public.budget_distribution_plans
    (org_id, budget_version_id, method, inputs, category_overrides, basis, updated_by, updated_at)
  values
    (v_org, p_version, p_method, p_inputs, p_category_overrides, p_basis, auth.uid(), now());

  insert into public.budget_year_distributions
    (org_id, budget_version_id, category, fiscal_year, ordinal, amount, method, is_override)
  select v_org, p_version,
         (item.value ->> 'category')::public.budget_category,
         item.value ->> 'fiscal_year',
         (item.value ->> 'ordinal')::integer,
         (item.value ->> 'amount')::numeric,
         item.value ->> 'method',
         (item.value ->> 'is_override')::boolean
    from jsonb_array_elements(p_rows) as item(value);

  insert into public.budget_version_editors (org_id, budget_version_id, user_id)
  values (v_org, p_version, auth.uid())
  on conflict (budget_version_id, user_id) do nothing;
end;
$$;
revoke all on function public.save_budget_distribution(uuid,text,jsonb,jsonb,jsonb,jsonb,timestamptz) from public, anon;
grant execute on function public.save_budget_distribution(uuid,text,jsonb,jsonb,jsonb,jsonb,timestamptz) to authenticated, service_role;

drop function public.set_document_category_roles(uuid, public.user_role[]);
create or replace function public.set_document_category_roles(p_id uuid, p_roles public.user_role[], p_expected_roles public.user_role[] default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.assert_document_category_admin();
  v_old public.user_role[];
  v_new public.user_role[];
begin
  perform public.assert_not_light(); -- retained from an earlier apply-time field-account guard
  perform public.assert_is_active_member();
  perform 1 from public.document_categories where id = p_id and org_id = v_org for update;
  if not found then raise exception 'category not found' using errcode = 'P0002'; end if;
  if p_roles is null or not ('Admin'::public.user_role = any (p_roles)) then
    raise exception 'Admin always sees every category' using errcode = '23514', detail = 'category-admin-required';
  end if;
  v_new := array(select distinct r from unnest(p_roles) r order by r);
  v_old := array(select r.role from public.document_category_roles r where r.category_id = p_id order by r.role);
  -- 3113: the roles the person opened must still be the category's roles (the category row is locked above).
  if p_expected_roles is not null and array(select distinct x.opened_role from unnest(p_expected_roles) as x(opened_role) order by x.opened_role) is distinct from v_old then
    raise exception 'SAV_CHANGED: this category changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:document_category_roles_stale
  delete from public.document_category_roles where category_id = p_id and org_id = v_org and role <> all (v_new);
  insert into public.document_category_roles (category_id, org_id, role) select p_id, v_org, r from unnest(v_new) r
    on conflict do nothing;
  perform public.log_audit('document_category.roles', v_org, auth.uid(), p_id,
    jsonb_build_object('from_roles', to_jsonb(v_old), 'to_roles', to_jsonb(v_new)));
end $$;
revoke all on function public.set_document_category_roles(uuid, public.user_role[], public.user_role[]) from public, anon;
grant execute on function public.set_document_category_roles(uuid, public.user_role[], public.user_role[]) to authenticated, service_role;

drop function public.set_document_category_access(uuid, public.user_role[], text[]);
create or replace function public.set_document_category_access(p_id uuid, p_roles public.user_role[], p_hidden_job_roles text[], p_expected_roles public.user_role[] default null)
  returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_document_category_admin();
  perform public.set_document_category_hidden_job_roles(p_id, p_hidden_job_roles);                          -- mut:rr_access_hidden_first
  perform public.set_document_category_roles(p_id, p_roles, p_expected_roles);
end $$;
comment on function public.set_document_category_access(uuid, public.user_role[], text[], public.user_role[]) is
  'Admin only: a document category''s viewer roles and hidden job roles, saved together (both or neither). Refuses an older copy of the roles (SAV_CHANGED) when the caller sends the roles it opened.';
revoke all on function public.set_document_category_access(uuid, public.user_role[], text[], public.user_role[]) from public, anon;
grant execute on function public.set_document_category_access(uuid, public.user_role[], text[], public.user_role[]) to authenticated, service_role;

comment on function public.save_budget_distribution(uuid,text,jsonb,jsonb,jsonb,jsonb,timestamptz) is
  'Atomically replaces the approved whole-project distribution (budget-wide inputs, per-category overrides, resolved rows) for a Draft and attributes the writer for SoD. Refuses an older copy (SAV_CHANGED) when the caller sends the updated_at it opened.';

create or replace function public.get_budget_distribution_snapshot(p_version_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'method', plan.method,
    'inputs', plan.inputs,
    'category_overrides', plan.category_overrides,
    'basis', plan.basis,
    'updated_at', plan.updated_at,
    'rows', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'category', distribution.category,
            'fiscal_year', distribution.fiscal_year,
            'ordinal', distribution.ordinal,
            'amount', distribution.amount::text,
            'method', distribution.method,
            'is_override', distribution.is_override
          )
          order by distribution.category, distribution.ordinal, distribution.fiscal_year, distribution.id
        )
        from public.budget_year_distributions as distribution
        where distribution.budget_version_id = p_version_id
      ),
      '[]'::jsonb
    )
  )
  from public.budget_distribution_plans as plan
  where plan.budget_version_id = p_version_id;
$$;


