-- 3308_daily_profit_shared_speed.sql — the shared functions below daily profit work on sets. No figure, no right and no caller changes.
--   labour_own_rate_persons   (3202) one join for each way to name a person, not five lookups for each rate. Without settings and without definer rights it
--                             becomes a part of the query that calls it, so a caller with few people reads few rates. Every caller runs as the owner.
--   labour_cost_lines         (3202) the plan expected one line and got 70,000, so it looked up the crew of each line alone. Now the estimate holds.
--                             The lines are sorted once, and with named people the records are read once. The people and the head counts are two
--                             statements, so a call plans only the one that it asks for. The large one is dynamic, so the connection keeps no plan of it.
--   dsr_line_amount           (1041) without its settings it is a part of the query, not a call for each line. Each name in it has its schema.
--   dsr_line_rate             (2132) the same rules as one query, which becomes a part of the query that asks. Every caller runs as the owner.
--   dp_split_amount           (3270) one loop over the weights. The largest weight, and the first of equal ones, takes the rest.
--   dsr_may_see_revenue (2046) and dsr_may_see_daily_revenue (3185) ask their one project from dsr_revenue_projects (3295), which answers for a set.
--                             The rule of both rights stands in one place. dp_may_read (3270) stays and asks dsr_may_see_daily_revenue.
--   management_pack_earned_billed (3144) the report shows totals of a project, and the read carried each cost record of each project. Now the cost lines of
--                             one source, work order, discipline, currency and reason are one line with their sum, one project at a time. One unknown
--                             amount makes the sum unknown. A line that stands alone stays as it is. The rights and every other part stay the same.
--                             record_id names one of the records. A count of persons is not in this read: a line of several records names no person.
-- Test: supabase/tests/3308_daily_profit_shared_speed.test.sql, and the call counts in 3307. Rollback: rollback/3308_daily_profit_shared_speed_down.sql.
--
-- drops: dp_split_amount(numeric,numeric[]) | "with w as (select u.i, coalesce(u.w, 0) as w from unnest(p_weights) with ordinality u(w, i))," | The same split in one loop.
-- drops: dp_split_amount(numeric,numeric[]) | "t as (select sum(w.w) as total, (array_agg(w.i order by w.w desc, w.i))[1] as largest from w)," | The same split in one loop.
-- drops: dp_split_amount(numeric,numeric[]) | "parts as (select w.i, round(p_amount * w.w / t.total, 2) as part, w.i = t.largest as takes_rest from w cross join t where t.total > 0)" | The same split in one loop.
-- drops: dp_split_amount(numeric,numeric[]) | "select array_agg(p.part + case when p.takes_rest then p_amount - (select sum(q.part) from parts q) else 0 end order by p.i) from parts p" | The same split in one loop.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "declare b record; v_variant uuid; v_rate record; v_weight numeric; v_wfrom date; v_area uuid; v_area_rate numeric;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "begin" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "select bi.id, bi.project_id, bi.rate, bi.catalogue_item_id, bi.catalogue_variant_id, w.area_id as wo_area into b" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "from public.work_order_lines l join public.boq_items bi on bi.id = l.boq_item_id" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "join public.work_orders w on w.id = l.work_order_id where l.id = p_work_order_line;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if b.id is null then return; end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if b.catalogue_item_id is null then" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if p_sub_stage is null and b.rate > 0 then" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "v_area := coalesce(p_area, b.wo_area);" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if v_area is not null then" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "select ar.rate into v_area_rate from public.boq_item_area_rates ar where ar.boq_item_id = b.id and ar.area_id = v_area;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "rate := coalesce(v_area_rate, b.rate); rate_id := null; source := 'contract'; return next;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "return;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "v_variant := coalesce(p_variant, b.catalogue_variant_id," | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "(select v.id from public.rate_catalogue_variants v where v.project_id = b.project_id and v.is_default));" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if v_variant is null then return; end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "select r.id, r.rate into v_rate from public.rate_catalogue_rates r" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "where r.item_id = b.catalogue_item_id and r.variant_id = v_variant and r.effective_from <= p_as_of" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "order by r.effective_from desc limit 1;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if v_rate.id is null then return; end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if p_sub_stage is null then" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "rate := v_rate.rate; rate_id := v_rate.id; source := 'catalogue'; return next; return;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "select max(w.effective_from) into v_wfrom from public.rate_catalogue_stage_weights w" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "where w.item_id = b.catalogue_item_id and w.effective_from <= p_as_of;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "select w.weight_pct into v_weight from public.rate_catalogue_stage_weights w" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "where w.item_id = b.catalogue_item_id and w.effective_from = v_wfrom and lower(w.stage) = lower(btrim(p_sub_stage));" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "if v_weight is null then return; end if;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "rate := v_rate.rate * v_weight / 100; rate_id := v_rate.id; source := 'catalogue'; return next;" | The same rule as one query.
-- drops: dsr_line_rate(uuid,text,uuid,date,uuid) | "end" | The same rule as one query.
-- drops: dsr_may_see_daily_revenue(uuid) | "select coalesce(public.dsr_may_see_revenue(p_project)" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_daily_revenue(uuid) | "or (public.is_active_member() and exists (" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_daily_revenue(uuid) | "select 1 from public.projects p" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_daily_revenue(uuid) | "where p.id = p_project and p.org_id = (select public.auth_org_id()))" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_daily_revenue(uuid) | "and public.actor_holds_job_role('operational_manager')), false)" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "select coalesce(public.is_active_member() and exists (" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "select 1 from public.projects p" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "where p.id = p_project and p.org_id = public.auth_org_id()" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "and (public.auth_role() in ('Admin','Finance','Executive')" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "or (public.auth_role() = 'Project Manager' and p.project_manager_id = auth.uid())" | The rule stands in dsr_revenue_projects (3295).
-- drops: dsr_may_see_revenue(uuid) | "or public.actor_holds_job_role('project_control_manager'))), false)" | The rule stands in dsr_revenue_projects (3295).
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "v_site_people := array(" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | ");" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select k.person, k.rank, k.rate_id as id, k.effective_from, k.effective_to from public.labour_own_rate_persons(v_org) k" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "from days d join public.profiles p on p.id = d.person and p.org_id = v_org" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "round(r.hourly * (g.regular + (c.hours - g.regular) * r.overtime_multiplier), 2), r.id, r.rate_source" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "left join priced r on r.source = c.source and r.person = c.person and r.work_date <= c.work_date and (r.until_day is null or r.until_day > c.work_date)" | The same rule in a form that the planner estimates well.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved' and t.org_id = v_org" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0 and e.org_id = v_org" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where w.id = any(v_site_people) and e.project_id is not null and e.entry_date is not null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = v_org and e.hours > 0" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where t.user_id = any(v_sheet_people) and t.org_id = v_org and t.status = 'Approved'" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "and e.entry_date is not null and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where a.worker_id = any(v_site_people)" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "and a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "and a.hours + coalesce(a.overtime_hours, 0) > 0 and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select 'timesheet_entry'::text as source, unnest(v_sheet_people) as person union all select 'attendance_day', unnest(v_site_people)" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "from asked k join public.labour_class_assignments a on a.worker_id = k.person and a.org_id = v_org and a.archived_at is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "from asked k join public.labour_cost_rates r on r.org_id = v_org and r.archived_at is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.labour_class_assignments a on a.worker_id = d.person and a.org_id = v_org and a.archived_at is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'class' and r.class_id = d.class_id and r.archived_at is null" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select p.id as person, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "union all select p.profile_id, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org and p.profile_id is not null) k" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where p_projects is null or c.project_id = any(p_projects)" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "union all" | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "select 'headcount_day', h.id, w.project_id, h.work_order_id, c.discipline_id, h.work_date, r.class_id, null, null, h.head_count * r.day_hours," | The same line in a dynamic statement or in the second statement.
-- drops: labour_cost_lines(uuid[],uuid[],date,date,text[],uuid) | "where h.org_id = v_org and h.approved_at is not null and c.kind is distinct from 'vendor' and p_workers is null and (p_sources is null or 'headcount_day' = any(p_sources))" | The same line in a dynamic statement or in the second statement.
-- drops: labour_own_rate_persons(uuid) | "select k.person, k.rank, r.id, r.effective_from, r.effective_to" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "from public.labour_cost_rates r" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "cross join lateral (" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "select r.worker_id as person, 0 as rank where r.worker_id is not null" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "union all select r.person_id, 1 where r.person_id is not null" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "union all select w.profile_id, case when w.archived_at is null then 2 else 3 end" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "from public.people w where w.id = r.worker_id and w.profile_id is not null" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "union all select o.id, case when w.archived_at is null then 2 else 3 end" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "from public.people w join public.people o on o.profile_id = w.profile_id and o.id <> w.id where w.id = r.worker_id" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "union all select o.id, 4 from public.people o where o.profile_id = r.person_id) k" | The same five ways to name a person, each as a join.
-- drops: labour_own_rate_persons(uuid) | "where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null" | The same five ways to name a person, each as a join.
-- drops: management_pack_earned_billed() | "'sources', public.get_projects_plan_actual_sources(v_ids));" | The same sources, with the cost lines added up.

