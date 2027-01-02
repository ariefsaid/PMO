-- 3226_labour_cost_days.sql — the approved labour of many projects is read from day rows (ADR-0120, amendment).
--   labour_cost_days: one row for each project and work date with a labour line. labour_cost_days_refresh fills it, only from labour_cost_lines.
--     It holds every date, also before the start date, so a move of the start date changes no row.
--   labour_cost_days_stale: one row for each change that is not in the day rows yet, with its first and last date. infinity is an open end.
--   labour_cost_day_lines: the lines of labour_cost_lines as the refresh and the core add them up. It only reads, so it is parallel
--     restricted: the default, parallel unsafe, would keep the core from adding up the day rows with parallel workers.
--   project_labour_cost_core: adds up the day rows, and prices the hours again from the first to the last stale date. The answer is the
--     true answer at every moment, also in the transaction that made the change. It never depends on the refresh.
--   labour_cost_days_mark: the trigger that marks the dates, on each table that labour_cost_lines and its functions read. The list is below.
--   labour_cost_days_refresh: a job runs it every minute.
-- A load that runs without triggers must add a mark for the whole range by itself.
-- The mark is written at the end of each statement: a row trigger that reads the cost inside the changing statement still reads the old sum.
-- The list of triggers leaves out what cannot change an answer:
--   a new person, crew, work order, login or timesheet has no hours yet, and one with hours or rates cannot be deleted (foreign keys);
--   labour_cost_classes is read by its id only; the currency, the start date and a ledger are read by the core itself, at each call.
--   Its plans are made for the given arguments (force_custom_plan), as in labour_cost_lines.
-- Proven by supabase/tests/3226_labour_cost_days.test.sql and 3226_labour_cost_days_at_once.test.sql.
-- Reverse: rollback/3226_labour_cost_days_down.sql.
-- drops: project_labour_cost_core(uuid[],date,date) | "case when p.currency is distinct from o.default_currency and count(l.record_id) > 0 then null::numeric" | a day row says that there was a line
-- drops: project_labour_cost_core(uuid[],date,date) | "else coalesce(sum(l.amount), 0) end," | the sums come from the day rows
-- drops: project_labour_cost_core(uuid[],date,date) | "coalesce(sum(u.hours), 0), coalesce(sum(u.hours) filter (where l.amount is null), 0)," | labour_cost_day_lines holds this rule now
-- drops: project_labour_cost_core(uuid[],date,date) | "max(l.work_date)::timestamp at time zone 'UTC', v_from" | the last day comes from the day rows
-- drops: project_labour_cost_core(uuid[],date,date) | "left join public.labour_cost_lines(p_projects => p_projects, p_from => greatest(p_from, v_from), p_to => p_to) l on l.project_id = p.id" | the day rows, and labour_cost_lines for the stale dates
-- drops: project_labour_cost_core(uuid[],date,date) | "left join public.headcount_days h on l.source = 'headcount_day' and l.hours is null and h.id = l.record_id" | labour_cost_day_lines holds this rule now
-- drops: project_labour_cost_core(uuid[],date,date) | "cross join lateral (select coalesce(l.hours, h.head_count * 8) as hours) u" | labour_cost_day_lines holds this rule now
-- drops: project_labour_cost_core(uuid[],date,date) | "where p.org_id = v_org and p.id = any (p_projects)" | the same line, last in the statement
-- drops: project_labour_cost_core(uuid[],date,date) | "group by p.id, p.currency, o.default_currency;" | the rows are added up before the join

create table public.labour_cost_days (
  org_id         uuid    not null references public.organizations(id) on delete cascade,
  project_id     uuid    not null references public.projects(id) on delete cascade,
  work_date      date    not null,
  amount         numeric not null,
  hours          numeric not null,
  unpriced_hours numeric not null,
  primary key (project_id, work_date)
);
create index labour_cost_days_org_date_idx on public.labour_cost_days (org_id, work_date);

create table public.labour_cost_days_stale (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  first_date date not null,
  last_date  date not null
);
create index labour_cost_days_stale_org_idx on public.labour_cost_days_stale (org_id);

alter table public.labour_cost_days enable row level security;
alter table public.labour_cost_days force row level security;
alter table public.labour_cost_days_stale enable row level security;
alter table public.labour_cost_days_stale force row level security;
revoke all on public.labour_cost_days, public.labour_cost_days_stale from public, anon, authenticated;
create policy light_account_deny_select on public.labour_cost_days as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy light_account_deny_select on public.labour_cost_days_stale as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);

-- A stale week and the refresh read the entries of some dates. Without this index each of them reads the entries of all years.
create index timesheet_entries_org_date_idx on public.timesheet_entries (org_id, entry_date);

