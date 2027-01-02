-- 3202_labour_cost_lines.sql — one place prices an approved hour (ADR-0120, amendment).
--   labour_cost_lines: one row for each approved hour line, of timesheets, attendance days and head counts, with its rate.
--   The order: the person's own rate on the day; without one the role rate (timesheet) or the class rate (attendance).
--   Head counts of an own crew keep the class rate. A vendor's worker and a vendor's crew give no line, because the vendor's bill is
--   the cost.
--   Unchanged: overtime past the rate's day length over all the person's lines of the day, in the order project then id (first
--   1251), rounding to 2 decimals for each line, the switch, and the rule that a timesheet wins over attendance.
--   p_from and p_to cut the output, never the person's day. p_sources reads only the named sources. p_lock_org is for the history
--   lock: it reads that organisation whatever the switch says and without a signed-in user.
--   labour_cost_priced_lines and labour_cost_class_lines read it. So do labour_class_locked and labour_rate_locked.
-- Plans are made for the given arguments (force_custom_plan), so one project reads through its own index. The rate of a person is
-- looked up once for each day on which a rate or a class can change, not for each day worked. People are read before the hours.
-- Proven by supabase/tests/3202_labour_cost_lines.test.sql, with the bodies before this migration as the reference.
-- Reverse: supabase/migrations/rollback/3202_labour_cost_lines_down.sql.

-- labour_own_rate_for for a whole organisation: each own rate with every person it can price (a people row or a login). The lowest
-- rank wins, then the newest start, in the order of labour_own_rate_for.
create function public.labour_own_rate_persons(p_org uuid)
returns table(person uuid, rank integer, rate_id uuid, effective_from date, effective_to date)
language sql stable security definer set search_path = public, pg_temp as $$
  select k.person, k.rank, r.id, r.effective_from, r.effective_to
    from public.labour_cost_rates r
   cross join lateral (
     select r.worker_id as person, 0 as rank where r.worker_id is not null
     union all select r.person_id, 1 where r.person_id is not null
     union all select w.profile_id, case when w.archived_at is null then 2 else 3 end
                 from public.people w where w.id = r.worker_id and w.profile_id is not null
     union all select o.id, case when w.archived_at is null then 2 else 3 end
                 from public.people w join public.people o on o.profile_id = w.profile_id and o.id <> w.id where w.id = r.worker_id
     union all select o.id, 4 from public.people o where o.profile_id = r.person_id) k
   where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null
$$;
revoke all on function public.labour_own_rate_persons(uuid) from public, anon, authenticated;

-- The price of one normal hour. It is the only place that holds this formula.
create function public.labour_hour_price(p_basis text, p_amount numeric, p_day_hours numeric, p_month_hours numeric) returns numeric
language sql immutable parallel safe as $$
  select case p_basis when 'hourly' then p_amount when 'daily' then p_amount / p_day_hours else p_amount / p_month_hours end
$$;
revoke all on function public.labour_hour_price(text, numeric, numeric, numeric) from public, anon, authenticated;