create or replace function public.labour_own_rate_persons(p_org uuid)
returns table(person uuid, rank integer, rate_id uuid, effective_from date, effective_to date)
language sql stable as $$
  with r as (select * from public.labour_cost_rates x where x.org_id = p_org and x.subject_kind = 'person' and x.archived_at is null)
  select r.worker_id, 0, r.id, r.effective_from, r.effective_to from r where r.worker_id is not null
  union all select r.person_id, 1, r.id, r.effective_from, r.effective_to from r where r.person_id is not null
  union all select w.profile_id, case when w.archived_at is null then 2 else 3 end, r.id, r.effective_from, r.effective_to
              from r join public.people w on w.id = r.worker_id and w.profile_id is not null
  union all select o.id, case when w.archived_at is null then 2 else 3 end, r.id, r.effective_from, r.effective_to
              from r join public.people w on w.id = r.worker_id join public.people o on o.profile_id = w.profile_id and o.id <> w.id
  union all select o.id, 4, r.id, r.effective_from, r.effective_to from r join public.people o on o.profile_id = r.person_id
$$;

create or replace function public.labour_cost_lines(p_projects uuid[] default null, p_workers uuid[] default null, p_from date default null,
  p_to date default null, p_sources text[] default null, p_lock_org uuid default null)
