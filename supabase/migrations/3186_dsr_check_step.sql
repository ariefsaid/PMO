-- Check before validation (second story of the daily sales epic, part (b): states, settings and rights).
-- New report status waiting_check. While the check step is on, a sent report waits for its check, a checker corrects its lines and marks it as checked, and
-- only then does it wait for validation (status submitted). The validator's return goes back to the check and clears the checked mark. The step is off until an
-- Admin turns it on: an organisation that changes no setting sees no change, apart from INV-3.
-- Settings on organizations (written only by set_daily_report_steps): the step, the job roles that enter (they add to the people who could enter), the job roles
-- that check (a non-empty list replaces the Engineer level and the project's own Project Manager, and Admin stays), and revenue for checkers (REQ-27, read by the
-- part that opens it). Turning the step off moves the waiting reports to validation. Turning it on moves the reports that wait for validation to the check.
-- The step is refused when nobody could check a report that somebody else entered.
-- daily_site_reports gains checked_by, checked_at, entered_by_ids and checked_by_ids. The two lists only grow (a trigger) and the table checks keep the
-- validator and the checker out of them (INV-3): saving a draft records the person among those who entered the report, and a person who saved the draft does
-- not validate the report. The lists start with the author, and for a report that is not validated also the people who created, sent or corrected it. dsr_check_step_on reads the setting (the lines migration answered false).
-- New: dsr_may_check, dsr_save_check, dsr_mark_checked, get_daily_report_steps, set_daily_report_steps, and the internal dsr_check_possible,
-- dsr_assert_may_check and dsr_item_label. Restated: dsr_may_enter, dsr_submit, dsr_withdraw, dsr_return, dsr_validate, daily_report_may_decide,
-- dsr_validation_queue, my_waiting_decisions, dsr_save_draft, get_dsr_validation_route, count_daily_reports_by_status (a column for the reports that wait), wo_daily_target_vs_actual,
-- wrp_figures, site_lost_time_by_cause, dsr_photo_addable, dsr_remove_paper_form_photo and notify_requester_dsr_returned.
-- Each restated body is the live body of its last migration (dsr_may_enter 1041, dsr_submit 3184, dsr_withdraw 1620, dsr_return 3181, dsr_validate 3184,
-- daily_report_may_decide 3181, dsr_validation_queue 3185, get_dsr_validation_route 3181, my_waiting_decisions 3182, dsr_save_draft 3182, count_daily_reports_by_status 3069,
-- wo_daily_target_vs_actual 2905, wrp_figures 1277, site_lost_time_by_cause 1388 plus its field guard, dsr_photo_addable 2938, dsr_remove_paper_form_photo 2968,
-- notify_requester_dsr_returned 1561), compared with the live bodies of a migrated database.
-- Test: supabase/tests/3186_dsr_check_step.test.sql. Rollback: rollback/3186_dsr_check_step_down.sql.

-- drops: dsr_validation_queue() | "when public.dsr_may_see_daily_revenue(d.project_id) then" | the revenue right is asked once for each project with a waiting report, and the row reads the answer
-- drops: dsr_may_enter(uuid) | "where p.id = p_project and p.org_id = public.auth_org_id()" | the caller is asked once, as the slow-sql guard requires
-- drops: dsr_may_enter(uuid) | "or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid()))), false)" | the job roles an Admin names add to the people who can enter
-- drops: dsr_submit(uuid) | "declare v_org uuid; r public.daily_site_reports; v_missing text[] := array[]::text[];" | the caller and the step setting are read once
-- drops: dsr_submit(uuid) | "if r.status = 'submitted' then return; end if;" | a report that waits for its check is sent already
-- drops: dsr_submit(uuid) | "update public.daily_site_reports set status = 'submitted', submitted_at = now(), updated_at = now() where id = r.id;" | the sent report goes to the check while the step is on, and the person who sends it is one of those who entered it
-- drops: dsr_withdraw(uuid) | "if r.status <> 'submitted' then raise exception 'only a sent report can be withdrawn' using errcode = '42501'; end if;" | a report that waits for its check can be withdrawn too
-- drops: dsr_withdraw(uuid) | "if r.author_id <> auth.uid() then raise exception 'only the author can withdraw this report' using errcode = '42501'; end if;" | the caller is asked once, as the slow-sql guard requires
-- drops: dsr_withdraw(uuid) | "update public.daily_site_reports set status = 'draft', submitted_at = null, updated_at = now() where id = r.id;" | a withdrawn report loses its checked mark
-- drops: dsr_return(uuid,text) | "declare v_org uuid; r public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, ''));" | the caller is read once
-- drops: dsr_return(uuid,text) | "if r.status <> 'submitted' then raise exception 'only a submitted report can be returned' using errcode = '42501'; end if;" | the checker returns a report that waits for its check
-- drops: dsr_return(uuid,text) | "update public.daily_site_reports set status = 'returned', returned_reason = v_reason, updated_at = now() where id = r.id;" | the validator's return goes to the check while the step is on
-- drops: get_dsr_validation_route(uuid) | "select r.org_id, r.author_id, r.status, r.project_id" | the people who entered or checked the report are read with it
-- drops: get_dsr_validation_route(uuid) | "into v_org, v_author, v_status, v_project" | the people who entered or checked the report are read with it
-- drops: get_dsr_validation_route(uuid) | "and pr.id <> v_author)" | INV-3: the route names nobody the queue would not list
-- drops: my_waiting_decisions() | "select g.project_id, g.work_order_id, g.is_author, g.is_foreman" | INV-3: the people who entered or checked a report are part of the key
-- drops: my_waiting_decisions() | "from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false))" | INV-3: the people who entered or checked a report are part of the key
-- drops: my_waiting_decisions() | "d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, d.id" | INV-3: the people who entered or checked a report are part of the key
-- drops: my_waiting_decisions() | "order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), d.id) g" | INV-3: the people who entered or checked a report are part of the key
-- drops: dsr_save_draft(jsonb) | "updated_at = now()" | whoever saves the draft is one of those who entered it
-- drops: wo_daily_target_vs_actual(uuid,date) | "select * into w from public.work_orders where id = p_work_order and org_id = public.auth_org_id();" | the caller is asked once, as the slow-sql guard requires
-- drops: wo_daily_target_vs_actual(uuid,date) | "(select count(*)::integer from public.daily_site_reports r where r.work_order_id = w.id and r.status = 'submitted'" | a report that waits for its check is pending too
-- drops: wrp_figures(uuid,date) | "where d.work_order_id = p_work_order and d.status = 'submitted' and d.superseded_at is null and d.archived_at is null)" | a report that waits for its check is pending too
-- drops: site_lost_time_by_cause(date,date,uuid,uuid) | "where d.org_id = v_org and d.archived_at is null and d.status in ('submitted', 'validated') and d.superseded_at is null" | a sent report counts while it waits for its check
-- drops: dsr_photo_addable(uuid,text) | "where d.id = p_report and d.org_id = public.auth_org_id() and public.is_active_member()" | the caller is asked once, as the slow-sql guard requires
-- drops: dsr_photo_addable(uuid,text) | "and (d.author_id = auth.uid() or public.dsr_may_enter(d.project_id))" | the caller is asked once, as the slow-sql guard requires
-- drops: dsr_photo_addable(uuid,text) | "and (d.status in ('draft','returned') or (d.status = 'submitted' and p_kind = 'paper_form'))), false);" | a report that waits for its check takes the paper form photo as a sent report does
-- drops: dsr_remove_paper_form_photo(uuid) | "select * into v from public.dsr_photos where id = p_photo and org_id = public.auth_org_id();" | the caller is asked once, as the slow-sql guard requires
-- drops: dsr_remove_paper_form_photo(uuid) | "if v_status <> 'submitted' or v.kind <> 'paper_form'" | a report that waits for its check keeps its paper form photo as a sent report does
-- drops: dsr_remove_paper_form_photo(uuid) | "or not (v.uploaded_by_id = auth.uid() or public.auth_role() = 'Admin') then" | the caller is asked once, as the slow-sql guard requires
-- drops: notify_requester_dsr_returned() | "if old.status is distinct from new.status and old.status = 'submitted' and new.status = 'returned' then" | the checker's return notifies the author as the validator's does
-- drops: dsr_check_step_on(uuid) | "select false" | the setting is read from the organisation
-- drops: count_daily_reports_by_status(uuid) | "returns table (draft bigint, submitted bigint, returned bigint, validated bigint)" | the count has a column for the reports that wait for their check
-- drops: count_daily_reports_by_status(uuid) | "select count(*) filter (where r.status = 'draft')," | the count has a column for the reports that wait for their check