create function public.labour_cost_lines(p_projects uuid[] default null, p_workers uuid[] default null, p_from date default null,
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
  v_site_people := array(
    select distinct a.worker_id
      from public.attendance_days a
     where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and (p_sources is null or 'attendance_day' = any(p_sources))
       and (p_projects is null or a.project_id = any(p_projects)) and (p_workers is null or a.worker_id = any(p_workers))
       and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')                         -- mut:vendor
  );

  return query
  with booked as materialized (
    -- A timesheet wins over attendance on one project and day.
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved' and t.org_id = v_org
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0 and e.org_id = v_org
     where w.id = any(v_site_people) and e.project_id is not null and e.entry_date is not null
  ), lines as (
    -- Every project's line of a person's day, because overtime runs across projects. person = the login of a timesheet, the
    -- people row of an attendance day.
    select 'timesheet_entry'::text as source, e.id as record_id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date as work_date,
           t.user_id as person, e.hours::numeric as hours
      from public.timesheets t
      join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = v_org and e.hours > 0
     where t.user_id = any(v_sheet_people) and t.org_id = v_org and t.status = 'Approved'
       and e.entry_date is not null and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
    union all
    select 'attendance_day', a.id, a.project_id, a.work_order_id, c.discipline_id, a.work_date,
           a.worker_id, a.hours + coalesce(a.overtime_hours, 0)
      from public.attendance_days a
      left join public.crews c on c.id = a.crew_id
     where a.worker_id = any(v_site_people)
       and a.org_id = v_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and (p_from is null or a.work_date >= p_from) and (p_to is null or a.work_date <= p_to)
       -- not exists: the planner counts a not in again for each person's day, and then reads the attendance of everybody.
       and not exists (select 1 from booked b where b.id = a.worker_id and b.project_id = a.project_id and b.entry_date = a.work_date)
  ), own as materialized (
    select k.person, k.rank, k.rate_id as id, k.effective_from, k.effective_to from public.labour_own_rate_persons(v_org) k
  ), asked as materialized (
    select 'timesheet_entry'::text as source, unnest(v_sheet_people) as person union all select 'attendance_day', unnest(v_site_people)
  ), days as materialized (
    -- The price of a person's hour changes only on a day when a rate or a class assignment starts, or on the day after it
    -- ends. So the rate is looked up once for each such day, and it holds until the next one.
    select x.source, x.person, x.on_day as work_date, lead(x.on_day) over (partition by x.source, x.person order by x.on_day) as until_day
      from (
        select k.source, k.person, d.on_day
          from asked k join own o on o.person = k.person cross join lateral (values (o.effective_from), (o.effective_to + 1)) d(on_day)
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_class_assignments a on a.worker_id = k.person and a.org_id = v_org and a.archived_at is null
         cross join lateral (values (a.effective_from), (a.effective_to + 1)) d(on_day)
         where k.source = 'attendance_day'
        union
        select k.source, k.person, d.on_day
          from asked k join public.labour_cost_rates r on r.org_id = v_org and r.archived_at is null
           and r.subject_kind = case k.source when 'timesheet_entry' then 'role' else 'class' end
         cross join lateral (values (r.effective_from), (r.effective_to + 1)) d(on_day)
      ) x where x.on_day is not null
  ), classed as materialized (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (d.person, d.work_date) d.person, d.work_date, d.until_day, a.class_id
      from days d
      join public.labour_class_assignments a on a.worker_id = d.person and a.org_id = v_org and a.archived_at is null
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
          from days d join public.profiles p on p.id = d.person and p.org_id = v_org
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null
           and r.effective_from <= d.work_date and (r.effective_to is null or r.effective_to >= d.work_date)
         where d.source = 'timesheet_entry'
        union all
        select 'attendance_day', d.person, d.work_date, d.until_day, 'class', 5, r.id, r.effective_from
          from classed d
          join public.labour_cost_rates r on r.org_id = v_org and r.subject_kind = 'class' and r.class_id = d.class_id and r.archived_at is null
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
         round(r.hourly * (g.regular + (c.hours - g.regular) * r.overtime_multiplier), 2), r.id, r.rate_source
    from cum c
    left join priced r on r.source = c.source and r.person = c.person and r.work_date <= c.work_date and (r.until_day is null or r.until_day > c.work_date)
   cross join lateral (select greatest(0, least(c.hours, r.day_hours - c.prior)) as regular) g
    left join (select distinct on (k.person) k.person, k.id, k.profile_id from (
                 select p.id as person, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org
                 union all select p.profile_id, p.id, p.profile_id, p.archived_at from public.people p where p.org_id = v_org and p.profile_id is not null) k
                order by k.person, (k.archived_at is null) desc, k.archived_at desc, k.id) w on w.person = c.person
   where p_projects is null or c.project_id = any(p_projects)
  union all
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005), at count x the daily equivalent of the class
  -- rate of the date, no overtime. Hours are PERSON-HOURS (count x the rate's day length). No person. No hours without a rate.
  select 'headcount_day', h.id, w.project_id, h.work_order_id, c.discipline_id, h.work_date, r.class_id, null, null, h.head_count * r.day_hours,
         round(h.head_count * public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) * r.day_hours, 2), r.id, case when r.id is not null then 'class' end
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id
    left join public.crews c on c.id = h.crew_id
    left join lateral public.labour_class_rate_for(v_org, h.class_id, h.work_date) r on true
   where h.org_id = v_org and h.approved_at is not null and c.kind is distinct from 'vendor' and p_workers is null and (p_sources is null or 'headcount_day' = any(p_sources))
     and (p_projects is null or w.project_id = any(p_projects))
     and (p_from is null or h.work_date >= p_from) and (p_to is null or h.work_date <= p_to);
end $$;
revoke all on function public.labour_cost_lines(uuid[], uuid[], date, date, text[], uuid) from public, anon, authenticated;

-- ── the two readers of one project keep their names, arguments and columns ───────────────────────────────────
create or replace function public.labour_cost_priced_lines(p_project_id uuid)
returns table(entry_id uuid, work_order_id uuid, discipline_id uuid, entry_date date, class_id uuid, hours numeric,
              amount numeric, person_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.record_id, l.work_order_id, l.discipline_id, l.work_date, l.class_id, l.hours, l.amount, l.profile_id
    from public.labour_cost_lines(p_projects => array[p_project_id], p_sources => array['timesheet_entry']) l
   where l.rate_id is not null
$$;
revoke all on function public.labour_cost_priced_lines(uuid) from public, anon, authenticated;

create or replace function public.labour_cost_class_lines(p_project_id uuid)
returns table(source text, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, class_id uuid, quantity numeric,
              quantity_unit text, amount numeric, worker_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.source, l.record_id, l.work_order_id, l.discipline_id, l.work_date, l.class_id, l.hours, 'hours'::text, l.amount, l.worker_id
    from public.labour_cost_lines(p_projects => array[p_project_id], p_sources => array['attendance_day', 'headcount_day']) l
$$;
revoke all on function public.labour_cost_class_lines(uuid) from public, anon, authenticated;

-- ── the lookups and the history lock follow the same order ─────────────────────────────────────────────────
-- What prices one person's attendance day: the own rate (no assignment), else the class they hold and that class's rate.
create or replace function public.labour_attendance_priced_by(p_org uuid, p_worker uuid, p_date date)
returns table(assignment_id uuid, class_id uuid, rate_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with own as (select o.class_id, o.id from public.labour_own_rate_for(p_org, p_worker, null, p_date) o)
  select null::uuid, o.class_id, o.id from own o
  union all
  select a.id, a.class_id, r.id
    from public.labour_class_for(p_org, p_worker, p_date) a
   cross join lateral public.labour_class_rate_for(p_org, a.class_id, p_date) r
   where not exists (select 1 from own)
$$;
revoke all on function public.labour_attendance_priced_by(uuid, uuid, date) from public, anon, authenticated;

-- Is a costed day on/after p_from priced now within the scope a change touches? kind: 'rate' (this rate prices it),
-- 'assignment' (this assignment), 'worker' (a day of this person priced by class), 'class' (a day priced by this class).
-- An own rate prices a day without the class, so a change of the class does not touch it.
-- An unknown kind locks (fail closed). Holds whatever the switch says.
create or replace function public.labour_class_locked(p_org uuid, p_kind text, p_id uuid, p_from date)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.labour_cost_lines(p_from => p_from, p_sources => array['attendance_day', 'headcount_day'], p_lock_org => p_org,
                                           p_workers => case p_kind when 'worker' then array[p_id]
                                                                    when 'assignment' then array(select a.worker_id from public.labour_class_assignments a where a.id = p_id) end) l
     where l.rate_id is not null
       and case p_kind when 'rate' then l.rate_id = p_id
                       when 'assignment' then l.rate_source = 'class' and exists (select 1 from public.labour_class_for(p_org, l.worker_id, l.work_date) a where a.id = p_id)
                       when 'worker' then l.rate_source = 'class'
                       when 'class' then l.rate_source = 'class' and l.class_id = p_id
                       else true end
  )
$$;
revoke all on function public.labour_class_locked(uuid, text, uuid, date) from public, anon, authenticated;

create or replace function public.labour_rate_locked(p_org uuid, p_rate uuid, p_kind text, p_person uuid, p_role text, p_from date)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.labour_cost_lines(p_from => p_from, p_sources => array['timesheet_entry'], p_lock_org => p_org,
                                           p_workers => case when p_rate is null and p_kind = 'person' then array[p_person] end) l
     where l.rate_id is not null
       and case when p_rate is not null then l.rate_id = p_rate
                when p_kind = 'person' then l.profile_id = p_person
                else exists (select 1 from public.profiles pr where pr.id = l.profile_id and pr.role::text = p_role) end
  )
$$;
revoke all on function public.labour_rate_locked(uuid, uuid, text, uuid, text, date) from public, anon, authenticated;

-- ── the costed attendance days: own people only ─────────────────────────────────────────────────────────────
create or replace view public.labour_cost_attendance_days with (security_invoker = true) as
  select a.id, a.org_id, a.worker_id, a.project_id, a.work_order_id, a.crew_id, a.work_date,
         a.hours + coalesce(a.overtime_hours, 0) as hours
    from public.attendance_days a
   where a.status = 'present' and a.approved_at is not null
     and a.timesheet_entry_id is null
     and a.hours + coalesce(a.overtime_hours, 0) > 0
     and not exists (select 1 from public.people p where p.id = a.worker_id and p.kind = 'vendor')
     and not exists (select 1 from public.people w
                       join public.timesheets t on t.user_id = w.profile_id and t.org_id = a.org_id and t.status = 'Approved'
                       join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = a.org_id
                      where w.id = a.worker_id and e.project_id = a.project_id and e.entry_date = a.work_date and e.hours > 0);

-- ── what a work order's direct cost leaves out (2784): a vendor's worker and crew are not labour that waits ──
CREATE OR REPLACE FUNCTION public.work_order_cost_left_out(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_project_id uuid;
  v_wo_currency text;
  v_proj_currency text;
  v_org_currency text;
  v_erp boolean;
  v_show_prices boolean;
  v_labour_on boolean;
  v_stock_eff date;
  v_fin jsonb;
  v_fin_currency text;
  v_items jsonb;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select w.project_id, w.currency, p.currency
    into v_project_id, v_wo_currency, v_proj_currency
    from public.work_orders w
    join public.projects p on p.id = w.project_id and p.org_id = w.org_id
   where w.id = p_work_order_id and w.org_id = v_org;

  if not found or not public.project_money_in_scope(v_project_id) then   -- mut:pm_scope
    raise exception 'work order not found' using errcode = 'P0002';
  end if;

  v_show_prices := public.actor_may_see_prices_now();   -- mut:hide_prices
  v_erp := public.org_reads_erp_ledger();
  v_labour_on := public.labour_cost_enabled(v_org);
  select s.effective_on into v_stock_eff from public.stock_issue_cost_settings s where s.org_id = v_org;
  select o.default_currency into v_org_currency from public.organizations o where o.id = v_org;
  v_fin := public.get_project_finances(v_project_id)->'actuals';
  v_fin_currency := v_fin->>'currency';

  with proj_purchases as materialized (
    select p.id, p.currency, p.status, p.work_order_id, public.procurement_paid_pre_tax(p) as paid
      from public.procurements p
     where not v_erp
       and p.org_id = v_org and p.project_id = v_project_id
       and p.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(p.id)
  ), paid_purchases as materialized (
    select distinct pay.procurement_id
      from public.payments pay
      join proj_purchases p on p.id = pay.procurement_id
     where pay.org_id = v_org and pay.status = 'Paid'
       and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
  ), linked_pay as (
    select pay.invoice_id,
           sum(pay.amount) as paid,
           bool_or(pay.amount is null or pay.amount::text in ('NaN', 'Infinity', '-Infinity')
                   or pay.currency is distinct from pr.currency) as unreadable
      from public.payments pay
      join proj_purchases pr on pr.id = pay.procurement_id
     where pay.org_id = v_org and pay.invoice_id is not null and pay.status = 'Paid'
       and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.invoice_id
  ), bill_linked as (
    -- The bill-linked share of what direct cost counts, as work_order_cost_amounts (2768 bill_amounts) computes it.
    select i.procurement_id, i.id,
           case when coalesce(lp.unreadable, false) or i.amount is null or i.amount::text in ('NaN', 'Infinity', '-Infinity')
                     or i.currency is distinct from pr.currency then null::numeric
                when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                      - coalesce(i.withheld_amount, 0)) > 0
                then round(lp.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                     / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                         - coalesce(i.withheld_amount, 0)), 2)
                else lp.paid end as share
      from linked_pay lp
      join public.procurement_invoices i on i.id = lp.invoice_id and i.org_id = v_org
      join proj_purchases pr on pr.id = i.procurement_id
  ), purchase_unlinked as (
    -- Paid on the purchase but not linked to a bill: direct cost counts it as the purchase balance (2768 remainders).
    select pr.id as procurement_id, pr.currency,
           case when pr.paid is null or bool_or(b.id is not null and b.share is null) then null::numeric
                else greatest(pr.paid - coalesce(sum(b.share), 0), 0) end as unlinked
      from proj_purchases pr left join bill_linked b on b.procurement_id = pr.id
     group by pr.id, pr.currency, pr.paid
  ), unpaid_bills as (
    select i.id, i.procurement_id, i.currency,
           case
             when i.amount is null or i.amount::text in ('NaN', 'Infinity', '-Infinity')
                  or coalesce(lp.unreadable, false)
                  or (lp.invoice_id is not null and i.currency is distinct from pr.currency) then null::numeric
             else greatest(
               (case when i.tax_treatment = 'inclusive' then round(i.amount - coalesce(i.tax_amount, 0), 2)
                     else round(i.amount, 2) end)
               - coalesce(
                   case
                     when lp.invoice_id is null then 0::numeric
                     when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                           - coalesce(i.withheld_amount, 0)) > 0
                     then round(lp.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                                / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                                    - coalesce(i.withheld_amount, 0)), 2)
                     else lp.paid
                   end, 0::numeric),
               0::numeric)
           end as unpaid
      from public.procurement_invoices i
      join proj_purchases pr on pr.id = i.procurement_id
      left join linked_pay lp on lp.invoice_id = i.id
      left join public.purchase_orders po on po.id = i.po_id and po.procurement_id = pr.id and po.org_id = v_org
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1
                    then min(x.work_order_id::text)::uuid end as work_order_id
          from public.procurement_receipts x
         where x.org_id = v_org and x.procurement_id = pr.id and i.po_id is not null and x.po_id = i.po_id
      ) gr on true
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1
                    then min(x.work_order_id::text)::uuid end as work_order_id
          from public.purchase_requests x
         where x.org_id = v_org and x.procurement_id = pr.id
      ) rq on true
     where i.org_id = v_org and i.voided_at is null
       and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       and coalesce(i.work_order_id, po.work_order_id, gr.work_order_id, rq.work_order_id) = p_work_order_id
       -- Exclude invoices on a purchase already marked Paid via unlinked payment (counted through purchase_balance).
       and not (lp.invoice_id is null and pr.status = 'Paid' and exists (select 1 from paid_purchases pp where pp.procurement_id = pr.id))
  ), unpaid_bills_open as (
    select id, procurement_id, currency, unpaid from unpaid_bills where unpaid is null or unpaid > 0
  ), bill_purchase as (
    -- ponytail: the whole unlinked paid amount is taken off this work order's bills (then its orders), so a purchase split
    -- across work orders is understated here, never double counted; prorate by work order if that ever matters.
    select b.procurement_id, count(*) as cnt, min(b.currency) as currency,
           bool_or(b.unpaid is null) or u.unlinked is null or count(distinct b.currency) > 1
             or bool_or(b.currency is distinct from u.currency) as unreadable,
           greatest(sum(b.unpaid) - coalesce(u.unlinked, 0), 0) as unpaid,                    -- mut:unlinked_cap
           greatest(coalesce(u.unlinked, 0) - coalesce(sum(b.unpaid), 0), 0) as unlinked_left
      from unpaid_bills_open b join purchase_unlinked u on u.procurement_id = b.procurement_id
     group by b.procurement_id, u.unlinked, u.currency
  ), bill_purchase_open as (
    select * from bill_purchase where unreadable or unpaid > 0
  ), open_pos as (
    select po.id, po.procurement_id, po.currency,
           case when po.amount is null or po.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                else round(po.amount, 2) end as amount
      from public.purchase_orders po
      join proj_purchases pr on pr.id = po.procurement_id
     where po.org_id = v_org
       and pr.status not in ('Cancelled', 'Rejected')
       and coalesce(po.erp_docstatus, 1) <> 2 and po.erp_cancelled_at is null
       and po.status in ('Issued', 'Acknowledged', 'Closed')   -- mut:draft_po: a Draft order is not a commitment (as 2768)
       and coalesce(po.work_order_id, pr.work_order_id) = p_work_order_id
       and not exists (
         select 1 from public.procurement_invoices i
          where i.org_id = v_org and i.procurement_id = pr.id
            and (i.po_id = po.id or i.po_id is null)
            and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       )
  ), po_purchase as (
    -- What is still paid but not yet taken by this work order's bills comes off the open orders (no double count).
    select o.procurement_id, count(*) as cnt, min(o.currency) as currency,
           bool_or(o.amount is null) or count(distinct o.currency) > 1 or bool_or(o.currency is distinct from u.currency)
             or u.unlinked is null or (bp.procurement_id is not null and bp.unreadable) as unreadable,
           greatest(sum(o.amount) - case when bp.procurement_id is not null then bp.unlinked_left else coalesce(u.unlinked, 0) end, 0) as amount
      from open_pos o
      join purchase_unlinked u on u.procurement_id = o.procurement_id
      left join bill_purchase bp on bp.procurement_id = o.procurement_id
     group by o.procurement_id, u.unlinked, u.currency, bp.procurement_id, bp.unreadable, bp.unlinked_left
  ), po_purchase_open as (
    select * from po_purchase where unreadable or amount > 0
  ), open_grs as (
    select gr.id
      from public.procurement_receipts gr
      join proj_purchases pr on pr.id = gr.procurement_id
      left join public.purchase_orders po on po.id = gr.po_id and po.org_id = v_org
     where gr.org_id = v_org
       and pr.status not in ('Cancelled', 'Rejected')
       and coalesce(gr.erp_docstatus, 1) <> 2 and gr.erp_cancelled_at is null
       and coalesce(gr.work_order_id, po.work_order_id, pr.work_order_id) = p_work_order_id
       and not exists (
         select 1 from public.procurement_invoices i
          where i.org_id = v_org and i.procurement_id = pr.id
            and (gr.po_id is null or i.po_id is null or i.po_id = gr.po_id)
            and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       )
       and not exists (select 1 from paid_purchases pp where pp.procurement_id = pr.id)
  ), uncounted_stock_docs as (
    select d.id, -sum(l.value_delta) as val
      from public.stock_documents d
      join public.stock_ledger l on l.document_id = d.id and l.org_id = d.org_id
     where d.org_id = v_org and d.status = 'Posted' and d.work_order_id = p_work_order_id
       and ((d.kind in ('issue', 'return') and d.project_id = v_project_id) or d.kind = 'count')
       and (v_erp or v_stock_eff is null or d.occurred_on < v_stock_eff or v_proj_currency is distinct from v_org_currency)
     group by d.id
    having coalesce(-sum(l.value_delta), 0) <> 0
  ), unapproved_claims as (
    select c.id, c.currency,
           case when c.amount is null or c.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                else round(c.amount, 2) end as amount
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = v_project_id and c.work_order_id = p_work_order_id
       and c.kind = 'claim'
       and (
         c.status in ('Draft', 'Submitted')
         or (v_erp and c.status in ('Approved', 'Paid') and not exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
         ))
       )
  ), unapproved_labour_rows as (
    select e.id from public.timesheet_entries e
      join public.timesheets t on t.id = e.timesheet_id and t.org_id = e.org_id
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.hours > 0 and t.status <> 'Approved'
    union all
    select a.id from public.attendance_days a
     where a.org_id = v_org and a.project_id = v_project_id and a.work_order_id = p_work_order_id
       and a.status = 'present' and a.approved_at is null and a.timesheet_entry_id is null
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')   -- the vendor's bill is the cost
       and (coalesce(a.hours, 0) + coalesce(a.overtime_hours, 0)) > 0
    union all
    select h.id from public.headcount_days h
     where h.org_id = v_org and h.work_order_id = p_work_order_id
       and h.approved_at is null and h.head_count > 0
       and not exists (select 1 from public.crews c where c.id = h.crew_id and c.kind = 'vendor')
  ), unrated_labour_rows as (
    select e.id from public.timesheet_entries e
      join public.timesheets t on t.id = e.timesheet_id and t.org_id = e.org_id
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.hours > 0 and t.status = 'Approved'
       and (not v_labour_on or not exists (select 1 from public.labour_rate_for(v_org, t.user_id, e.entry_date)))
    union all
    select d.id from public.labour_cost_attendance_days d
     where d.org_id = v_org and d.project_id = v_project_id and d.work_order_id = p_work_order_id
       and (not v_labour_on or not exists (select 1 from public.labour_attendance_priced_by(v_org, d.worker_id, d.work_date)))
    union all
    select h.id from public.headcount_days h
     where h.org_id = v_org and h.work_order_id = p_work_order_id
       and h.approved_at is not null and h.head_count > 0
       and not exists (select 1 from public.crews c where c.id = h.crew_id and c.kind = 'vendor')
       and (not v_labour_on or not exists (select 1 from public.labour_class_rate_for(v_org, h.class_id, h.work_date)))
  ), unapproved_equip_rows as (
    select e.id from public.equipment_usage_entries e
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.archived_at is null and e.status not in ('Approved', 'Rejected')
  ), mapped_equip_settings as materialized (
    select v.asset_id, v.rate_unit, v.window_from, v.window_to
      from public.equipment_settings_effective(v_org, null) v
     where v.basis = 'hire_rate'
       and v_fin_currency = v_org_currency
       and exists (
         select 1 from jsonb_array_elements(coalesce(v_fin->'categories', '[]'::jsonb)) c
          where c->>'category' = v.charge_category::text and (c->>'mapped')::boolean
       )
  ), unrated_equip_rows as (
    select e.id from public.equipment_usage_entries e
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.archived_at is null and e.status = 'Approved'
       and not exists (
         select 1 from mapped_equip_settings v
          where v.asset_id = e.asset_id and v.rate_unit = e.unit
            and e.work_date between v.window_from and v.window_to
       )
  ), kinds as (
    select 1 as ord, 'unpaid_bill'::text as kind, coalesce(sum(cnt), 0)::integer as cnt,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then min(currency) end as currency,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then round(sum(unpaid), 2)::text end as total
      from bill_purchase_open
    union all
    select 2, 'purchase_order', coalesce(sum(cnt), 0)::integer,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then min(currency) end,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then round(sum(amount), 2)::text end
      from po_purchase_open
    union all
    select 3, 'goods_receipt', count(*)::integer, null::text, null::text
      from open_grs
    union all
    select 4, 'uncounted_stock', count(*)::integer,
           case when v_show_prices then v_org_currency end,
           case when v_show_prices then round(sum(val), 2)::text end
      from uncounted_stock_docs
    union all
    select 5, 'unapproved_claim', count(*)::integer,
           case when v_show_prices and count(distinct currency) = 1 and count(*) filter (where amount is null) = 0
                then min(currency) end,
           case when v_show_prices and count(distinct currency) = 1 and count(*) filter (where amount is null) = 0
                then round(sum(amount), 2)::text end
      from unapproved_claims
    union all
    select 6, 'unapproved_labour', count(*)::integer, null::text, null::text
      from unapproved_labour_rows
    union all
    select 7, 'unrated_labour', count(*)::integer, null::text, null::text
      from unrated_labour_rows
    union all
    select 8, 'unapproved_equipment', count(*)::integer, null::text, null::text
      from unapproved_equip_rows
    union all
    select 9, 'unrated_equipment', count(*)::integer, null::text, null::text
      from unrated_equip_rows
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', k.kind,
    'count', k.cnt,
    'currency', k.currency,
    'total', k.total
  ) order by k.ord), '[]'::jsonb)
    into v_items
    from kinds k
   where k.cnt > 0;

  return jsonb_build_object(
    'workOrderId', p_work_order_id,
    'pricesHidden', not v_show_prices,
    'labourCostEnabled', v_labour_on,
    'stockIssueCostEnabled', v_stock_eff is not null,
    'items', v_items
  );