-- Not a security definer and without a set clause, so that PostgreSQL puts its text into the statement that reads it.
create function public.labour_cost_day_lines(p_org uuid, p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, work_date date, amount numeric, hours numeric)
language sql stable parallel restricted as $$
  -- A head count without a rate has no day length, so it counts people times 8 hours (3221).
  select l.project_id, l.work_date, l.amount, coalesce(l.hours, h.head_count * 8)
    from public.labour_cost_lines(p_projects => p_projects, p_from => p_from, p_to => p_to, p_lock_org => p_org) l
    left join public.headcount_days h on l.source = 'headcount_day' and l.hours is null and h.id = l.record_id
$$;
revoke all on function public.labour_cost_day_lines(uuid, uuid[], date, date) from public, anon, authenticated;

create or replace function public.project_labour_cost_core(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_org uuid := public.auth_org_id();
  v_from date := public.labour_project_cost_from(v_org);
  v_few uuid[];
  v_stale_from date;
  v_stale_to date;
begin
  if v_from is null then return; end if;                                                                                 -- mut:labour_gate
  -- The stale dates, cut to the window. Without a mark the range is empty: infinity to -infinity.
  select greatest(coalesce(min(m.first_date), 'infinity'), v_from, p_from), least(coalesce(max(m.last_date), '-infinity'), p_to)
    into v_stale_from, v_stale_to from public.labour_cost_days_stale m where m.org_id = v_org;
  -- Few projects are read through the key. For many it is faster to read every day row of the organisation: the join below keeps the
  -- asked projects, and a test of each row against a long list takes more time than the sum.
  if cardinality(p_projects) * 10 < (select count(*) from public.projects p where p.org_id = v_org) then v_few := p_projects; end if;
  return query
  select p.id, 'Labor'::public.budget_category,
         case when p.currency is distinct from o.default_currency and l.last_day is not null then null::numeric          -- mut:labour_currency
              else coalesce(d.amount, 0) + coalesce(n.amount, 0) end,
         coalesce(d.hours, 0) + coalesce(n.hours, 0), coalesce(d.unpriced_hours, 0) + coalesce(n.unpriced_hours, 0),
         l.last_day::timestamp at time zone 'UTC', v_from
    from public.projects p
    join public.organizations o on o.id = p.org_id
    left join (                                                                                                          -- the day rows
      select x.project_id, sum(x.amount) as amount, sum(x.hours) as hours, sum(x.unpriced_hours) as unpriced_hours, max(x.work_date) as last_day
        from public.labour_cost_days x
       where x.org_id = v_org and (v_few is null or x.project_id = any (v_few))
         and x.work_date >= greatest(p_from, v_from) and (p_to is null or x.work_date <= p_to)                           -- mut:labour_window
         and x.work_date not between v_stale_from and v_stale_to                                                         -- mut:stale_out
       group by x.project_id) d on d.project_id = p.id
    left join (                                                                                                          -- the stale dates, priced now
      select x.project_id, sum(x.amount) as amount, sum(x.hours) as hours, sum(x.hours) filter (where x.amount is null) as unpriced_hours, max(x.work_date) as last_day
        from public.labour_cost_day_lines(v_org, p_projects, v_stale_from, v_stale_to) x
       where v_stale_from <= v_stale_to                                                                                  -- mut:stale_in
       group by x.project_id) n on n.project_id = p.id
   cross join lateral (select greatest(d.last_day, n.last_day) as last_day) l
   where p.org_id = v_org and p.id = any (p_projects);
end $$;

-- ── which dates a change can touch ─────────────────────────────────────────────────────────────────────────
-- Argument 1: the columns that matter, with the id. An update of other columns gives no changed row.
-- Argument 2: org_id, first and last date of each changed row, read from "changed": the new rows, the old rows, or both for an update.
create function public.labour_cost_days_mark() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changed text := case tg_op when 'INSERT' then 'select %1$s from new_rows' when 'DELETE' then 'select %1$s from old_rows'
                               else '(select %1$s from old_rows except select %1$s from new_rows) union all (select %1$s from new_rows except select %1$s from old_rows)' end;
  v_orgs uuid[];
begin
  if tg_op = 'TRUNCATE' then
    insert into public.labour_cost_days_stale (org_id, first_date, last_date)
      select o.id, '-infinity', 'infinity' from public.organizations o
       where current_setting('transaction_isolation') <> 'read committed'                                                 -- mut:truncate_snapshot
          or exists (select 1 from public.labour_cost_settings s where s.org_id = o.id and s.count_in_project_cost);
    return null;
  end if;
  v_changed := format(v_changed, tg_argv[0]);
  execute format('select array(select distinct c.org_id from (%s) c order by 1)', v_changed) into v_orgs;
  -- An approval locks its timesheet and then marks. An entry takes the two in the same order, or they stop each other.
  if tg_table_name = 'timesheet_entries' then
    execute format('select 1 from public.timesheets t where t.id in (select c.timesheet_id from (%s) c) order by t.id for share', v_changed);   -- mut:sheet_first
  end if;
  -- The lock of labour_count_lock, shared: a change and the start of counting wait for each other, so the one that is later sees the
  -- other. Changes do not wait for each other.
  if tg_table_name = 'labour_cost_settings' then
    perform public.labour_count_lock(o) from unnest(v_orgs) o;                                                            -- mut:start_lock
  else
    perform pg_advisory_xact_lock_shared(hashtextextended('labour_count:' || o::text, 0)) from unnest(v_orgs) o;          -- mut:mark_lock
  end if;
  -- A transaction with one snapshot cannot see that counting started after it began, so it always marks.
  if current_setting('transaction_isolation') = 'read committed' then                                                    -- mut:mark_snapshot
    v_orgs := array(select s.org_id from public.labour_cost_settings s where s.org_id = any (v_orgs) and s.count_in_project_cost);   -- mut:mark_counting
  end if;
  if v_orgs = '{}' then return null; end if;
  execute format('with changed as (%s) insert into public.labour_cost_days_stale (org_id, first_date, last_date)
                  select x.org_id, min(x.first_date), max(x.last_date) from (%s) x(org_id, first_date, last_date) where x.org_id = any ($1) group by x.org_id',
                 v_changed, tg_argv[1]) using v_orgs;
  return null;
end $$;
revoke all on function public.labour_cost_days_mark() from public, anon, authenticated;

do $$
declare
  v_any constant text := 'select org_id, date ''-infinity'', date ''infinity'' from changed';
  t record;
  v_event text;
begin
  for t in select * from (values
    -- the hours. An entry lies in the week of its timesheet (0172), but an entry from before that rule can lie outside it.
    ('timesheets', '{update,delete}'::text[], 'id, org_id, user_id, week_start_date, status',
       'select c.org_id, least(c.week_start_date, min(e.entry_date)), greatest(c.week_start_date + 6, max(e.entry_date)) from changed c
          left join public.timesheet_entries e on e.timesheet_id = c.id where c.status = ''Approved'' group by c.id, c.org_id, c.week_start_date'),
    -- An entry counts when its timesheet is approved. The timesheet is locked whatever its status is, so of an approval and a change of
    -- its hours at the same time the later one sees the other. The test of the status stays outside: inside it would run before the lock.
    -- Without a timesheet the entry goes away together with it, and the status is not known any more. An entry outside the week marks
    -- always: when the same statement takes the approval back, the mark of the timesheet no longer finds the old date.
    ('timesheet_entries', '{insert,update,delete}', 'id, org_id, timesheet_id, project_id, entry_date, hours',
       'select c.org_id, c.entry_date, c.entry_date from changed c
         where coalesce((select t.status = ''Approved'' or c.entry_date not between t.week_start_date and t.week_start_date + 6 from public.timesheets t where t.id = c.timesheet_id for share), true)'),
    ('attendance_days', '{insert,update,delete}', 'id, org_id, worker_id, project_id, work_date, hours, overtime_hours, status = ''present'' and approved_at is not null and timesheet_entry_id is null as counts',
       'select org_id, work_date, work_date from changed where counts'),
    ('headcount_days', '{insert,update,delete}', 'id, org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_at is not null as counts',
       'select org_id, work_date, work_date from changed where counts'),
    -- the rates, from their first to their last day
    ('labour_cost_rates', '{insert,update,delete}', 'id, org_id, subject_kind, person_id, worker_id, role_key, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from, effective_to, archived_at is null as live',
       'select org_id, effective_from, coalesce(effective_to, ''infinity'') from changed where live'),
    ('labour_class_assignments', '{insert,update,delete}', 'id, org_id, worker_id, class_id, effective_from, effective_to, archived_at is null as live',
       'select org_id, effective_from, coalesce(effective_to, ''infinity'') from changed where live'),
    -- what can touch any date
    ('people', '{update}', 'id, org_id, kind, profile_id, archived_at is null as live', v_any),
    ('profiles', '{update}', 'id, org_id, role', v_any),
    ('crews', '{update}', 'id, org_id, kind', v_any),
    ('work_orders', '{update}', 'id, org_id, project_id', v_any),
    -- counting starts: nothing was marked before this moment
    ('labour_cost_settings', '{insert,update}', 'org_id, count_in_project_cost', v_any)) v(source, events, columns, dates)
  loop
    foreach v_event in array t.events loop
      execute format('create trigger labour_cost_days_mark_%s after %1$s on public.%I referencing %s for each statement execute function public.labour_cost_days_mark(%L, %L)',
        v_event, t.source, case v_event when 'insert' then 'new table as new_rows' when 'delete' then 'old table as old_rows' else 'old table as old_rows new table as new_rows' end,
        t.columns, t.dates);
    end loop;
    execute format('create trigger labour_cost_days_mark_truncate after truncate on public.%I for each statement execute function public.labour_cost_days_mark()', t.source);
  end loop;
end $$;

-- ── one order of locks ────────────────────────────────────────────────────────────────────────────────────
-- A saved rate or class takes the lock of labour_count_lock in its mark. The gates lock the row of the setting, so they take the lock
-- first, as a confirm does. In the other order the two stop each other. The rest is the body of 3030 and of 3031.
create or replace function public.labour_class_conditional_gate() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate(); v_enabled boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform pg_advisory_xact_lock_shared(hashtextextended('labour_count:' || v_org::text, 0));                            -- mut:gate_lock
  select enabled into v_enabled from public.labour_cost_settings where org_id = v_org for share;
  if v_enabled is distinct from true then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  return v_org;
end $$;

create or replace function public.labour_conditional_interval_gate() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate(); v_enabled boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'labour conditional writes require read committed' using errcode = '40001';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('labour_count:' || v_org::text, 0));                            -- mut:gate_lock
  select enabled into v_enabled from public.labour_cost_settings where org_id = v_org for share;
  if v_enabled is distinct from true then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  return v_org;
end $$;

-- ── the refresh ────────────────────────────────────────────────────────────────────────────────────────────
-- It reads the marks first and deletes only these, so a change that commits while it runs stays marked. An organisation that another run
-- works on is skipped. After 20 seconds it starts no other organisation: the next run does, the oldest mark first.
create function public.labour_cost_days_refresh() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid;
  v_marks bigint[];
  v_from date;
  v_to date;
begin
  -- With one snapshot it would miss hours that are saved meanwhile and still delete their mark.
  if current_setting('transaction_isolation') <> 'read committed' then                                                   -- mut:refresh_snapshot
    raise exception 'the refresh of labour cost needs read committed' using errcode = '0A000';
  end if;
  -- An organisation that does not count labour needs no marks: counting starts with a mark for the whole range.
  delete from public.labour_cost_days_stale m
   where not exists (select 1 from public.labour_cost_settings s where s.org_id = m.org_id and s.count_in_project_cost);  -- mut:idle_marks
  for v_org in
    select m.org_id from public.labour_cost_days_stale m join public.labour_cost_settings s on s.org_id = m.org_id and s.count_in_project_cost
     group by m.org_id order by min(m.id)
  loop
    exit when clock_timestamp() > statement_timestamp() + interval '20 seconds';
    continue when not pg_try_advisory_xact_lock(hashtextextended('labour_cost_days:' || v_org::text, 0));                  -- mut:refresh_lock
    select array_agg(m.id), min(m.first_date), max(m.last_date) into v_marks, v_from, v_to from public.labour_cost_days_stale m where m.org_id = v_org;
    continue when v_marks is null;
    -- a row that stays the same is not written again
    with fresh as materialized (
      select l.project_id, l.work_date, coalesce(sum(l.amount), 0) as amount, coalesce(sum(l.hours), 0) as hours, coalesce(sum(l.hours) filter (where l.amount is null), 0) as unpriced_hours
        from public.labour_cost_day_lines(v_org, null, v_from, v_to) l
        join public.projects p on p.id = l.project_id and p.org_id = v_org                                                -- mut:own_projects
       group by l.project_id, l.work_date
    ), gone as (
      delete from public.labour_cost_days d
       where d.org_id = v_org and d.work_date between v_from and v_to
         and not exists (select 1 from fresh f where f.project_id = d.project_id and f.work_date = d.work_date)
    )
    insert into public.labour_cost_days as d (org_id, project_id, work_date, amount, hours, unpriced_hours)
      select v_org, f.* from fresh f
      on conflict (project_id, work_date) do update set amount = excluded.amount, hours = excluded.hours, unpriced_hours = excluded.unpriced_hours
       where (d.amount, d.hours, d.unpriced_hours) is distinct from (excluded.amount, excluded.hours, excluded.unpriced_hours);
    delete from public.labour_cost_days_stale m where m.id = any (v_marks);                                                 -- mut:own_marks
  end loop;
end $$;
revoke all on function public.labour_cost_days_refresh() from public, anon, authenticated, service_role;

-- An organisation that counts labour already starts with the whole range.
insert into public.labour_cost_days_stale (org_id, first_date, last_date)
  select s.org_id, '-infinity', 'infinity' from public.labour_cost_settings s where s.count_in_project_cost;

select cron.schedule('labour-cost-days-refresh', '* * * * *', 'select public.labour_cost_days_refresh()');