-- ── settings of the organisation ──────────────────────────────────────────────────────────────────────
-- The check step is off until an Admin turns it on. The lists name built-in manager and officer job roles. They are written only by set_daily_report_steps.
alter table public.organizations
  add column daily_report_check_step boolean not null default false,
  add column daily_report_enter_roles text[] not null default '{}'::text[] check (cardinality(daily_report_enter_roles) <= 28),
  add column daily_report_check_roles text[] not null default '{}'::text[] check (cardinality(daily_report_check_roles) <= 28),
  add column dsr_checker_sees_revenue boolean not null default false;
comment on column public.organizations.daily_report_check_step is
  'When true a sent daily site report waits for a second person to check it before validation. Default false: reports go from send to validation as before. Written only through set_daily_report_steps.';
comment on column public.organizations.daily_report_enter_roles is
  'Built-in job role keys whose active holders may enter daily site reports, besides the people who could before (default empty). Written only through set_daily_report_steps.';
comment on column public.organizations.daily_report_check_roles is
  'Built-in job role keys whose active holders, and Admin, may check daily site reports. A non-empty list replaces the Engineer level and the project''s own Project Manager. Written only through set_daily_report_steps.';
comment on column public.organizations.dsr_checker_sees_revenue is
  'When true a checker sees the rates and revenue of the reports they check (REQ-27). Default false. Written only through set_daily_report_steps.';

create function public.guard_daily_report_step_roles()
  returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
declare v_enter text[]; v_check text[];
begin
  if new.daily_report_enter_roles is null or new.daily_report_check_roles is null
     or exists (select 1 from unnest(new.daily_report_enter_roles || new.daily_report_check_roles) as k
                 where k is null or not exists (select 1 from public.built_in_roles r where r.key = k and r.tier in ('manager', 'officer'))) then   -- mut:dsr_steps_valid
    raise exception 'DSR_STEPS_INVALID: choose manager or officer job roles from the built-in list' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct k order by k), '{}'::text[]) into v_enter from unnest(new.daily_report_enter_roles) as k;
  select coalesce(array_agg(distinct k order by k), '{}'::text[]) into v_check from unnest(new.daily_report_check_roles) as k;
  if (cardinality(v_enter) > 0 or cardinality(v_check) > 0) and new.built_in_roles_enabled is not true then   -- mut:dsr_steps_on
    raise exception 'DSR_STEPS_ROLE_OFF: turn on built-in roles before naming roles for the steps of a site report' using errcode = 'P0001';
  end if;
  new.daily_report_enter_roles := v_enter;
  new.daily_report_check_roles := v_check;
  return new;
end $$;
revoke all on function public.guard_daily_report_step_roles() from public, anon, authenticated;
create trigger trg_organizations_guard_daily_report_step_roles
  before insert or update of daily_report_enter_roles, daily_report_check_roles on public.organizations
  for each row execute function public.guard_daily_report_step_roles();

-- ── the report: status, check mark and people ─────────────────────────────────────────────────────────
alter table public.daily_site_reports drop constraint daily_site_reports_status_check;
alter table public.daily_site_reports add constraint daily_site_reports_status_check
  check (status in ('draft', 'waiting_check', 'submitted', 'validated', 'returned'));
alter table public.dsr_events drop constraint dsr_events_action_check;
alter table public.dsr_events add constraint dsr_events_action_check
  check (action in ('created','submitted','validated','returned','corrected','superseded','withdrawn','photo_removed','checked','moved_to_check','moved_to_validation','returned_to_check'));

alter table public.daily_site_reports
  add column checked_by uuid references public.profiles(id),
  add column checked_at timestamptz,
  add column entered_by_ids uuid[] not null default '{}'::uuid[],
  add column checked_by_ids uuid[] not null default '{}'::uuid[];
comment on column public.daily_site_reports.entered_by_ids is
  'Everyone who typed or saved the draft: the author and every other person who saved it. It only grows.';
comment on column public.daily_site_reports.checked_by_ids is
  'Everyone who saved a change at the check or marked the report as checked. It only grows and survives a return.';
-- Reports from before: the author entered them, and nobody checked them. A report that is not validated yet also counts the people who created, sent or
-- corrected it, taken from its history, so that none of them validates it. A validated report keeps the author only.
update public.daily_site_reports set entered_by_ids = array[author_id];
update public.daily_site_reports d
   set entered_by_ids = d.entered_by_ids || array(select distinct e.actor_id from public.dsr_events e
                                                   where e.report_id = d.id and e.action in ('created', 'submitted', 'corrected')
                                                     and e.actor_id is not null and e.actor_id <> d.author_id)
 where d.status <> 'validated';

-- The two lists only grow, and a new report names its author.
create function public.check_dsr_report_people() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if not (new.author_id = any (new.entered_by_ids)) then new.entered_by_ids := new.entered_by_ids || new.author_id; end if;
  elsif not (old.entered_by_ids <@ new.entered_by_ids and old.checked_by_ids <@ new.checked_by_ids) then   -- mut:dsr_people_grow
    raise exception 'the people of a report only grow' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.check_dsr_report_people() from public, anon, authenticated, service_role;
create trigger daily_site_reports_zz_people
  before insert or update of entered_by_ids, checked_by_ids on public.daily_site_reports
  for each row execute function public.check_dsr_report_people();

-- Added as not valid, then validated, to avoid a long lock.
alter table public.daily_site_reports
  add constraint daily_site_reports_checked_stamped check ((checked_by is null) = (checked_at is null)) not valid,
  add constraint daily_site_reports_validator_apart check (validated_by is null or not (validated_by = any (entered_by_ids) or validated_by = any (checked_by_ids))) not valid,   -- mut:dsr_validator_apart
  add constraint daily_site_reports_checker_apart check (checked_by is null or not (checked_by = any (entered_by_ids))) not valid;   -- mut:dsr_checker_apart
alter table public.daily_site_reports validate constraint daily_site_reports_checked_stamped;
alter table public.daily_site_reports validate constraint daily_site_reports_validator_apart;
alter table public.daily_site_reports validate constraint daily_site_reports_checker_apart;

-- ── who does each step ────────────────────────────────────────────────────────────────────────────────
-- The check step setting. The stub of the lines migration answered false.
create or replace function public.dsr_check_step_on(p_org uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select o.daily_report_check_step from public.organizations o where o.id = p_org), false)   -- mut:dsr_step_setting
$$;
revoke all on function public.dsr_check_step_on(uuid) from public, anon, authenticated, service_role;