returns table(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, work_date date, class_id uuid,
              worker_id uuid, profile_id uuid, hours numeric, amount numeric, rate_id uuid, rate_source text)
language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_org uuid := coalesce(p_lock_org, public.auth_org_id());
  v_logins uuid[];
  v_sheet_people uuid[];
  v_site_people uuid[];
begin
  if p_lock_org is null and not public.labour_cost_enabled(v_org) then return; end if;
  -- A person is their people row and their login: p_workers takes either one.
  if p_workers is not null then
    v_logins := p_workers || array(select w.profile_id from public.people w where w.org_id = v_org and w.id = any(p_workers) and w.profile_id is not null);
  end if;

  -- The people who have a line to price. Two reads before the main one, so that its plan knows how many people there are.
  v_sheet_people := array(
    select distinct t.user_id
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
     where e.org_id = v_org and t.org_id = v_org and t.status = 'Approved' and e.hours > 0
       and (p_sources is null or 'timesheet_entry' = any(p_sources))
       and (p_projects is null or e.project_id = any(p_projects)) and (p_workers is null or t.user_id = any(v_logins))
       and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
  );
  if p_workers is not null and p_projects is null then
    -- The caller names the people, and a person without a record gives no line. So the records are not read a first time to find their people.
    v_site_people := array(select w.id from public.people w where w.id = any(p_workers) and w.kind is distinct from 'vendor'         -- mut:vendor_named
                              and (p_sources is null or 'attendance_day' = any(p_sources)));
  else v_site_people := array(
    select distinct a.worker_id
      from public.attendance_days a
     where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and (p_sources is null or 'attendance_day' = any(p_sources))
       and (p_projects is null or a.project_id = any(p_projects)) and (p_workers is null or a.worker_id = any(p_workers))
       and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')                         -- mut:vendor
  ); end if;

  -- Two statements, and a call plans only the one that it asks for. Nearly every caller asks for people or for head counts, never for both.
  if cardinality(v_sheet_people) + cardinality(v_site_people) > 0 then
  -- $1 v_org, $2 v_site_people, $3 p_from, $4 p_to, $5 v_sheet_people, $6 p_projects
  return query execute $q$
  with booked as materialized (
    -- A timesheet wins over attendance on one project and day.
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved' and t.org_id = $1
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0 and e.org_id = $1
     where w.id = any($2) and e.project_id is not null and e.entry_date is not null
       and ($3 is null or e.entry_date >= $3) and ($4 is null or e.entry_date <= $4)
     -- one row for each: without it the planner takes each attendance day for booked and expects one line where 70,000 come.
     group by w.id, e.project_id, e.entry_date
  ), lines as (
    -- Every project's line of a person's day, because overtime runs across projects. person = the login of a timesheet, the
    -- people row of an attendance day.
    select 'timesheet_entry'::text as source, e.id as record_id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date as work_date,
           t.user_id as person, e.hours::numeric as hours
      from public.timesheets t
      join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = $1 and e.hours > 0
     where t.user_id = any($5) and t.org_id = $1 and t.status = 'Approved'
       and e.entry_date is not null and ($3 is null or e.entry_date >= $3) and ($4 is null or e.entry_date <= $4)
    union all
    select 'attendance_day', a.id, a.project_id, a.work_order_id, c.discipline_id, a.work_date,
           a.worker_id, a.hours + coalesce(a.overtime_hours, 0)
      from public.attendance_days a
      left join public.crews c on c.id = a.crew_id
     where a.worker_id = any($2)
       and a.org_id = $1 and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and ($3 is null or a.work_date >= $3) and ($4 is null or a.work_date <= $4)
       -- not exists: the planner counts a not in again for each person's day, and then reads the attendance of everybody.
       and not exists (select 1 from booked b where b.id = a.worker_id and b.project_id = a.project_id and b.entry_date = a.work_date)
  ), own as materialized (
    select k.person, k.rank, k.rate_id as id, k.effective_from, k.effective_to from public.labour_own_rate_persons($1) k where k.person = any($5 || $2)
  ), asked as materialized (
    select 'timesheet_entry'::text as source, unnest($5) as person union all select 'attendance_day', unnest($2)
  ), days as materialized (
    -- The price of a person's hour changes only on a day when a rate or a class assignment starts, or on the day after it
    -- ends. So the rate is looked up once for each such day, and it holds until the next one.
    select x.source, x.person, x.on_day as work_date, lead(x.on_day) over (partition by x.source, x.person order by x.on_day) as until_day
      from (
        select k.source, k.person, d.on_day
          from asked k join own o on o.person = k.person cross join lateral (values (o.effective_from), (o.effective_to + 1)) d(on_day)
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_class_assignments a on a.worker_id = k.person and a.org_id = $1 and a.archived_at is null
         cross join lateral (values (a.effective_from), (a.effective_to + 1)) d(on_day)
         where k.source = 'attendance_day'
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_cost_rates r on r.org_id = $1 and r.archived_at is null
           and r.subject_kind = case k.source when 'timesheet_entry' then 'role' else 'class' end
         cross join lateral (values (r.effective_from), (r.effective_to + 1)) d(on_day)
      ) x where x.on_day is not null
  ), classed as materialized (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (d.person, d.work_date) d.person, d.work_date, d.until_day, a.class_id
      from days d
      join public.labour_class_assignments a on a.worker_id = d.person and a.org_id = $1 and a.archived_at is null
       and a.effective_from <= d.work_date and (a.effective_to is null or a.effective_to >= d.work_date)
     where d.source = 'attendance_day'
     order by d.person, d.work_date, a.effective_from desc
  ), priced as materialized (
    -- One rate for each person's day: the own rate, else the role rate (timesheet) or the class rate (attendance).
    select distinct on (x.source, x.person, x.work_date) x.source, x.person, x.work_date, x.until_day, x.rate_source, r.id, r.class_id,
           public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) as hourly,
           r.overtime_multiplier, r.day_hours
      from (
        select d.source, d.person, d.work_date, d.until_day, 'own'::text as rate_source, o.rank, o.id, o.effective_from                 -- mut:own_first
          from days d join own o on o.person = d.person and o.effective_from <= d.work_date and (o.effective_to is null or o.effective_to >= d.work_date)
        union all
        select d.source, d.person, d.work_date, d.until_day, 'role', 5, r.id, r.effective_from
          -- the login is named here too: without a timesheet no profile is read, and the days are not searched once for each login
          from days d join public.profiles p on p.id = d.person and p.org_id = $1 and p.id = any($5)
          join public.labour_cost_rates r on r.org_id = $1 and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
         where d.source = 'timesheet_entry'
        union all
        select 'attendance_day', d.person, d.work_date, d.until_day, 'class', 5, r.id, r.effective_from
          from classed d
          join public.labour_cost_rates r on r.org_id = $1 and r.subject_kind = 'class' and r.class_id = d.class_id and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
      ) x join public.labour_cost_rates r on r.id = x.id
     order by x.source, x.person, x.work_date, x.rank, x.effective_from desc, x.id
  ), cum as (
    select l.*, coalesce(sum(l.hours) over (partition by l.person, l.work_date, l.source
             order by l.project_id, l.record_id rows between unbounded preceding and 1 preceding), 0) as prior
      from lines l
  )
  select c.source, c.record_id, c.project_id, c.work_order_id, c.discipline_id, c.work_date, r.class_id,
         case when c.source = 'attendance_day' then c.person else w.id end,
         case when c.source = 'timesheet_entry' then c.person else w.profile_id end, c.hours,
         -- most days have no overtime, and then the hours are the normal hours
         round(r.hourly * case when c.prior + c.hours <= r.day_hours then c.hours else g.regular + (c.hours - g.regular) * r.overtime_multiplier end, 2), r.id, r.rate_source
    from cum c
    -- "is true" keeps the source out of the join key, so the lines stay in the order of the persons and are not sorted a second time
    left join priced r on r.person = c.person and (r.source = c.source) is true and r.work_date <= c.work_date and (r.until_day is null or r.until_day > c.work_date)
   cross join lateral (select greatest(0, least(c.hours, r.day_hours - c.prior)) as regular) g
    left join (select distinct on (k.person) k.person, k.id, k.profile_id from (
                 select p.id as person, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = $1
                 union all select p.profile_id, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = $1 and p.profile_id is not null) k
                order by k.person, (k.archived_at is null) desc, k.archived_at desc, k.id) w on w.person = c.person
   where $6 is null or c.project_id = any($6)