end $function$;

-- drops: labour_class_locked(uuid,text,uuid,date) | "select 1 from public.labour_cost_attendance_days d" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "cross join lateral public.labour_attendance_priced_by(p_org, d.worker_id, d.work_date) x" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "where d.org_id = p_org and d.work_date >= p_from" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "and case p_kind when 'rate' then x.rate_id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'assignment' then x.assignment_id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'worker' then d.worker_id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'class' then x.class_id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | ") or exists (" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "select 1 from public.headcount_days h" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "cross join lateral public.labour_class_rate_for(p_org, h.class_id, h.work_date) r" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "where h.org_id = p_org and h.approved_at is not null and h.work_date >= p_from" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "and case p_kind when 'rate' then r.id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'class' then h.class_id = p_id" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'assignment' then false" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "when 'worker' then false" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_class_locked(uuid,text,uuid,date) | "else true end" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_cost_class_lines(uuid) | "with org as materialized (select o.id, public.labour_cost_enabled(o.id) as enabled from (select public.auth_org_id() as id) o)," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "cand as materialized (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select distinct a.worker_id, a.work_date" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from public.attendance_days a, org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where a.org_id = org.id and a.project_id = p_project_id and a.status = 'present' and a.approved_at is not null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and a.timesheet_entry_id is null and org.enabled" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), booked as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select w.id, e.project_id, e.entry_date" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from public.people w" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved'" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0, org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where t.org_id = org.id and e.org_id = org.id and w.id in (select c.worker_id from cand c)" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and e.project_id is not null and e.entry_date is not null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), days as materialized (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select a.id, a.org_id, a.worker_id, a.project_id, a.work_order_id, a.crew_id, a.work_date," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "a.hours + coalesce(a.overtime_hours, 0) as hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from public.attendance_days a" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join cand c on c.worker_id = a.worker_id and c.work_date = a.work_date, org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where a.org_id = org.id and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and a.hours + coalesce(a.overtime_hours, 0) > 0" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and (a.worker_id, a.project_id, a.work_date) not in (select b.id, b.project_id, b.entry_date from booked b)" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), ent as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select d.* from (select x.*, bool_or(x.project_id = p_project_id) over (partition by x.worker_id, x.work_date) as here" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from days x) d where d.here" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), classed as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select distinct on (e.id) e.*, a.class_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from ent e" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "left join public.labour_class_assignments a on a.worker_id = e.worker_id and a.org_id = e.org_id and a.archived_at is null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and a.effective_from <= e.work_date and (a.effective_to is null or a.effective_to >= e.work_date)" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "order by e.id, a.effective_from desc" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), looked_up as materialized (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select ent.*, r.found, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from classed ent cross join org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "left join lateral (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select true as found, l.basis, l.amount, l.overtime_multiplier, l.day_hours, l.month_hours from public.labour_cost_rates l" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where l.org_id = org.id and l.subject_kind = 'class' and l.class_id = ent.class_id and l.archived_at is null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and l.effective_from <= ent.work_date and (l.effective_to is null or l.effective_to >= ent.work_date)" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "order by l.effective_from desc limit 1) r on true" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), rated as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select * from looked_up where found" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), cum as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select rated.*, coalesce(sum(rated.hours) over (partition by rated.worker_id, rated.work_date" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from rated" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "), split as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "else cum.rate_amount / cum.month_hours end as hourly" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from cum" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | ")" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select 'attendance_day'::text, s.id, s.work_order_id, c.discipline_id, s.work_date, s.class_id, s.hours, 'hours'::text," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.worker_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from split s left join public.crews c on c.id = s.crew_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where s.project_id = p_project_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "union all" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select 'attendance_day'::text, e.id, e.work_order_id, c.discipline_id, e.work_date, null::uuid, e.hours, 'hours'::text," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "null::numeric, e.worker_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from looked_up e left join public.crews c on c.id = e.crew_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where e.project_id = p_project_id and e.found is null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "union all" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, h.class_id," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "h.head_count * r.day_hours, 'hours'::text," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "round(h.head_count * case r.basis when 'daily' then r.amount when 'hourly' then r.amount * r.day_hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "else r.amount / r.month_hours * r.day_hours end, 2), null::uuid" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from public.headcount_days h" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join org on org.id = h.org_id and org.enabled" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "left join public.crews c on c.id = h.crew_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "cross join lateral public.labour_class_rate_for(org.id, h.class_id, h.work_date) r" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where h.approved_at is not null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "union all" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, null::uuid, null::numeric, 'hours'::text," | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "null::numeric, null::uuid" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "from public.headcount_days h" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "join org on org.id = h.org_id and org.enabled" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "left join public.crews c on c.id = h.crew_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "where h.approved_at is not null" | The formula moved to labour_cost_lines.
-- drops: labour_cost_class_lines(uuid) | "and not exists (select 1 from public.labour_class_rate_for(org.id, h.class_id, h.work_date))" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "with org as (select public.auth_org_id() as id)," | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "proj_days as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select distinct t.user_id, e.entry_date" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id, org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "where e.org_id = org.id and t.org_id = org.id and e.project_id = p_project_id and t.status = 'Approved' and e.hours > 0" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "and public.labour_cost_enabled(org.id)" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "), ent as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select e.id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date, e.hours, t.user_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "join proj_days d on d.user_id = t.user_id and d.entry_date = e.entry_date, org" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "where e.org_id = org.id and t.org_id = org.id and t.status = 'Approved' and e.hours > 0" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "), rated as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select ent.*, r.class_id, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from ent cross join org cross join lateral public.labour_rate_for(org.id, ent.user_id, ent.entry_date) r" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "), cum as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select rated.*, coalesce(sum(rated.hours) over (partition by rated.user_id, rated.entry_date" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from rated" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "), split as (" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours," | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "else cum.rate_amount / cum.month_hours end as hourly" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from cum" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | ")" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "select s.id, s.work_order_id, s.discipline_id, s.entry_date, s.class_id, s.hours," | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.user_id" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "from split s" | The formula moved to labour_cost_lines.
-- drops: labour_cost_priced_lines(uuid) | "where s.project_id = p_project_id" | The formula moved to labour_cost_lines.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "select 1 from public.timesheet_entries e" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org and t.status = 'Approved'" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "where e.org_id = p_org and e.hours > 0 and e.entry_date >= p_from" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "and (case when p_rate is not null then" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "exists (select 1 from public.labour_rate_for(p_org, t.user_id, e.entry_date) x where x.id = p_rate)" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "when p_kind = 'person' then t.user_id = p_person" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "else exists (select 1 from public.profiles pr where pr.id = t.user_id and pr.role::text = p_role) end)" | The same rule, read from labour_cost_lines as one set.
-- drops: labour_rate_locked(uuid,uuid,text,uuid,text,date) | "and (p_rate is not null or exists (select 1 from public.labour_rate_for(p_org, t.user_id, e.entry_date)))" | The same rule, read from labour_cost_lines as one set.