-- The check right on one project. Admin always. An empty list: the fixed rights of the enter right (Engineer level, the project's own Project Manager).
-- A non-empty list replaces the fixed rights: the holders of the named job roles. The list counts only while built-in roles are on. A field account never checks.
create function public.dsr_may_check(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member() and not public.actor_is_light() and exists (
    select 1 from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project and p.org_id = (select public.auth_org_id())
       and ((select public.auth_role()) = 'Admin'
            or case when o.built_in_roles_enabled and cardinality(o.daily_report_check_roles) > 0
                    then public.actor_built_in_role() = any (o.daily_report_check_roles)   -- mut:dsr_check_named_replace
                    else ((select public.auth_role()) = 'Engineer'
                          or ((select public.auth_role()) = 'Project Manager' and p.project_manager_id = (select auth.uid()))) end)), false)
$$;
revoke all on function public.dsr_may_check(uuid) from public, anon, authenticated, service_role;

-- Can anybody check a report that somebody else entered? True when an active full account holds the check right and another active full account holds the
-- enter right. The caller of set_daily_report_steps asks it after the new settings are written.
create function public.dsr_check_possible(p_org uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  with o as (select o.built_in_roles_enabled and cardinality(o.daily_report_enter_roles) > 0 as named_enter,
                    o.built_in_roles_enabled and cardinality(o.daily_report_check_roles) > 0 as named_check,
                    o.daily_report_enter_roles as enter_roles, o.daily_report_check_roles as check_roles
               from public.organizations o where o.id = p_org),
  p as (select pr.id, pr.role, pr.built_in_role,
               exists (select 1 from public.projects x where x.org_id = pr.org_id and x.project_manager_id = pr.id) as manages
          from public.profiles pr
         where pr.org_id = p_org and pr.status = 'active' and not public.is_light_role_key(pr.built_in_role)),
  e as (select p.id from p cross join o
         where p.role in ('Admin', 'Engineer') or (p.role = 'Project Manager' and p.manages)
            or (o.named_enter and p.built_in_role = any (o.enter_roles))),
  c as (select p.id from p cross join o
         where p.role = 'Admin'
            or case when o.named_check then p.built_in_role = any (o.check_roles)
                    else p.role = 'Engineer' or (p.role = 'Project Manager' and p.manages) end)
  select exists (select 1 from c join e on e.id <> c.id)
$$;
revoke all on function public.dsr_check_possible(uuid) from public, anon, authenticated, service_role;

-- ── the rights at the check ───────────────────────────────────────────────────────────────────────────
-- The caller may check this report now: the right, the state and the people (REQ-16, REQ-19). The foreman with a login and everyone who typed or saved the
-- draft never check it, whatever the lists say.
create function public.dsr_assert_may_check(r public.daily_site_reports, p_uid uuid) returns void
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_uid uuid := p_uid;
begin
  if not public.dsr_may_check(r.project_id) then
    raise exception 'DSR_CHECK_ROLE: you cannot check site reports on this project' using errcode = '42501';
  end if;
  if r.status <> 'waiting_check' then
    raise exception 'DSR_CHECK_STATE: only a report that waits for its check can be checked' using errcode = '42501';   -- mut:dsr_check_state
  end if;
  if v_uid = r.author_id or v_uid = any (r.entered_by_ids) then   -- mut:dsr_check_entered
    raise exception 'DSR_CHECK_ENTERED: you entered this report, so you cannot check it' using errcode = '42501';
  end if;
  if exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = v_uid) then   -- mut:dsr_check_foreman
    raise exception 'DSR_CHECK_FOREMAN: you are the foreman named on this report, so you cannot check it' using errcode = '42501';
  end if;
end $$;
revoke all on function public.dsr_assert_may_check(public.daily_site_reports, uuid) from public, anon, authenticated, service_role;

-- The label of a contract item in the history of a line: its id and a text, no rate and no amount.
create function public.dsr_item_label(p_item uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', w.id, 'label', b.item_code || ' · ' || b.description)
    from public.work_order_lines w join public.boq_items b on b.id = w.boq_item_id where w.id = p_item
$$;
revoke all on function public.dsr_item_label(uuid) from public, anon, authenticated, service_role;

-- ── the checker's save (REQ-13, REQ-16, REQ-17) ───────────────────────────────────────────────────────
-- p_lines is a list of lines. A line with an id changes that line: the keys it carries change (work_order_line_id, sub_stage, quantity, unit, removed), the keys
-- it leaves out keep their value. A line without an id is a new line of origin checker, with an empty reported quantity. The function never deletes a line. A removed
-- line stays with quantity 0 and comes back with removed = false. It returns the new revision of the report.
create function public.dsr_save_check(p_report uuid, p_expected_revision timestamptz, p_lines jsonb) returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); r public.daily_site_reports; e jsonb; m jsonb; o public.dsr_progress_lines; v_n integer := 0;
  v_id uuid; v_ids uuid[] := '{}'::uuid[]; v_changed boolean := false; v_line uuid; v_unit text; v_qty numeric; v_stage text; v_desc text;
  v_removed boolean; v_pos integer; v_new uuid; v_back jsonb; v_rev timestamptz;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then
    raise exception 'lines must be a list of at most 500 lines' using errcode = '22023';
  end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  perform public.dsr_assert_may_check(r, v_uid);
  if p_expected_revision is null or r.updated_at is distinct from p_expected_revision then
    raise exception 'DSR_STALE: read the report again before saving it' using errcode = 'DS002';   -- mut:dsr_check_stale
  end if;

  for e in select * from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    if jsonb_typeof(e) <> 'object' then raise exception 'progress line % is not an object', v_n using errcode = '22023'; end if;
    v_id := null;
    begin v_id := nullif(e->>'id', '')::uuid; exception when others then
      raise exception 'progress line % has a malformed id', v_n using errcode = '22023'; end;

    if v_id is null then
      -- A line the checker adds: a contract item, or a description with a unit and a quantity (the step is on). Reported quantity empty.
      select c.o_line, c.o_unit into v_line, v_unit from public.dsr_check_progress_item(r, e, v_n) c;
      v_desc := public.dsr_check_progress_description(e, v_n, v_line is not null);
      if v_line is null and nullif(btrim(coalesce(e->>'quantity', '')), '') is null then v_qty := null;
      else v_qty := public.dsr_check_line_quantity('progress line', e, v_n); end if;
      v_stage := nullif(btrim(coalesce(e->>'sub_stage', '')), '');
      select coalesce(max(x.position), 0) + 1 into v_pos from public.dsr_progress_lines x where x.report_id = r.id;
      insert into public.dsr_progress_lines (org_id, report_id, position, work_order_line_id, sub_stage, quantity, unit, description, origin)
      values (r.org_id, r.id, v_pos, v_line, v_stage, v_qty, v_unit, v_desc, 'checker') returning id into v_new;
      v_ids := v_ids || v_new;
      perform public.dsr_record_line_change(v_new, 'added', 'checker', null,
        jsonb_build_object('item', public.dsr_item_label(v_line), 'quantity', v_qty, 'description', v_desc));
      v_changed := true;
      continue;
    end if;

    select * into o from public.dsr_progress_lines x where x.id = v_id and x.report_id = r.id for update;   -- mut:dsr_check_line_report
    if o.id is null then raise exception 'DSR_LINE_UNKNOWN: progress line % is not a line of this report', v_n using errcode = '23503'; end if;
    if v_id = any(v_ids) then raise exception 'progress line % repeats a line id', v_n using errcode = '22023'; end if;
    v_ids := v_ids || v_id;
    v_removed := o.removed;
    if e ? 'removed' and jsonb_typeof(e->'removed') <> 'null' then
      begin v_removed := (e->>'removed')::boolean; exception when others then
        raise exception 'progress line % has a malformed removed flag', v_n using errcode = '22023'; end;
    end if;

    if v_removed then
      -- Removed: the line stays with quantity 0 and its reported quantity.
      if not o.removed then
        update public.dsr_progress_lines set removed = true, quantity = case when quantity is null then null else 0 end where id = o.id;
        perform public.dsr_record_line_change(o.id, 'removed', 'checker', jsonb_build_object('removed', false, 'quantity', o.quantity),
          jsonb_build_object('removed', true, 'quantity', case when o.quantity is null then null else 0 end));
        v_changed := true;
      end if;
      continue;
    end if;

    -- The values after the save: what the payload carries over what the line has. A restored line takes the quantity it had when it was removed.
    m := jsonb_build_object('work_order_line_id', o.work_order_line_id, 'sub_stage', o.sub_stage, 'quantity', o.quantity, 'unit', o.unit);
    if o.removed then
      select c.old_value->'quantity' into v_back from public.dsr_line_changes c
       where c.line_id = o.id and c.field = 'removed' order by c.changed_at desc, c.id desc limit 1;
      m := m || jsonb_build_object('quantity', coalesce(v_back, to_jsonb(o.reported_quantity), 'null'::jsonb));
    end if;
    m := m || (e - 'id' - 'removed');
    select c.o_line, c.o_unit into v_line, v_unit from public.dsr_check_progress_item(r, m, v_n) c;
    if v_line is null and o.description is null then
      raise exception 'progress line % needs a contract item or a description', v_n using errcode = '23514';
    end if;
    if v_line is null and nullif(btrim(coalesce(m->>'quantity', '')), '') is null then v_qty := null;
    else v_qty := public.dsr_check_line_quantity('progress line', m, v_n); end if;
    v_stage := nullif(btrim(coalesce(m->>'sub_stage', '')), '');

    if o.removed or o.work_order_line_id is distinct from v_line or o.sub_stage is distinct from v_stage
       or o.quantity is distinct from v_qty or o.unit is distinct from v_unit then
      if o.removed then
        perform public.dsr_record_line_change(o.id, 'restored', 'checker', jsonb_build_object('removed', true, 'quantity', o.quantity),
          jsonb_build_object('removed', false, 'quantity', v_qty));
      elsif o.quantity is distinct from v_qty then
        perform public.dsr_record_line_change(o.id, 'quantity', 'checker', to_jsonb(o.quantity), to_jsonb(v_qty));
      end if;
      if o.work_order_line_id is distinct from v_line then
        perform public.dsr_record_line_change(o.id, 'item', 'checker', public.dsr_item_label(o.work_order_line_id), public.dsr_item_label(v_line));
      end if;
      if o.sub_stage is distinct from v_stage then perform public.dsr_record_line_change(o.id, 'stage', 'checker', to_jsonb(o.sub_stage), to_jsonb(v_stage)); end if;
      if o.unit is distinct from v_unit then perform public.dsr_record_line_change(o.id, 'unit', 'checker', to_jsonb(o.unit), to_jsonb(v_unit)); end if;
      update public.dsr_progress_lines set work_order_line_id = v_line, sub_stage = v_stage, quantity = v_qty, unit = v_unit, removed = false where id = o.id;
      v_changed := true;
    end if;
  end loop;

  if not v_changed then return r.updated_at; end if;
  update public.daily_site_reports
     set updated_at = clock_timestamp(),
         checked_by_ids = case when v_uid = any (checked_by_ids) then checked_by_ids else checked_by_ids || v_uid end   -- mut:dsr_check_people
   where id = r.id returning updated_at into v_rev;
  return v_rev;
end $$;
revoke all on function public.dsr_save_check(uuid, timestamptz, jsonb) from public, anon;
grant execute on function public.dsr_save_check(uuid, timestamptz, jsonb) to authenticated;

-- ── mark as checked (REQ-15, REQ-18, REQ-43) ─────────────────────────────────────────────────────────
-- The checker marks the report as checked, from the revision they last read. One reason covers the changes of the round. A line with a quantity needs its item.
create function public.dsr_mark_checked(p_report uuid, p_expected_revision timestamptz, p_reason text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_uid uuid := auth.uid(); r public.daily_site_reports; l record; v_reason text := btrim(coalesce(p_reason, '')); v_round integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if char_length(v_reason) > 500 then raise exception 'the reason is at most 500 characters' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  perform public.dsr_assert_may_check(r, v_uid);
  if p_expected_revision is null or r.updated_at is distinct from p_expected_revision then
    raise exception 'DSR_STALE: read the report again before saving it' using errcode = 'DS002';   -- mut:dsr_mark_stale
  end if;
  -- REQ-18: a changed report needs its reason. The round starts at each send and at each check, so earlier changes no longer ask for one.
  select count(*)::integer into v_round from public.dsr_events ev where ev.report_id = r.id and ev.action in ('submitted', 'checked');
  if v_reason = '' and exists (select 1 from public.dsr_line_changes c where c.report_id = r.id and c.party = 'checker' and c.round = v_round) then   -- mut:dsr_check_reason
    raise exception 'DSR_CHECK_REASON: give a reason for the changes before you mark the report as checked' using errcode = '22023';
  end if;
  -- REQ-43: a line with a quantity above 0 needs its contract item. The refusal names the line.
  for l in select * from public.dsr_progress_lines where report_id = r.id and work_order_line_id is null and coalesce(quantity, 0) > 0 order by position limit 1 loop   -- mut:dsr_check_item_needed
    raise exception 'DSR_LINE_NEEDS_ITEM: progress line % has a quantity and no contract item', l.position using errcode = '23514',
      detail = jsonb_build_object('line', l.position::text, 'name', coalesce(l.description, ''))::text;
  end loop;
  update public.daily_site_reports
     set status = 'submitted', checked_by = v_uid, checked_at = now(), updated_at = clock_timestamp(),
         checked_by_ids = case when v_uid = any (checked_by_ids) then checked_by_ids else checked_by_ids || v_uid end
   where id = r.id;
  perform public.dsr_log(r.id, v_org, 'checked', nullif(v_reason, ''));
end $$;
revoke all on function public.dsr_mark_checked(uuid, timestamptz, text) from public, anon;
grant execute on function public.dsr_mark_checked(uuid, timestamptz, text) to authenticated;

-- ── the settings (REQ-14, REQ-27) ────────────────────────────────────────────────────────────────────
-- The settings the screens read, in one value. Every active full member reads it.
create function public.get_daily_report_steps() returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare o public.organizations;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into o from public.organizations where id = (select public.auth_org_id());
  return jsonb_build_object('check_step', o.daily_report_check_step, 'enter_roles', to_jsonb(o.daily_report_enter_roles),
    'check_roles', to_jsonb(o.daily_report_check_roles), 'validate_roles', to_jsonb(o.daily_report_validate_roles),
    'checker_sees_revenue', o.dsr_checker_sees_revenue, 'built_in_roles_enabled', o.built_in_roles_enabled);
end $$;
revoke all on function public.get_daily_report_steps() from public, anon;
grant execute on function public.get_daily_report_steps() to authenticated;

-- An Admin turns the check step on or off, names the job roles that enter and check, and decides whether checkers see revenue. Turning the step off moves the
-- reports that wait for a check to validation. Turning it on moves the reports that wait for validation to the check and clears their checked mark. It refuses
-- "on" when nobody could check a report that somebody else entered. It returns the settings as get_daily_report_steps does.
create function public.set_daily_report_steps(p_check_step boolean, p_enter_roles text[], p_check_roles text[], p_checker_sees_revenue boolean) returns jsonb
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); o public.organizations; rr record; v_enter text[]; v_check text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then   -- mut:dsr_steps_admin
    raise exception 'DSR_STEPS_ADMIN: only an Admin can set who enters, checks and validates daily site reports' using errcode = '42501';
  end if;
  if p_check_step is null or p_checker_sees_revenue is null or p_enter_roles is null or p_check_roles is null
     or exists (select 1 from unnest(p_enter_roles || p_check_roles) as k
                 where k is null or not exists (select 1 from public.built_in_roles r where r.key = k and r.tier in ('manager', 'officer'))) then   -- mut:dsr_steps_valid
    raise exception 'DSR_STEPS_INVALID: choose manager or officer job roles from the built-in list' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct k order by k), '{}'::text[]) into v_enter from unnest(p_enter_roles) as k;
  select coalesce(array_agg(distinct k order by k), '{}'::text[]) into v_check from unnest(p_check_roles) as k;
  if (cardinality(v_enter) > 0 or cardinality(v_check) > 0) and not public.org_built_in_roles_enabled(v_org) then   -- mut:dsr_steps_on
    raise exception 'DSR_STEPS_ROLE_OFF: turn on built-in roles before naming roles for the steps of a site report' using errcode = 'P0001';
  end if;
  select * into o from public.organizations where id = v_org for update;
  update public.organizations set daily_report_check_step = p_check_step, daily_report_enter_roles = v_enter, daily_report_check_roles = v_check,
         dsr_checker_sees_revenue = p_checker_sees_revenue where id = v_org;
  if p_check_step and not public.dsr_check_possible(v_org) then   -- mut:dsr_steps_nobody
    raise exception 'DSR_CHECK_NOBODY: nobody could check a report that somebody else entered with these settings' using errcode = 'P0001';
  end if;
  -- The reports that wait move in the same transaction. The row locks of the update make a validation in flight finish first or see the new status.
  if o.daily_report_check_step and not p_check_step then
    for rr in update public.daily_site_reports set status = 'submitted', checked_by = null, checked_at = null, updated_at = clock_timestamp()
               where org_id = v_org and status = 'waiting_check' returning id loop   -- mut:dsr_steps_move_off
      perform public.dsr_log(rr.id, v_org, 'moved_to_validation', null);
    end loop;
  elsif p_check_step and not o.daily_report_check_step then
    for rr in update public.daily_site_reports set status = 'waiting_check', checked_by = null, checked_at = null, updated_at = clock_timestamp()
               where org_id = v_org and status = 'submitted' returning id loop   -- mut:dsr_steps_move_on
      perform public.dsr_log(rr.id, v_org, 'moved_to_check', null);
    end loop;
  end if;
  perform public.log_audit('daily_site_reports.steps', v_org, auth.uid(), v_org,
    jsonb_build_object('check_step', p_check_step, 'enter_roles', v_enter, 'check_roles', v_check, 'checker_sees_revenue', p_checker_sees_revenue));
  return public.get_daily_report_steps();