$q$ using v_org, v_site_people, p_from, p_to, v_sheet_people, p_projects;
  end if;
  if p_workers is not null or (p_sources is not null and ('headcount_day' = any(p_sources)) is not true) then return; end if;
  return query
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005), at count x the daily equivalent of the class
  -- rate of the date, no overtime. Hours are PERSON-HOURS (count x the rate's day length). No person. No hours without a rate.
  select 'headcount_day', h.id, w.project_id, h.work_order_id, c.discipline_id, h.work_date, r.class_id, null::uuid, null::uuid, h.head_count * r.day_hours,
         round(h.head_count * public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) * r.day_hours, 2), r.id, case when r.id is not null then 'class' end
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id
    left join public.crews c on c.id = h.crew_id
    left join lateral public.labour_class_rate_for(v_org, h.class_id, h.work_date) r on true
   where h.org_id = v_org and h.approved_at is not null and c.kind is distinct from 'vendor'
     and (p_projects is null or w.project_id = any(p_projects))
     and (p_from is null or h.work_date >= p_from) and (p_to is null or h.work_date <= p_to);
end $$;

create or replace function public.dsr_line_amount(p_quantity numeric, p_rate numeric) returns numeric
language sql immutable as $$ select round(p_quantity * p_rate, 2) $$;

