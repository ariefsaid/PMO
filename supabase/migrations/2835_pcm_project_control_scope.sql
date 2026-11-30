-- 2835_pcm_project_control_scope.sql: the Project Control Manager acts on project-control steps on every project of its organisation
-- (owner ruling 29 Nov 2026; issue #3137; spec docs/specs/pcm-project-control-scope.spec.md).
-- (a) work-order billing steps: mark done, skip, name the person, attach (lock_wo_billing_step) and add a step (add_work_order_step);
--     the project rule for a Project Manager level person now spares the Project Control Manager job role.
-- (b) daily-report validation: dsr_may_validate admits the Project Control Manager job role on every project (validate, return,
--     correct and the waiting lists read it). daily_report_may_decide keeps the author rule: nobody validates their own report.
-- (c) plan against actual: already organisation-wide for this job role (actor_money_scoped excludes it, 2769; the plan lines and
--     set_work_order_plan admit the Project Manager level, 0997/2822); proven, not changed.
-- Every grant is held-only (actor_holds_job_role: active, holds exactly this key). No other Project Manager right widens; a field
-- account, another organisation and a member without the job role are refused as before.
-- Restated from the latest bodies, every other line kept: lock_wo_billing_step (1772, search path 2690), add_work_order_step (2181,
-- search path 2690), dsr_may_validate (2043).
-- drops: lock_wo_billing_step(uuid) | "if not v_own and coalesce(public.auth_role() = 'Project Manager', false) then" | the same test, the Project Control Manager excepted
-- drops: add_work_order_step(uuid,integer,jsonb) | "if coalesce(public.auth_role() = 'Project Manager', false) then" | the same test, the Project Control Manager excepted
-- drops: dsr_may_validate(uuid) | "or public.actor_has_role_capability('daily_report_validate'))), false)" | kept, the Project Control Manager arm follows it
-- drops: lock_wo_billing_step(uuid) | "language plpgsql security definer set search_path = public as $$" | the search path 2690 set (public, pg_temp), now in the body
-- drops: add_work_order_step(uuid,integer,jsonb) | "language plpgsql security definer set search_path = public as $$" | the search path 2690 set (public, pg_temp), now in the body
-- Proven by supabase/tests/2835_pcm_project_control_scope.test.sql. Rollback: rollback/2835_pcm_project_control_scope_down.sql

-- ── (a) billing steps ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.lock_wo_billing_step(p_step uuid) returns public.work_order_billing_steps
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org    uuid := public.auth_org_id();
  v_me     uuid := auth.uid();
  v_s      public.work_order_billing_steps;
  v_status public.work_order_status;
  v_pm     uuid;
  v_own    boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into v_s from public.work_order_billing_steps s where s.id = p_step and s.org_id = v_org;
  -- A step the caller may not read is "not found": the refusal never says a hidden step exists.
  if not found or not coalesce(public.wo_step_readable(v_s.assignee_id, v_s.owner_role_key, v_s.hidden_from_role_keys), false) then
    raise exception 'WBS_NOT_FOUND: billing step not found' using errcode = 'P0002';
  end if;
  -- Same row lock as transition_work_order and confirm_work_order_acceptance.
  select w.status into v_status from public.work_orders w where w.id = v_s.work_order_id and w.org_id = v_org for update;
  if v_status is distinct from 'Issued' then
    raise exception 'WBS_NOT_ISSUED: billing steps change only while the work order is issued' using errcode = '55000';
  end if;
  select * into v_s from public.work_order_billing_steps s where s.id = p_step for update;
  -- Every test below is folded to a strict boolean: a NULL (no named person, no role key) must never skip a refusal.
  v_own := coalesce(v_s.assignee_id = v_me, false) or public.wo_step_owner_matches(v_s.owner_role_key, v_s.project_id);
  if not (v_own or coalesce(public.actor_may_run_billing_steps(), false)) then
    raise exception 'WBS_NOT_YOURS: only the step''s person, a holder of its role or a person who runs billing steps can change it' using errcode = '42501';
  end if;
  if not v_own and coalesce(public.auth_role() = 'Project Manager', false)
     and not public.actor_holds_job_role('project_control_manager') then                                   -- mut:pcm_wbs_step
    select pr.project_manager_id into v_pm from public.projects pr where pr.id = v_s.project_id;
    if v_pm is distinct from v_me then
      raise exception 'WBS_NOT_PM: only the project''s manager can change this step' using errcode = '42501';
    end if;
  end if;
  return v_s;
end; $$;
revoke all on function public.lock_wo_billing_step(uuid) from public, anon, authenticated;


create or replace function public.add_work_order_step(p_work_order uuid, p_after_position integer, p_step jsonb) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org     uuid := public.auth_org_id();
  v_project uuid;
  v_status  public.work_order_status;
  v_pm      uuid;
  v_name    text; v_owner text; v_days numeric; v_opt boolean;
  v_n       int; v_k int; v_cur int; v_after int;
  v_row     record;
  v_new     public.work_order_billing_steps;
  v_first   public.work_order_billing_steps;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  -- Same row lock as transition_work_order and lock_wo_billing_step.
  select w.project_id, w.status into v_project, v_status from public.work_orders w where w.id = p_work_order and w.org_id = v_org for update;
  if not found then raise exception 'WBS_ORDER_NOT_FOUND: work order not found' using errcode = 'P0002'; end if;
  -- The organisation's switch: off until an Admin turns it on (2181).
  if not coalesce((select o.work_order_checklist_enabled from public.organizations o where o.id = v_org), false) then
    raise exception 'WBS_CHECKLIST_OFF: checklist editing is not switched on for this organisation' using errcode = '55000';
  end if;
  -- The run right: the same callers as the checklist's other writers. A Project Manager level person runs it only on a project they manage.
  if not coalesce(public.actor_may_run_billing_steps(), false) then
    raise exception 'WBS_STEP_ADD_RIGHT: only a person who runs billing steps can add a step to this checklist' using errcode = '42501';
  end if;
  if coalesce(public.auth_role() = 'Project Manager', false)
     and not public.actor_holds_job_role('project_control_manager') then                                   -- mut:pcm_wbs_add
    select pr.project_manager_id into v_pm from public.projects pr where pr.id = v_project;
    if v_pm is distinct from auth.uid() then
      raise exception 'WBS_STEP_ADD_PM: only the project''s manager can add a step to this checklist' using errcode = '42501';
    end if;
  end if;
  if v_status is distinct from 'Issued' then
    raise exception 'WBS_NOT_ISSUED: billing steps change only while the work order is issued' using errcode = '55000';
  end if;

  -- the step: a name, an optional owner job role (never a field account), an optional target and optional flag
  if p_step is null or jsonb_typeof(p_step) <> 'object' then
    raise exception 'WBS_STEP_NAME: every billing step needs a name of up to 120 characters' using errcode = '23514';
  end if;
  v_name := btrim(coalesce(p_step ->> 'name', ''));
  if v_name = '' or length(v_name) > 120 then
    raise exception 'WBS_STEP_NAME: every billing step needs a name of up to 120 characters' using errcode = '23514';
  end if;
  v_owner := nullif(btrim(coalesce(p_step ->> 'owner_role_key', '')), '');
  if v_owner is not null and not exists (select 1 from public.built_in_roles r where r.key = v_owner and not public.is_light_role_key(r.key)) then
    raise exception 'WBS_STEP_ROLE: choose an owner role from the organisation''s role list; a field account cannot own a billing step' using errcode = '23514';
  end if;
  v_days := null;
  if p_step ? 'target_days' and jsonb_typeof(p_step -> 'target_days') <> 'null' then
    if jsonb_typeof(p_step -> 'target_days') <> 'number' then
      raise exception 'WBS_STEP_DAYS: a step target is a whole number of days, 1 to 365' using errcode = '23514';
    end if;
    v_days := (p_step ->> 'target_days')::numeric;
    if v_days <> trunc(v_days) or v_days < 1 or v_days > 365 then
      raise exception 'WBS_STEP_DAYS: a step target is a whole number of days, 1 to 365' using errcode = '23514';
    end if;
  end if;
  v_opt := coalesce(case when jsonb_typeof(p_step -> 'optional') = 'boolean' then (p_step ->> 'optional')::boolean end, false);

  -- the list: a finished prefix, then the current step, then the steps not opened yet
  select count(*),
         count(*) filter (where s.done_on is not null or s.skipped_on is not null),
         min(s.position) filter (where s.done_on is null and s.skipped_on is null and s.started_on is not null)
    into v_n, v_k, v_cur
    from public.work_order_billing_steps s where s.work_order_id = p_work_order;
  if v_n >= 20 then
    raise exception 'WBS_STEP_SHAPE: a work order has at most 20 billing steps' using errcode = '22023';
  end if;
  -- a null place is the end of the list: a viewer who cannot see the last steps still appends after them (2181)
  v_after := coalesce(p_after_position, v_n);
  if v_after < 0 or v_after > v_n then
    raise exception 'WBS_STEP_SHAPE: position out of range' using errcode = '22023';
  end if;
  if v_after < coalesce(v_cur, v_k) then
    raise exception 'WBS_STEP_CLOSED: a new step goes after the current step' using errcode = '55000';
  end if;

  -- make room: the steps after the chosen place move down one, highest first ((work_order_id, position) is unique and not deferrable)
  for v_row in
    select s.id from public.work_order_billing_steps s
     where s.work_order_id = p_work_order and s.position > v_after
     order by s.position desc
  loop
    update public.work_order_billing_steps s set position = s.position + 1 where s.id = v_row.id;
  end loop;
  insert into public.work_order_billing_steps (org_id, work_order_id, project_id, position, name, owner_role_key, target_days, optional)
  values (v_org, p_work_order, v_project, v_after + 1, v_name, v_owner, v_days::smallint, v_opt)
  returning * into v_new;

  -- a list with no current step (none yet, or every step finished): the first open step is current from today and its people are told
  if v_cur is null then
    select * into v_first from public.work_order_billing_steps s
     where s.work_order_id = p_work_order and s.done_on is null and s.skipped_on is null and s.started_on is null
     order by s.position limit 1
       for update;
    if v_first.id is not null then
      update public.work_order_billing_steps s set started_on = public.native_org_today(v_org) where s.id = v_first.id returning * into v_first;
      perform public.notify_wo_step_opened(v_first);
    end if;
  end if;

  perform public.log_audit('wo_billing_step.add', v_org, auth.uid(), p_work_order,
    jsonb_build_object('step_id', v_new.id, 'position', v_new.position, 'name', v_name, 'owner_role_key', v_owner, 'after_position', v_after));
  return v_new.id;
end; $$;

-- ── (b) daily-report validation ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.dsr_may_validate(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $function$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin','Finance')
            or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid())
            or public.actor_has_role_capability('daily_report_validate')                       -- mut:rr_dsr_capability
            or (select public.actor_holds_job_role('project_control_manager')))), false)                  -- mut:pcm_dsr_validate
$function$
;