end $$;
revoke all on function public.set_daily_report_steps(boolean, text[], text[], boolean) from public, anon;
grant execute on function public.set_daily_report_steps(boolean, text[], text[], boolean) to authenticated;

-- ── submit, return, validate and the readers of status ────────────────────────────────────────────────
create or replace function public.dsr_may_enter(p_project uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member() and exists (
    select 1 from public.projects p
     where p.id = p_project and p.org_id = (select public.auth_org_id())
       and (public.auth_role() in ('Admin','Engineer')
            or ((select public.auth_role()) = 'Project Manager' and p.project_manager_id = (select auth.uid()))
            or exists (select 1 from public.organizations o where o.id = p.org_id and o.built_in_roles_enabled   -- mut:dsr_enter_named
                        and public.actor_built_in_role() = any (o.daily_report_enter_roles)))), false)
$$;

create or replace function public.dsr_submit(p_report uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; v_missing text[] := array[]::text[]; v_uid uuid := auth.uid(); v_step boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  -- The organisation row is read first, in the order set_daily_report_steps takes it: a send in flight finishes before the step changes, or sees the new step.
  perform 1 from public.organizations where id = v_org for share;   -- mut:dsr_submit_share
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status in ('submitted', 'waiting_check') then return; end if;
  if r.status not in ('draft','returned') then raise exception 'only a draft or returned report can be submitted' using errcode = '42501'; end if;
  if r.author_id <> (select auth.uid()) and not public.dsr_may_enter(r.project_id) then
    raise exception 'you cannot submit this report' using errcode = '42501';
  end if;
  -- An empty report is refused, and the answer names what a report can carry. The screen words it in the reader's language
  -- from the missing-part tokens after the colon; the message itself is never shown.
  if not exists (select 1 from public.dsr_progress_lines where report_id = r.id and not removed)
     and (r.start_time is null or r.end_time is null)
     and not exists (select 1 from public.dsr_photos where report_id = r.id)
     and not exists (select 1 from public.dsr_consumables where report_id = r.id)
     and not exists (select 1 from public.dsr_idle_periods where report_id = r.id) then
    v_missing := array['progress', 'hours', 'photo'];
    raise exception 'dsr_empty: %', array_to_string(v_missing, ',') using errcode = 'DS001';
  end if;
  -- The first submit of a line stores its quantity as the reported quantity. A line sent before keeps the first one, so a resubmit changes nothing here.
  update public.dsr_progress_lines set reported_quantity = quantity, reported_unit = unit, reported_at = now()   -- mut:dsr_submit_stamp
   where report_id = r.id and origin = 'author' and reported_at is null;
  -- REQ-15: while the check step is on, a sent report waits for its check. New content, new check: the checked mark is cleared.
  v_step := public.dsr_check_step_on(v_org);
  update public.daily_site_reports set status = case when v_step then 'waiting_check' else 'submitted' end,   -- mut:dsr_submit_to_check
         submitted_at = now(), updated_at = now(), checked_by = null, checked_at = null,
         entered_by_ids = case when v_uid = any (entered_by_ids) then entered_by_ids else entered_by_ids || v_uid end where id = r.id;
  perform public.dsr_log(r.id, v_org, 'submitted', null);
end $$;

create or replace function public.dsr_withdraw(p_report uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status = 'draft' then return; end if;
  if r.status not in ('submitted', 'waiting_check') then raise exception 'only a sent report can be withdrawn' using errcode = '42501'; end if;
  if r.author_id <> (select auth.uid()) then raise exception 'only the author can withdraw this report' using errcode = '42501'; end if;
  update public.daily_site_reports set status = 'draft', submitted_at = null, checked_by = null, checked_at = null, updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'withdrawn', null);
end $$;

create or replace function public.dsr_return(p_report uuid, p_reason text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.daily_site_reports; v_reason text := btrim(coalesce(p_reason, '')); v_uid uuid := auth.uid();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  -- The organisation row is read first, in the order set_daily_report_steps takes it: a return in flight finishes before the step changes, or sees the new step.
  perform 1 from public.organizations where id = v_org for share;   -- mut:dsr_return_share
  if char_length(v_reason) not between 1 and 500 then raise exception 'a reason is required to return a report' using errcode = '22023'; end if;
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status not in ('submitted', 'waiting_check') then raise exception 'only a submitted report can be returned' using errcode = '42501'; end if;
  -- INV-3: the named foreman is refused exactly where the author is.
  if exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = (select auth.uid())) then raise exception 'you cannot return this report' using errcode = '42501'; end if;   -- mut:dsr_return_foreman
  -- REQ-21: the checker returns a report that waits for its check to its author. The people who may not check it may not return it.
  if r.status = 'waiting_check' then
    if not public.dsr_may_check(r.project_id) or v_uid = r.author_id or v_uid = any (r.entered_by_ids) then   -- mut:dsr_return_checker
      raise exception 'you cannot return this report' using errcode = '42501';
    end if;
    update public.daily_site_reports set status = 'returned', returned_reason = v_reason, checked_by = null, checked_at = null, updated_at = now() where id = r.id;
    perform public.dsr_log(r.id, v_org, 'returned', v_reason);
    return;
  end if;
  if r.author_id = (select auth.uid()) or not (public.dsr_may_validate(r.project_id)
                                      or public.dsr_supervisor_validates_wo(v_org, auth.uid(), r.work_order_id)) then   -- mut:ss_dsr_return
    raise exception 'you cannot return this report' using errcode = '42501';
  end if;
  -- INV-3: whoever entered, saved or checked the report never decides it as validator.
  if v_uid = any (r.entered_by_ids) or v_uid = any (r.checked_by_ids) then raise exception 'you cannot return this report' using errcode = '42501'; end if;   -- mut:dsr_return_parties
  -- REQ-21: while the check step is on, the validator sends the report back to the check and the checked mark clears.
  if public.dsr_check_step_on(v_org) then
    update public.daily_site_reports set status = 'waiting_check', returned_reason = v_reason, checked_by = null, checked_at = null, updated_at = clock_timestamp() where id = r.id;   -- mut:dsr_return_to_check
    perform public.dsr_log(r.id, v_org, 'returned_to_check', v_reason);
  else
    update public.daily_site_reports set status = 'returned', returned_reason = v_reason, checked_by = null, checked_at = null, updated_at = now() where id = r.id;   -- mut:dsr_return_clears
    perform public.dsr_log(r.id, v_org, 'returned', v_reason);
  end if;
end $$;

create or replace function public.dsr_validate(p_report uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare v_org uuid; v_uid uuid := auth.uid(); r public.daily_site_reports; l record; v record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  select * into r from public.daily_site_reports where id = p_report and org_id = v_org for update;
  if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
  if r.status <> 'submitted' then raise exception 'only a submitted report can be validated' using errcode = '42501'; end if;
  -- FR-DSR-015: separation of duties, no sole-user exception.
  if not public.daily_report_may_decide(r.id) then
    if r.author_id = v_uid then
      raise exception 'the author of a report cannot validate it' using errcode = '42501';
    end if;
    -- INV-3: the foreman named on the report never validates it, whatever right they hold.
    if exists (select 1 from public.people fp where fp.id = r.foreman_person_id and fp.profile_id = v_uid) then
      raise exception 'the foreman named on a report cannot validate it' using errcode = '42501';   -- mut:dsr_validate_foreman
    end if;
    -- INV-3: whoever typed or saved the report, and whoever saved a change at its check or marked it as checked, never validates it.
    if v_uid = any (r.entered_by_ids) then raise exception 'DSR_VALIDATE_ENTERED: you entered this report, so you cannot validate it' using errcode = '42501'; end if;   -- mut:dsr_validate_entered
    if v_uid = any (r.checked_by_ids) then raise exception 'DSR_VALIDATE_CHECKED: you checked or changed this report, so you cannot validate it' using errcode = '42501'; end if;   -- mut:dsr_validate_checked
    raise exception 'you cannot validate site reports on this project' using errcode = '42501';
  end if;
  -- REQ-15: while the check step is on, a report nobody has checked is not validated.
  if public.dsr_check_step_on(v_org) and r.checked_by is null then
    raise exception 'DSR_NOT_CHECKED: this report has no check yet' using errcode = '23514';   -- mut:dsr_validate_checked_needed
  end if;
  -- OD-DSR-4: the paper form's photo is the evidence.
  if not exists (select 1 from public.dsr_photos ph where ph.report_id = r.id and ph.kind = 'paper_form'
                 and public.dsr_photo_stored(ph.file_path)) then
    raise exception 'a photo of the paper form is required to validate' using errcode = '23514';
  end if;
  -- FR-DSR-011: freeze the rate in force on the work date.
  -- REQ-20: a quantity with no contract item earns nothing and blocks validation. The refusal names the line.
  for l in select * from public.dsr_progress_lines where report_id = r.id and work_order_line_id is null and coalesce(quantity, 0) > 0 order by position limit 1 loop   -- mut:dsr_validate_item_needed
    raise exception 'DSR_LINE_NEEDS_ITEM: progress line % has a quantity and no contract item', l.position using errcode = '23514',
      detail = jsonb_build_object('line', l.position::text, 'name', coalesce(l.description, ''))::text;
  end loop;
  for l in select * from public.dsr_progress_lines where report_id = r.id loop
    if l.work_order_line_id is null or coalesce(l.quantity, 0) = 0 then
      -- An activity line or a removed line earns 0, so no reader counts it as unrated.
      update public.dsr_progress_lines set frozen_rate = null, frozen_rate_id = null, frozen_rate_source = null, frozen_amount = 0, frozen_at = now()
       where id = l.id;
      continue;
    end if;
    select * into v from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, r.variant_id, r.work_date, r.area_id);
    update public.dsr_progress_lines set frozen_rate = v.rate, frozen_rate_id = v.rate_id, frozen_rate_source = v.source,
           frozen_amount = case when v.rate is null then null else public.dsr_line_amount(l.quantity, v.rate) end, frozen_at = now()
     where id = l.id;
  end loop;
  update public.daily_site_reports set status = 'validated', validated_by = v_uid, validated_at = now(), updated_at = now() where id = r.id;
  perform public.dsr_log(r.id, v_org, 'validated', null);
  if r.supersedes_id is not null then
    update public.daily_site_reports set superseded_at = now() where id = r.supersedes_id and superseded_at is null;
    perform public.dsr_log(r.supersedes_id, v_org, 'superseded', r.correction_reason);
  end if;
end $function$;

create or replace function public.daily_report_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.daily_site_reports d
     where d.id = p_record and d.org_id = (select public.auth_org_id())
       and d.author_id is distinct from (select auth.uid())
       and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))   -- mut:dsr_decide_parties
       and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))                          -- mut:dsr_foreman_never
       and (public.dsr_may_validate(d.project_id)
            or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))            -- mut:ss_dsr_default
  );