create or replace function public.dsr_line_rate(p_work_order_line uuid, p_sub_stage text, p_variant uuid, p_as_of date, p_area uuid default null)
returns table (rate numeric, rate_id uuid, source text)
language sql stable as $$
  select q.rate, q.id, q.source
    from public.work_order_lines l join public.boq_items b on b.id = l.boq_item_id
    join public.work_orders w on w.id = l.work_order_id
   cross join lateral (
      -- A contract rate may carry a rate per area: the report's own area, else the work order's, when one is set for this line. It has no stages.
      select coalesce((select ar.rate from public.boq_item_area_rates ar where ar.boq_item_id = b.id and ar.area_id = coalesce(p_area, w.area_id)), b.rate) as rate, null::uuid as id, 'contract' as source
       where b.catalogue_item_id is null and p_sub_stage is null and b.rate > 0
      union all
      -- The catalogue rate in force for the variant. A stage takes its weight from the newest set of weights, and a stage without a weight has no rate.
      select case when p_sub_stage is null then r.rate else r.rate * s.weight_pct / 100 end, r.id, 'catalogue'
        from (select x.id, x.rate from public.rate_catalogue_rates x
               where x.item_id = b.catalogue_item_id and x.effective_from <= p_as_of
                 and x.variant_id = coalesce(p_variant, b.catalogue_variant_id, (select v.id from public.rate_catalogue_variants v where v.project_id = b.project_id and v.is_default))
               order by x.effective_from desc limit 1) r
        left join lateral (select x.weight_pct from public.rate_catalogue_stage_weights x
                            where x.item_id = b.catalogue_item_id and lower(x.stage) = lower(btrim(p_sub_stage))
                              and x.effective_from = (select max(m.effective_from) from public.rate_catalogue_stage_weights m where m.item_id = b.catalogue_item_id and m.effective_from <= p_as_of)
                            limit 1) s on true
       where b.catalogue_item_id is not null and (p_sub_stage is null or s.weight_pct is not null)) q
   where l.id = p_work_order_line
