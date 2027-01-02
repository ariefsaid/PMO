-- Rollback of 3367: labour_cost_lines (3308) and dp_cost_people (3364) get their bodies back, and the four functions of 3367 go. No table changed.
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

create or replace function public.dp_cost_people(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan
  set jit = off set work_mem = '512kB' set hash_mem_multiplier = 4 as $$
declare
  v_projects uuid[] := array(select p.id from public.projects p where p.org_id = p_org and p.id = any(p_projects));
  v_workers uuid[] := public.dp_people_scope(p_org, v_projects, p_from, p_to);
  v_bare uuid[] := array(       -- the logins with hours here, approved or submitted, and without a people row
    select distinct t.user_id from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org
     where e.org_id = p_org and e.project_id = any(v_projects) and e.entry_date between p_from and p_to and t.status in ('Approved', 'Submitted') and e.hours > 0
       and not exists (select 1 from public.people w where w.org_id = p_org and w.profile_id = t.user_id));
  v_heads boolean := exists (select 1 from public.headcount_days h join public.work_orders w on w.id = h.work_order_id and w.project_id = any(v_projects)
                              where h.org_id = p_org and h.approved_at is not null and h.work_date between p_from and p_to);
  v_currency text;
  v_no_day varbit := repeat('0', greatest(p_to - p_from + 1, 0))::varbit;
begin
  select o.default_currency into v_currency from public.organizations o where o.id = p_org;
  -- $1 p_org, $2 v_workers, $3 p_from, $4 p_to, $5 v_projects, $6 v_bare, $7 v_heads, $8 v_currency, $9 v_no_day
  return query execute $q$
  with who as materialized (
    select w.id, coalesce(w.profile_id, w.id) as person from public.people w where w.org_id = $1 and w.id = any($2) and w.kind = 'own'
  ), cal as materialized (
    select c.day, c.is_working, c.is_last_working_day as is_last from public.org_working_days($1, $3, $4) c
     limit greatest($4 - $3 + 1, 0)          -- it has one row for each day. The limit tells the planner so, and then it hashes the days and not the records
  ), spans as materialized (
    select s.* from public.dp_person_spans($1, $2, $3, $4) s
  ), lines as materialized (
    select who.person, l.work_date, l.project_id, l.hours, l.amount, l.priced, l.unpriced from public.dp_people_lines($1, $2, $3, $4) l join who on who.id = l.worker_id
  ), worked as materialized (   -- one bit for each day with approved hours. So a day is looked up in the row of its person, not among all the records
    select l.person, bit_or(set_bit($9, l.work_date - $3, 1)) as days, count(*) as records from lines l group by l.person
  ), several as materialized (   -- the days of a person with more than one record. Nearly every day has one, and its record needs no putting together
    select l.person, l.work_date from worked w join lines l on l.person = w.person where w.records > bit_count(w.days)                     -- mut:dpp_several
     group by l.person, l.work_date having count(*) > 1
  ), shared as (
    select x.person, x.work_date, array_agg(x.project_id order by x.project_id) as projects, array_agg(x.hours order by x.project_id) as hours,
           array_agg(x.amount order by x.project_id) as amounts, array_agg(x.priced order by x.project_id) as priced, array_agg(x.unpriced order by x.project_id) as unpriced
      from (select l.person, l.work_date, l.project_id, sum(l.hours) as hours, sum(l.amount) as amount, sum(l.priced)::integer as priced, sum(l.unpriced)::integer as unpriced
              from several m join lines l on l.person = m.person and l.work_date = m.work_date group by l.person, l.work_date, l.project_id) x
     group by x.person, x.work_date
  ), placed as materialized (   -- those days with the cost of the day
    select h.*, s.basis, c.is_working, case when c.is_last then s.last_part else s.day_part end as day_cost
      from shared h join spans s on s.person = h.person and h.work_date between s.from_day and s.to_day join cal c on c.day = h.work_date where h.projects && $5
  ), shares as materialized (   -- one split for each amount and set of hours
    select k.day_cost, k.hours, public.dp_split_amount(k.day_cost, k.hours) as parts
      from (select distinct p.day_cost, p.hours from placed p where cardinality(p.projects) > 1 and p.day_cost is not null) k
  ), here as (   -- the hours of each person, project and day, with the share of the monthly part
    select l.project_id, l.work_date, l.hours, l.amount, l.priced, l.unpriced, s.basis, c.is_working, case when c.is_last then s.last_part else s.day_part end as part
      from lines l join spans s on s.person = l.person and l.work_date between s.from_day and s.to_day join cal c on c.day = l.work_date
     where l.project_id = any($5) and not exists (select 1 from several m where m.person = l.person and m.work_date = l.work_date)
    union all
    select x.project_id, h.work_date, x.hours, x.amount, x.priced, x.unpriced, h.basis, h.is_working, x.part
      from placed h left join shares k on cardinality(h.projects) > 1 and k.day_cost = h.day_cost and k.hours = h.hours
      cross join lateral unnest(h.projects, h.hours, h.amounts, h.priced, h.unpriced, case when cardinality(h.projects) > 1 then k.parts else array[h.day_cost] end) x(project_id, hours, amount, priced, unpriced, part)
     where x.project_id = any($5)
  ), sides as (
    -- Each record belongs to one side, by the rate of the day. by_month: the monthly part is the cost, so the amount of the hours is left out. A
    -- person without a rate is missing there on a working day. by_day: a rate by the day or hour, and a day off of a person without a rate.
    -- A day off of a person paid by the month adds nothing.
    select h.project_id, h.work_date, z.by_month, count(*) as people, sum(h.hours) as hours, sum(h.part) as part, count(h.part) as parts,
           sum(h.amount) as amount, sum(h.priced) as priced, sum(h.unpriced) as unpriced
      from here h cross join lateral (select case when h.is_working and (h.basis is null or h.basis = 'monthly') then true                          -- mut:dpp_working
                                                  when h.basis in ('daily', 'hourly') or h.basis is null then false end as by_month) z              -- mut:dpd_basis, mut:dpd_no_rate
     where z.by_month is not null group by h.project_id, h.work_date, z.by_month
  ), monthly as (
    select d.project_id, d.work_date, d.people, d.part, 0::numeric as unused, d.parts as priced, d.people - d.parts as missing, d.hours from sides d where d.by_month
    union all
    select s.home_project_id, c.day, count(*), sum(x.day_cost), sum(x.day_cost), count(x.day_cost), count(*) - count(x.day_cost), 0
      from spans s left join worked w on w.person = s.person join cal c on c.is_working and c.day between s.from_day and s.to_day cross join lateral (select case when c.is_last then s.last_part else s.day_part end as day_cost) x
     where (s.basis is null or s.basis = 'monthly') and s.home_project_id = any($5) and coalesce(get_bit(w.days, c.day - $3), 0) = 0      -- mut:dpp_idle_day
     group by s.home_project_id, c.day
  ), bare as materialized (
    select l.profile_id as person, l.project_id, l.work_date, l.hours, l.amount
      from public.labour_cost_lines(p_projects => $5, p_workers => $6, p_from => $3, p_to => $4, p_sources => array['timesheet_entry'], p_lock_org => $1) l
     where cardinality($6) > 0
  ), day_lines as (
    select d.project_id, d.work_date, d.people, d.amount, d.hours, d.priced, d.unpriced from sides d where not d.by_month
    union all
    select b.project_id, b.work_date, count(distinct b.person), sum(b.amount), sum(b.hours), count(b.amount), count(*) - count(b.amount) from bare b group by b.project_id, b.work_date
    union all
    select l.project_id, l.work_date, h.head_count, l.amount, l.hours, (l.amount is not null)::integer, (l.amount is null)::integer
      from public.labour_cost_lines(p_projects => $5, p_from => $3, p_to => $4, p_sources => array['headcount_day'], p_lock_org => $1) l
      join public.headcount_days h on h.id = l.record_id left join public.crews k on k.id = h.crew_id
     where $7 and k.kind is distinct from 'vendor'                                                                                      -- mut:dpd_vendor_crew
  ), waits as materialized (
    select t.user_id as person, e.project_id, e.entry_date as work_date, e.hours, true as sheet, null::uuid as worker
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.org_id = $1
     where e.org_id = $1 and e.project_id = any($5) and e.entry_date between $3 and $4 and t.status = 'Submitted' and e.hours > 0
    union all
    select who.person, a.project_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0), false, a.worker_id
      from public.attendance_days a join who on who.id = a.worker_id
     where a.org_id = $1 and a.project_id = any($5) and a.work_date between $3 and $4 and a.status = 'present'
       and a.submitted_at is not null and a.approved_at is null and a.timesheet_entry_id is null and a.hours + coalesce(a.overtime_hours, 0) > 0
  ), rate_days as (   -- the days on which a rate starts or ends. Between two of them the rate of a login cannot change
    select $3 as day
    union select x.day from public.labour_cost_rates r cross join lateral (values (r.effective_from), (r.effective_to + 1)) x(day)
           where cardinality($6) > 0 and r.org_id = $1 and r.archived_at is null and x.day > $3 and x.day <= $4                 -- mut:dpd_bare_days
  ), rate_ranges as materialized (
    select d.day as from_day, coalesce(lead(d.day) over (order by d.day) - 1, $4) as to_day from rate_days d
  ), bare_rates as materialized (   -- asked once for each login and range, not once for each day
    select d.person, d.from_day, d.to_day, public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) as hourly
      from (select distinct w.person, g.from_day, g.to_day from waits w join rate_ranges g on w.work_date between g.from_day and g.to_day where w.person = any($6)) d
      left join lateral public.labour_rate_for($1, d.person, d.from_day) r on true                                                       -- mut:dpd_bare_waits
  ), class_waits as materialized (   -- waiting attendance on a day with a role rate by the day or hour, which prices timesheets only
    select w.worker, w.work_date from waits w join spans s on s.person = w.person and w.work_date between s.from_day and s.to_day where not w.sheet and s.source = 'role' and s.hourly is not null
  ), class_days as (   -- the days on which the class of the person or a rate of that class starts or ends
    select distinct k.worker, $3 as day from class_waits k
    union select a.worker_id, x.day from public.labour_class_assignments a
            left join public.labour_cost_rates r on r.org_id = $1 and r.subject_kind = 'class' and r.class_id = a.class_id and r.archived_at is null
           cross join lateral (values (a.effective_from), (a.effective_to + 1), (r.effective_from), (r.effective_to + 1)) x(day)
           where a.org_id = $1 and a.archived_at is null and a.worker_id in (select k.worker from class_waits k) and x.day > $3 and x.day <= $4   -- mut:dpd_class_days
  ), class_ranges as materialized (
    select d.worker, d.day as from_day, coalesce(lead(d.day) over (partition by d.worker order by d.day) - 1, $4) as to_day from class_days d
  ), class_prices as materialized (   -- asked once for each person and range, not once for each record
    select g.worker, g.from_day, g.to_day, public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) as hourly
      from class_ranges g cross join lateral public.labour_class_for($1, g.worker, g.from_day) a cross join lateral public.labour_class_rate_for($1, a.class_id, g.from_day) r
     where exists (select 1 from class_waits k where k.worker = g.worker and k.work_date between g.from_day and g.to_day)
  ), waiting as (   -- pending null: no rate
    -- hours of a person, project and day that are approved, or wait in a timesheet too, are the same hours
    select w.project_id, w.work_date, round(w.hours * case when s.source = 'own' or s.source = case when w.sheet then 'role' else 'class' end then s.hourly else k.hourly end, 2) as pending   -- mut:dpd_wait_source
      from waits w join spans s on s.person = w.person and w.work_date between s.from_day and s.to_day and (s.hourly is not null or s.basis is null)      -- mut:dpd_wait_missing
      left join class_prices k on s.source = 'role' and k.worker = w.worker and w.work_date between k.from_day and k.to_day                     -- mut:dpd_wait_class
     where not exists (select 1 from lines l where l.person = w.person and l.work_date = w.work_date and l.project_id = w.project_id)
       and (w.sheet or not exists (select 1 from waits s where s.sheet and s.person = w.person and s.project_id = w.project_id and s.work_date = w.work_date))  -- mut:dpd_wait_once
    union all
    select w.project_id, w.work_date, round(w.hours * r.hourly, 2)
      from waits w join bare_rates r on r.person = w.person and w.work_date between r.from_day and r.to_day
     where not exists (select 1 from bare b where b.person = w.person and b.work_date = w.work_date and b.project_id = w.project_id)
    union all
    select w.project_id, h.work_date, round(h.head_count * public.labour_hour_price(r.basis, r.amount, r.day_hours, r.month_hours) * r.day_hours, 2)
      from public.work_orders w join public.headcount_days h on h.work_order_id = w.id and h.org_id = $1 left join public.crews k on k.id = h.crew_id
      left join lateral public.labour_class_rate_for($1, h.class_id, h.work_date) r on true
     where w.org_id = $1 and w.project_id = any($5) and h.work_date between $3 and $4 and h.approved_at is null and k.kind is distinct from 'vendor'  -- mut:dpd_heads_wait
  ), parts as (
    select m.project_id, m.work_date, 'people_monthly'::text as group_key, m.people, m.part, m.unused, 0::numeric as pending, m.priced, m.missing, m.hours from monthly m
    union all
    select l.project_id, l.work_date, 'people_day_hour', l.people, l.amount, 0, 0, l.priced, l.unpriced, coalesce(l.hours, 0) from day_lines l
    union all
    select w.project_id, w.work_date, 'people_day_hour', 0, null, 0, coalesce(w.pending, 0), (w.pending is not null)::integer, (w.pending is null)::integer, 0 from waiting w
  )
  select t.project_id, t.work_date, t.group_key,
          case when t.home_currency then t.amount else 0 end, case when t.home_currency then t.unused else 0 end, 0::numeric,
          case when t.home_currency then t.pending else 0 end, t.missing, case when t.home_currency then 0 else t.priced end,
          case when t.home_currency or t.part is null then '{}'::jsonb else jsonb_build_object($8, t.amount) end, t.people, t.hours, false
    from (select p.project_id, p.work_date, p.group_key, j.currency is not distinct from $8 as home_currency,                      -- mut:dpp_currency
                 sum(p.part) as part, coalesce(sum(p.part), 0) as amount, coalesce(sum(p.unused), 0) as unused, sum(p.pending) as pending,
                 sum(p.missing)::integer as missing, sum(p.priced)::integer as priced, sum(p.people)::integer as people, sum(p.hours) as hours
            from parts p join public.projects j on j.id = p.project_id
           where p.project_id = any($5)
           group by p.project_id, p.work_date, p.group_key, j.currency) t
$q$ using p_org, v_workers, p_from, p_to, v_projects, v_bare, v_heads, v_currency, v_no_day;
end $$;

drop function public.labour_hour_lines(uuid, uuid[], uuid[], date, date);
drop function public.labour_hour_prices(uuid, uuid[], uuid[]);
drop function public.labour_line_amount(numeric, numeric, numeric, numeric, numeric);
drop function public.labour_person_rows(uuid);