$$;

CREATE OR REPLACE FUNCTION public.dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare v_readable uuid[];
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  -- The revenue right is asked once for each project that has a report waiting, not once for each report (the same answer, at a third of the cost).
  select coalesce(array_agg(j.project_id), '{}'::uuid[]) into v_readable from (select distinct d0.project_id from public.daily_site_reports d0
    where d0.org_id = (select public.auth_org_id()) and d0.status = 'submitted' and d0.archived_at is null offset 0) j
   where public.dsr_may_see_daily_revenue(j.project_id);                                              -- mut:ds_queue_revenue_gate
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when d.project_id = any (v_readable) then
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and l.work_order_line_id is not null and l.quantity > 0 and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
         greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1),
         not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id
                      where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id
                        and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = pr.id)   -- mut:dsr_foreman_validator_count
                        and pr.id <> all (d.entered_by_ids || d.checked_by_ids)
                        and not public.is_light_role_key(pr.built_in_role)
                        and (pr.role in ('Admin','Finance')
                             or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)
                             or public.dsr_fills_validate_role(d.org_id, pr.id)  -- mut:dsr_validate_org_role
                             or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = (select public.auth_org_id()) and d.status = 'submitted' and d.archived_at is null
     and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))            -- mut:dsr_foreman_queue
     and d.author_id is distinct from (select auth.uid())                                          -- mut:rsd_queue_author
     and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))   -- mut:dsr_queue_parties
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
   order by d.submitted_at, d.id;