$$;

create or replace function public.dp_split_amount(p_amount numeric, p_weights numeric[]) returns numeric[]
  language plpgsql immutable set search_path = public, pg_temp as $$
declare v_total numeric := 0; v_rest numeric := p_amount; v_top numeric := 0; v_largest integer; v_parts numeric[]; i integer := 0; w numeric;
begin
  if p_weights is null then return null; end if;
  foreach w in array p_weights loop v_total := v_total + coalesce(w, 0); end loop;
  if v_total <= 0 then return null; end if;
  foreach w in array p_weights loop
    i := i + 1;
    v_parts[i] := round(p_amount * coalesce(w, 0) / v_total, 2);
    v_rest := v_rest - v_parts[i];
    if w > v_top then v_top := w; v_largest := i; end if;
  end loop;
  v_parts[v_largest] := v_parts[v_largest] + v_rest;                                                               -- mut:dp_split_rest
  return v_parts;
end $$;

create or replace function public.dsr_may_see_revenue(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.dsr_revenue_projects(array[p_project], false))
$$;
create or replace function public.dsr_may_see_daily_revenue(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.dsr_revenue_projects(array[p_project], true))
$$;

create or replace function public.management_pack_earned_billed() returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_earned jsonb;
  v_ids uuid[];
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb),
         coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids
    from public.management_pack_earned() e;
  return jsonb_build_object(
    'earned', v_earned,
    'projects', (select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb)
                   from public.projects p where p.id = any (v_ids)),
    'sources', (
      select coalesce(jsonb_object_agg(s.project_id::text, case when jsonb_typeof(s.sources #> '{money,data}') = 'array' then jsonb_set(s.sources, '{money,data}', (
               select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id collate "C", q.source), '[]'::jsonb) from (
                 select m.source, min(m.record_id) as record_id, m.project_id, m.work_order_id, m.discipline_id,
                        case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference,     -- mut:pack_alone
                        m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason,                         -- mut:pack_unknown
                        sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id) end as person_id, m.labour_class_id, m.before_start
                   from jsonb_to_recordset(s.sources #> '{money,data}') as m(source text, record_id text, project_id text, work_order_id text, discipline_id text, occurred_on text,
                          reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id text, labour_class_id text, before_start boolean)
                  group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start   -- mut:pack_lines
               ) q)) else s.sources end), '{}'::jsonb)
        from public.project_plan_actual_sources(v_ids) s));
end $$;
