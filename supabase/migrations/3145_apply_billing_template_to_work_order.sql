-- 3145_apply_billing_template_to_work_order.sql — #3514: Finance or an Admin applies a billing step template to a work order that has no steps.
-- Before this, steps were copied only when a work order was issued, so an order issued before the first template never got a list.
-- Rollback: supabase/migrations/rollback/3145_apply_billing_template_to_work_order_down.sql
-- Proven by supabase/tests/3145_apply_billing_template_to_work_order.test.sql.
-- One copy rule: the copy inside instantiate_work_order_billing_steps() moves unchanged to a function that the issue trigger and the new
-- action both call. No table, policy or existing grant changes.
--   §1 the copy.   §2 the issue trigger calls it.   §3 the action.

-- drops: instantiate_work_order_billing_steps() | "language plpgsql security definer set search_path = public as $$" | the search path of 2690, which altered it
-- drops: instantiate_work_order_billing_steps() | "declare v_tpl uuid; v_today date; v_first public.work_order_billing_steps; v_n int;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "v_today := public.native_org_today(new.org_id);" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "insert into public.work_order_billing_steps" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "(org_id, work_order_id, project_id, position, name, owner_role_key, target_days, optional, hidden_from_role_keys, claim_evidence_enabled, started_on)" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "select new.org_id, new.id, new.project_id, t.position, t.name, t.owner_role_key, t.target_days, t.optional, t.hidden_from_role_keys, t.claim_evidence_enabled," | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "case when t.position = (select min(t2.position) from public.billing_step_template_steps t2 where t2.template_id = v_tpl) then v_today end" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "from public.billing_step_template_steps t where t.template_id = v_tpl and t.org_id = new.org_id;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "get diagnostics v_n = row_count;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "if v_n = 0 then return new; end if;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "insert into public.work_order_billing_step_documents (org_id, step_id, work_order_id, position, name, required)" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "select new.org_id, ws.id, new.id, d.position, d.name, d.required" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "from public.billing_step_template_steps t" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "join public.work_order_billing_steps ws on ws.work_order_id = new.id and ws.position = t.position" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "join public.billing_step_template_documents d on d.step_id = t.id" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "where t.template_id = v_tpl;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "select * into v_first from public.work_order_billing_steps s where s.work_order_id = new.id and s.started_on is not null order by s.position limit 1;" | moved to copy_billing_step_template_to_work_order (§1)
-- drops: instantiate_work_order_billing_steps() | "if v_first.id is not null then perform public.notify_wo_step_opened(v_first); end if;" | moved to copy_billing_step_template_to_work_order (§1)

-- ── §1 the copy: a template's steps and document slots onto one work order; the first step is current from today and its people are told ──
-- Internal: it checks no caller. Its two callers decide who may copy, which template and which work order.
create function public.copy_billing_step_template_to_work_order(p_org uuid, p_work_order uuid, p_project uuid, p_template uuid) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date; v_first public.work_order_billing_steps; v_n int;
begin
  v_today := public.native_org_today(p_org);
  insert into public.work_order_billing_steps
    (org_id, work_order_id, project_id, position, name, owner_role_key, target_days, optional, hidden_from_role_keys, claim_evidence_enabled, started_on)
  select p_org, p_work_order, p_project, t.position, t.name, t.owner_role_key, t.target_days, t.optional, t.hidden_from_role_keys, t.claim_evidence_enabled,
         case when t.position = (select min(t2.position) from public.billing_step_template_steps t2 where t2.template_id = p_template) then v_today end
    from public.billing_step_template_steps t where t.template_id = p_template and t.org_id = p_org;
  get diagnostics v_n = row_count;
  if v_n = 0 then return 0; end if;
  insert into public.work_order_billing_step_documents (org_id, step_id, work_order_id, position, name, required)
  select p_org, ws.id, p_work_order, d.position, d.name, d.required
    from public.billing_step_template_steps t
    join public.work_order_billing_steps ws on ws.work_order_id = p_work_order and ws.position = t.position
    join public.billing_step_template_documents d on d.step_id = t.id
   where t.template_id = p_template;
  select * into v_first from public.work_order_billing_steps s where s.work_order_id = p_work_order and s.started_on is not null order by s.position limit 1;
  if v_first.id is not null then perform public.notify_wo_step_opened(v_first); end if;
  return v_n;
end; $$;
revoke all on function public.copy_billing_step_template_to_work_order(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ── §2 the issue trigger: restated from 2600_work_order_shared_claim_evidence.sql (search path from 2690); its copy is now §1 ───────────
create or replace function public.instantiate_work_order_billing_steps() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tpl uuid;
begin
  select s.default_template_id into v_tpl
    from public.org_billing_step_settings s
    join public.billing_step_templates t on t.id = s.default_template_id and t.org_id = s.org_id and t.archived_at is null
   where s.org_id = new.org_id;
  if v_tpl is null then return new; end if;
  perform public.copy_billing_step_template_to_work_order(new.org_id, new.id, new.project_id, v_tpl);
  return new;
end; $$;
revoke all on function public.instantiate_work_order_billing_steps() from public, anon, authenticated;

-- ── §3 the action: the right of the template administration (set_default_billing_step_template, 1772): Finance or an Admin ──────────────
create function public.apply_billing_step_template_to_work_order(p_work_order uuid, p_template uuid) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org     uuid := public.auth_org_id();
  v_role    public.user_role := public.auth_role();
  v_project uuid;
  v_status  public.work_order_status;
  v_n       int;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'WBS_APPLY_ROLE: only Finance or an Admin can apply a billing step template' using errcode = '42501';
  end if;
  -- Same row lock as transition_work_order and every step writer: two people who apply at once cannot both find an empty list.
  select w.project_id, w.status into v_project, v_status from public.work_orders w where w.id = p_work_order and w.org_id = v_org for update;
  if not found then raise exception 'WBS_ORDER_NOT_FOUND: work order not found' using errcode = 'P0002'; end if;
  if v_status is distinct from 'Issued' then
    raise exception 'WBS_NOT_ISSUED: billing steps change only while the work order is issued' using errcode = '55000';
  end if;
  -- Every step counts, also one that is hidden from the caller. Nothing is replaced, so a started or finished step never changes.
  if exists (select 1 from public.work_order_billing_steps s where s.work_order_id = p_work_order) then
    raise exception 'WBS_HAS_STEPS: this work order already has billing steps' using errcode = '55000';
  end if;
  -- Locked against save_billing_step_template, which rewrites the steps this copies.
  perform 1 from public.billing_step_templates t where t.id = p_template and t.org_id = v_org and t.archived_at is null for share;
  if not found then
    raise exception 'WBS_TEMPLATE_NOT_FOUND: that billing step template does not exist or is archived' using errcode = 'P0002';
  end if;
  v_n := public.copy_billing_step_template_to_work_order(v_org, p_work_order, v_project, p_template);
  if v_n = 0 then
    raise exception 'WBS_APPLY_EMPTY: that billing step template has no steps' using errcode = '22023';
  end if;
  perform public.log_audit('wo_billing_steps.apply_template', v_org, auth.uid(), p_work_order,
    jsonb_build_object('template_id', p_template, 'steps', v_n));
  return v_n;
end; $$;
revoke all on function public.apply_billing_step_template_to_work_order(uuid, uuid) from public, anon;
grant execute on function public.apply_billing_step_template_to_work_order(uuid, uuid) to authenticated, service_role;