end $function$;

create or replace function public.get_dsr_validation_route(p_report_id uuid)
  returns jsonb
  language plpgsql
  stable
  security invoker
  set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid            uuid := auth.uid();
  v_org            uuid;
  v_author         uuid;
  v_status         text;
  v_project        uuid;
  v_pm             uuid;
  v_pm_found       boolean := false;
  v_pm_name        text;
  v_pm_role        public.user_role;
  v_pm_active      boolean := false;
  v_pm_light       boolean := true;
  v_finance_admin  boolean;
  v_validate_roles text[];
  v_foreman        uuid;
  v_parties        uuid[];
begin
  if v_uid is null or not coalesce(public.is_active_member(), false) then
    raise exception 'your account is not an active member of this organisation, so it cannot read a validation route'
      using errcode = '42501';
  end if;

  select r.org_id, r.author_id, r.status, r.project_id, r.entered_by_ids || r.checked_by_ids
    into v_org, v_author, v_status, v_project, v_parties
    from public.daily_site_reports r
   where r.id = p_report_id;

  if v_org is null or v_status is distinct from 'submitted' then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  -- INV-3: the login of the foreman named on the report. The people rows stay closed to this caller: the helper answers this one id.
  v_foreman := public.dsr_report_foreman_profile(p_report_id);

  select p.project_manager_id into v_pm
    from public.projects p
   where p.id = v_project and p.org_id = v_org;
  if not found then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  if v_pm is not null then
    select pr.full_name, pr.role, (pr.status = 'active'), public.is_light_role_key(pr.built_in_role)
      into v_pm_name, v_pm_role, v_pm_active, v_pm_light
      from public.profiles pr
     where pr.id = v_pm and pr.org_id = v_org;
    v_pm_found := found;
  end if;

  -- 2825: the effective validator keys (the Admin's list, else the default), naming only keys an eligible active
  -- member fills — the Admin's list by the held key, the default by held key or base level. Inlined because this
  -- function is security invoker: holds_job_role and the two definer helpers are not executable by the caller (1840).
  select coalesce(array_agg(distinct k order by k), '{}'::text[])
    into v_validate_roles
    from public.organizations o
    cross join lateral unnest(case when cardinality(o.daily_report_validate_roles) > 0
                                   then o.daily_report_validate_roles
                                   else array['project_control_manager', 'quantity_surveyor', 'site_supervisor']::text[] end) k  -- mut:rsd_dsr_default_keys
   where o.id = v_org
     and exists (
       select 1
         from public.profiles pr
        where pr.org_id = v_org
          and pr.status = 'active'
          and pr.id <> v_author
          and pr.id <> all (v_parties)                     -- mut:dsr_route_parties_role
          and pr.id is distinct from v_foreman             -- mut:dsr_route_foreman_role
          and not public.is_light_role_key(pr.built_in_role)
          and ((cardinality(o.daily_report_validate_roles) > 0 and pr.built_in_role = k)
               or (cardinality(o.daily_report_validate_roles) = 0
                   and (pr.built_in_role = k
                        or (pr.built_in_role is null and k <> 'site_supervisor' and pr.role = public.built_in_role_base(k))))));  -- mut:dsr_route_validate_roles, mut:ss_route_held

  if v_pm_found
     and v_pm_role = 'Project Manager'
     and v_pm_active
     and not v_pm_light
     and v_pm is distinct from v_author
     and v_pm <> all (v_parties)                      -- mut:dsr_route_parties_pm
     and v_pm is distinct from v_foreman              -- mut:dsr_route_foreman_pm
     and btrim(coalesce(v_pm_name, '')) <> '' then
    return jsonb_build_object(
      'approvers', jsonb_build_array(
        jsonb_build_object('id', v_pm, 'name', v_pm_name, 'role', v_pm_role::text)),
      'route_kind', 'project_manager')
      || case when cardinality(v_validate_roles) > 0
              then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
              else '{}'::jsonb end;
  end if;

  select exists (
    select 1
      from public.profiles pr
     where pr.org_id = v_org
       and pr.status = 'active'
       and pr.role in ('Admin', 'Finance')
       and not public.is_light_role_key(pr.built_in_role)
       and pr.id is distinct from v_foreman            -- mut:dsr_route_foreman_admin
       and pr.id <> v_author
       and pr.id <> all (v_parties))                   -- mut:dsr_route_parties_admin
    into v_finance_admin;

  return jsonb_build_object(
    'approvers', '[]'::jsonb,
    'route_kind', case
      when v_finance_admin then 'finance_admin'
      when cardinality(v_validate_roles) > 0 then 'job_roles'
      else 'nobody'
    end)
    || case when cardinality(v_validate_roles) > 0
            then jsonb_build_object('validate_roles', to_jsonb(v_validate_roles))
            else '{}'::jsonb end;
end $$;

create or replace function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
  v_persons uuid[] := (select coalesce(array_agg(pe.id), '{}'::uuid[]) from public.people pe where pe.profile_id = v_uid);   -- the caller's own person ids, read once
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author, g.is_foreman, g.is_party
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo); INV-3: the foreman is part of the key
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, (v_uid = any (d.entered_by_ids || d.checked_by_ids)) as is_party, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at
    from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
                  and dr_ok.is_foreman = coalesce(d.foreman_person_id = any(v_persons), false)   -- mut:dsr_waiting_foreman_key
                  and dr_ok.is_party = (v_uid = any (d.entered_by_ids || d.checked_by_ids))   -- mut:dsr_waiting_party_key
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     -- 3182: one row for each work order and date: the earliest original report of the day is the record that opens.
     and not exists (select 1 from public.daily_site_reports e where e.org_id = v_org and e.work_order_id = dr.work_order_id and e.work_date = dr.work_date
                      and e.supersedes_id is null and e.archived_at is null and (e.created_at, e.id) < (dr.created_at, dr.id))
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and public.actor_sees_spend(p.project_id, p.requested_by_id)                                       -- mut:opm_recv_wait
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as waiting(kind, record_id, project_id, title, created_at)
   order by waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;
end; $$;

CREATE OR REPLACE FUNCTION public.dsr_save_draft(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_req uuid; v_wo record; v_date date; r public.daily_site_reports;
  v_variant uuid; v_weather uuid; v_start time; v_end time; v_crew uuid; v_person uuid; v_area uuid;
  v_expected timestamptz;
  v_foreman uuid; v_existing uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'report must be an object' using errcode = '22023'; end if;
  begin v_id := (p->>'id')::uuid; v_req := (p->>'client_request_id')::uuid; v_variant := (p->>'variant_id')::uuid;
        v_weather := (p->>'weather_id')::uuid; v_start := (p->>'start_time')::time; v_end := (p->>'end_time')::time;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- The link is optional and a payload without the keys leaves it as it is (a queued older client never wipes it).
  begin v_crew := (p->>'crew_id')::uuid; v_person := (p->>'person_id')::uuid; v_area := (p->>'area_id')::uuid;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- 3008: an optional revision the caller last read (the report's updated_at). Absent = the old behaviour, so an older client is unchanged.
  begin v_expected := (p->>'expected_revision')::timestamptz;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- 3182: the foreman is optional. A payload without the key leaves it as it is (a queued older client never wipes it).
  begin v_foreman := (p->>'foreman_person_id')::uuid;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;
  if v_foreman is not null and not exists (select 1 from public.people pe where pe.id = v_foreman and pe.org_id = v_org) then
    raise exception 'FOREMAN_UNKNOWN: unknown foreman' using errcode = '23503';
  end if;

  if v_id is null then
    -- NFR-DSR-004: a retried create returns the report it already made.
    if v_req is not null then
      select id into v_id from public.daily_site_reports where org_id = v_org and client_request_id = v_req;
      if v_id is not null then return v_id; end if;
    end if;
    begin v_date := (p->>'work_date')::date; exception when others then v_date := null; end;
    if v_date is null then raise exception 'work_date is required' using errcode = '22023'; end if;
    select w.id, w.project_id, w.status into v_wo from public.work_orders w
     where w.id = (p->>'work_order_id')::uuid and w.org_id = v_org;
    if v_wo.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
    if not public.dsr_may_enter(v_wo.project_id) then
      raise exception 'you cannot enter site reports on this project' using errcode = '42501';
    end if;
    -- Two foremen do not wait for each other: the key carries the foreman.
    perform pg_advisory_xact_lock(hashtextextended('dsr:' || v_wo.id::text || ':' || v_date::text || ':' || coalesce(v_foreman::text, '-'), 0));
    -- REQ-03: one original report for each foreman, work order and date. The refusal carries the id of the existing report.
    select d.id into v_existing from public.daily_site_reports d
     where d.work_order_id = v_wo.id and d.work_date = v_date and d.foreman_person_id is not distinct from v_foreman
       and d.supersedes_id is null and d.archived_at is null order by d.created_at, d.id limit 1;
    if v_existing is not null then
      raise exception 'A report exists for this date' using errcode = '23505', detail = v_existing::text;
    end if;
    insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, client_request_id, foreman_person_id)
    values (v_org, v_wo.project_id, v_wo.id, v_date, v_uid, v_req, v_foreman) returning * into r;
    perform public.dsr_log(r.id, v_org, 'created', null);
  else
    select * into r from public.daily_site_reports where id = v_id and org_id = v_org for update;
    if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
    if r.status not in ('draft','returned') then
      raise exception 'only a draft or returned report can be edited' using errcode = '42501';
    end if;
    if r.author_id <> v_uid and not public.dsr_may_enter(r.project_id) then
      raise exception 'you cannot edit this report' using errcode = '42501';
    end if;
    -- Checked under the row lock taken above, so a second writer cannot slip between this check and the update below.
    if v_expected is null or r.updated_at is distinct from v_expected then
      raise exception 'DSR_STALE: read the report again before saving it' using errcode = 'DS002';
    end if;
    -- 3182: the foreman changes only while the report is a draft or returned (checked above), under the lock and the duplicate test of the new key.
    if p ? 'foreman_person_id' and v_foreman is distinct from r.foreman_person_id then
      if r.supersedes_id is not null then
        raise exception 'the foreman of a correction cannot change' using errcode = '42501';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('dsr:' || r.work_order_id::text || ':' || r.work_date::text || ':' || coalesce(v_foreman::text, '-'), 0));
      select d.id into v_existing from public.daily_site_reports d
       where d.work_order_id = r.work_order_id and d.work_date = r.work_date and d.foreman_person_id is not distinct from v_foreman
         and d.id <> r.id and d.supersedes_id is null and d.archived_at is null order by d.created_at, d.id limit 1;
      if v_existing is not null then
        raise exception 'A report exists for this date' using errcode = '23505', detail = v_existing::text;
      end if;
      update public.daily_site_reports set foreman_person_id = v_foreman where id = r.id;
    end if;
  end if;

  if v_variant is not null and not exists (select 1 from public.rate_catalogue_variants v where v.id = v_variant and v.project_id = r.project_id) then
    raise exception 'work location must belong to this contract' using errcode = '23514';
  end if;
  if v_weather is not null and not exists (select 1 from public.dsr_weather_conditions w where w.id = v_weather and w.org_id = v_org) then
    raise exception 'unknown weather' using errcode = '23503';
  end if;
  if p ? 'crew_id' or p ? 'person_id' then
    if v_crew is not null and v_person is not null then
      raise exception 'SR_LINK: link a report to a crew or to a person, not both' using errcode = '23514';
    end if;
    if v_crew is not null and not exists (select 1 from public.crews c where c.id = v_crew and c.org_id = v_org) then
      raise exception 'SR_LINK: unknown crew' using errcode = '23503';
    end if;
    if v_person is not null and not exists (select 1 from public.people pe where pe.id = v_person and pe.org_id = v_org) then
      raise exception 'SR_LINK: unknown person' using errcode = '23503';
    end if;
    update public.daily_site_reports set crew_id = v_crew, person_id = v_person where id = r.id;
  end if;
  if p ? 'area_id' then
    if v_area is not null and not exists (select 1 from public.work_order_areas a where a.id = v_area and a.org_id = v_org) then
      raise exception 'AREA_UNKNOWN: unknown area' using errcode = '23503';
    end if;
    update public.daily_site_reports set area_id = v_area where id = r.id;
  end if;
  update public.daily_site_reports set variant_id = v_variant, start_time = v_start, end_time = v_end, weather_id = v_weather,
         weather_note = nullif(btrim(coalesce(p->>'weather_note', '')), ''), note = nullif(btrim(coalesce(p->>'note', '')), ''),
         updated_at = now(),
         entered_by_ids = case when v_uid = any (entered_by_ids) then entered_by_ids else entered_by_ids || v_uid end   -- mut:dsr_save_enters
   where id = r.id returning * into r;
  perform public.dsr_replace_lines(r, p);
  return r.id;
end $function$;

create or replace function public.wo_daily_target_vs_actual(p_work_order uuid, p_as_of date default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  w public.work_orders; v_as_of date; s record; v_days jsonb;
begin
  perform public.assert_not_light();
  if not public.is_active_member() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into w from public.work_orders where id = p_work_order and org_id = (select public.auth_org_id());
  if w.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
  if not (public.dsr_may_see_revenue(w.project_id)
          or public.actor_holds_job_role('planner')
          or public.actor_holds_job_role('lead_engineer')) then -- mut:rr_lead_daily_target
    raise exception 'WDT_ROLE: you cannot see revenue on this project' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(w.org_id) then return null; end if;
  v_as_of := coalesce(p_as_of, public.wrp_org_today(w.org_id));
  if v_as_of not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'WDT_DATE: enter a real date' using errcode = '23514';
  end if;
  select * into s from public.wdt_month_summary(w.id, v_as_of);
  select coalesce(jsonb_agg(jsonb_build_object(
      'date', x.day, 'working', public.org_is_working_day(w.org_id, x.day),
      'non_working_label', (select n.label from public.org_non_working_dates n where n.org_id = w.org_id and n.work_date = x.day),
      'is_listed', exists (select 1 from public.org_non_working_dates n where n.org_id = w.org_id and n.work_date = x.day),
      'has_target', x.tgt is not null, 'target', coalesce(x.tgt, 0)::text, 'actual', x.act::text,
      'gap', (x.act - coalesce(x.tgt, 0))::text, 'pending_reports', x.pend) order by x.day), '[]'::jsonb)
    into v_days from (
      select d::date as day,
        (select p.amount from public.work_order_revenue_plan p where p.work_order_id = w.id and p.plan_date = d::date) as tgt,
        coalesce((select sum(l.frozen_amount) from public.dsr_progress_lines l join public.daily_site_reports r on r.id = l.report_id
                   where r.work_order_id = w.id and r.status = 'validated' and r.superseded_at is null and r.archived_at is null
                     and r.work_date = d::date), 0) as act,
        (select count(*)::integer from public.daily_site_reports r where r.work_order_id = w.id and r.status in ('waiting_check', 'submitted')
            and r.superseded_at is null and r.archived_at is null and r.work_date = d::date) as pend
      from generate_series(s.month_start, s.month_end, interval '1 day') d) x;
  return jsonb_build_object(
    'work_order_id', w.id, 'currency', w.currency, 'as_of', v_as_of, 'month', s.month_start, 'has_target', s.has_target,
    'month_target', s.month_target::text, 'mtd_target', s.mtd_target::text, 'mtd_actual', s.mtd_actual::text,
    'mtd_gap', (s.mtd_actual - s.mtd_target)::text,
    'elapsed_working_days', s.elapsed_working_days, 'remaining_working_days', s.remaining_working_days,
    'projection', s.projection::text, 'projected_gap', (s.projection - s.month_target)::text,
    'days', v_days);
end $$;

create or replace function public.wrp_figures(p_work_order uuid, p_as_of date)
  returns table (has_plan boolean, plan_to_date numeric, actual_to_date numeric, plan_total numeric, pending_reports integer)
  language sql stable security definer set search_path = public, pg_temp as $$
  select
    exists (select 1 from public.work_order_revenue_plan p where p.work_order_id = p_work_order),
    coalesce((select sum(p.amount) from public.work_order_revenue_plan p where p.work_order_id = p_work_order and p.plan_date <= p_as_of), 0),
    coalesce((select sum(l.frozen_amount) from public.dsr_progress_lines l join public.daily_site_reports d on d.id = l.report_id
               where d.work_order_id = p_work_order and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
                 and d.work_date <= p_as_of), 0),
    coalesce((select sum(p.amount) from public.work_order_revenue_plan p where p.work_order_id = p_work_order), 0),
    (select count(*)::integer from public.daily_site_reports d
      where d.work_order_id = p_work_order and d.status in ('waiting_check', 'submitted') and d.superseded_at is null and d.archived_at is null)
$$;

create or replace function public.site_lost_time_by_cause(p_from date, p_to date, p_project uuid default null, p_work_order uuid default null)
  returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_role user_role := public.auth_role(); v_uid uuid := auth.uid(); v_out jsonb;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  if not public.is_active_member() or v_role is null or v_role not in ('Admin', 'Executive', 'Engineer', 'Project Manager') then
    raise exception 'lost time by cause is for Admin, Executive, Engineer and project managers' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from + 1 > 92 then
    raise exception 'the range is 1 to 92 days' using errcode = '22023', detail = 'range-invalid';
  end if;
  with r as (
    select d.id from public.daily_site_reports d join public.projects p on p.id = d.project_id
     where d.org_id = v_org and d.archived_at is null and d.status in ('waiting_check', 'submitted', 'validated') and d.superseded_at is null
       and d.work_date between p_from and p_to
       and (p_project is null or d.project_id = p_project) and (p_work_order is null or d.work_order_id = p_work_order)
       and (v_role in ('Admin', 'Executive', 'Engineer') or p.project_manager_id = v_uid)
  ), by_cause as (
    select ir.id as reason_id, ir.label, (ir.archived_at is not null) as archived, sum(ip.minutes)::int as minutes
      from public.dsr_idle_periods ip
      join r on r.id = ip.report_id
      join public.dsr_idle_reasons ir on ir.id = ip.reason_id and ir.org_id = v_org
     group by ir.id, ir.label, ir.archived_at
  )
  select jsonb_build_object(
           'from', p_from, 'to', p_to,
           'total_minutes', coalesce((select sum(minutes) from by_cause), 0)::int,
           'report_count', (select count(*) from r)::int,
           'rows', coalesce((select jsonb_agg(jsonb_build_object('reason_id', b.reason_id, 'label', b.label, 'archived', b.archived,
                      'minutes', b.minutes) order by b.minutes desc, b.label) from by_cause b), '[]'::jsonb))
    into v_out;
  return v_out;
end; $$;

create or replace function public.dsr_photo_addable(p_report uuid, p_kind text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return coalesce(exists (select 1 from public.daily_site_reports d
    where d.id = p_report and d.org_id = (select public.auth_org_id()) and public.is_active_member()
      and (d.author_id = (select auth.uid()) or public.dsr_may_enter(d.project_id))
      and (d.status in ('draft','returned') or (d.status in ('submitted', 'waiting_check') and p_kind = 'paper_form'))), false);
end $$;

create or replace function public.dsr_remove_paper_form_photo(p_photo uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v dsr_photos; v_status text;
begin
  perform public.assert_not_light();
  select * into v from public.dsr_photos where id = p_photo and org_id = (select public.auth_org_id());
  if v.id is null or not public.is_active_member() then
    raise exception 'photo not found' using errcode = '42501';
  end if;
  select d.status into v_status from public.daily_site_reports d where d.id = v.report_id for update;
  if v_status not in ('submitted', 'waiting_check') or v.kind <> 'paper_form'
     or not (v.uploaded_by_id = (select auth.uid()) or (select public.auth_role()) = 'Admin') then
    raise exception 'photo cannot be removed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.dsr_photos o where o.report_id = v.report_id and o.kind = 'paper_form' and o.id <> v.id) then
    raise exception 'a submitted report keeps one paper-form photo' using errcode = '23514';
  end if;
  delete from public.dsr_photos where id = v.id;
  -- The entry follows the delete in the same transaction: a refused removal writes nothing, and the
  -- reason names the file alone (the path's org and report ids are noise in the history).
  perform public.dsr_log(v.report_id, v.org_id, 'photo_removed', left(regexp_replace(v.file_path, '^.*/', ''), 500));
end $$;

create or replace function public.notify_requester_dsr_returned() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_label text;
begin
  if old.status is distinct from new.status and old.status in ('submitted', 'waiting_check') and new.status = 'returned' then
    select coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(new.work_date, 'YYYY-MM-DD') into v_label
      from public.work_orders w where w.id = new.work_order_id;
    perform public.notify_workflow_user(new.org_id, new.author_id, 'Your daily report was sent back', nullif(btrim(coalesce(new.returned_reason, '')), ''),
      'warning', 'daily_site_report', new.id, v_label);
  end if;
  return new;
end; $$;

-- The reports that wait for their check have a count of their own.
drop function public.count_daily_reports_by_status(uuid);
create function public.count_daily_reports_by_status(p_crew_id uuid default null)
returns table (draft bigint, waiting_check bigint, submitted bigint, returned bigint, validated bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select count(*) filter (where r.status = 'draft'),
         count(*) filter (where r.status = 'waiting_check'),   -- mut:dsr_count_waiting
         count(*) filter (where r.status = 'submitted'),
         count(*) filter (where r.status = 'returned'),
         count(*) filter (where r.status = 'validated')
    from public.daily_site_reports r
   where r.archived_at is null and (p_crew_id is null or r.crew_id = p_crew_id)
$$;
revoke all on function public.count_daily_reports_by_status(uuid) from public, anon;
grant execute on function public.count_daily_reports_by_status(uuid) to authenticated;
