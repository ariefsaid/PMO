-- 3361_finance_report_with_labour.test.sql — the Finance report gives the same figures after its cost lines are added up before they become JSON.
-- Migration under test: 3311. old_report is the report of 3308, kept here as the reference: it reads each cost line and adds them up afterwards.
-- The organisation has timesheets, attendance and head counts around 1 October 2026, paid purchases and a claim. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:pack_lines: group without before_start ......................... 'SUM-1 ...', 'SUM-2 ...'
--   mut:pack_unknown: sum the known amounts only ....................... 'SUM-1 ...'
--   mut:pack_alone: leave the date out of a line that stands alone ..... 'SUM-1 ...'
--   give the report the cost lines and not the sums .................... 'SUM-1 ...', 'SUM-2 ...'
--   "security definer" on the new function ............................. 'RIGHT-1 ...'
--   give project_plan_actual_sources the sums .......................... 'ROWS-1 ...'
\set pfx 3311
begin;
create extension if not exists pgtap;
select plan(10);
\ir fixtures/322x_labour_seed.inc
update organizations set discipline_profit_enabled = true where id in (pg_temp.lid('a'), pg_temp.lid('b'));
-- Two purchases of c4 without a work order. One is paid in another currency, so that its amount is unknown.
set local session_replication_role = replica;
insert into procurements (id, org_id, code, title, status, total_value, project_id, currency, budget_category, requested_by_id)
  select pg_temp.lid(i), pg_temp.lid('a'), '3311' || i, 'Purchase ' || i, 'Paid', 80, pg_temp.lid('c4'), 'IDR', 'Materials', pg_temp.lid('a6') from unnest(array['66', '67']) i;
insert into payments (id, org_id, procurement_id, pay_number, date, status, amount, currency) values
  (pg_temp.lid('79'), pg_temp.lid('a'), pg_temp.lid('66'), 'PAY-79', '2026-10-10', 'Paid', 80, 'IDR'), (pg_temp.lid('7a'), pg_temp.lid('a'), pg_temp.lid('67'), 'PAY-7A', '2026-10-10', 'Paid', 80, 'USD');
set local session_replication_role = origin;

create or replace function pg_temp.old_report() returns jsonb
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
                        case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference,
                        m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason,
                        sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id) end as person_id, m.labour_class_id, m.before_start
                   from jsonb_to_recordset(s.sources #> '{money,data}') as m(source text, record_id text, project_id text, work_order_id text, discipline_id text, occurred_on text,
                          reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id text, labour_class_id text, before_start boolean)
                  group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start
               ) q)) else s.sources end), '{}'::jsonb)
        from public.project_plan_actual_sources(v_ids) s));
end $$;

-- The order of two lines without a record is free, so the cost lines are compared as a sorted list.
create function pg_temp.sorted(r jsonb) returns jsonb language sql immutable as $$
  select r || jsonb_build_object('sources', (select coalesce(jsonb_object_agg(s.key, case when jsonb_typeof(s.value #> '{money,data}') = 'array'
           then jsonb_set(s.value, '{money,data}', (select coalesce(jsonb_agg(l.value order by l.value::text), '[]'::jsonb) from jsonb_array_elements(s.value #> '{money,data}') l))
           else s.value end), '{}'::jsonb) from jsonb_each(r -> 'sources') s))
$$;
create function pg_temp.money(r jsonb) returns table (project text, line jsonb) language sql immutable as $$
  select s.key, l.value from jsonb_each(r -> 'sources') s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.value #> '{money,data}') = 'array' then s.value #> '{money,data}' else '[]'::jsonb end) l
$$;
-- One person reads both reports with the rights of a signed-in person. A refusal is kept as its code.
create temp table reports (state text, who text, now jsonb, before jsonb, lines jsonb, refused_now text, refused_before text);
create function pg_temp.read_as(p_state text, u text) returns void language plpgsql as $$
declare n jsonb; b jsonb; k jsonb; rn text; rb text; begin
  perform pg_temp.act_as(u);
  perform set_config('role', 'authenticated', true);
  begin n := public.management_pack_earned_billed(); exception when others then rn := sqlstate || ' ' || sqlerrm; end;
  begin b := pg_temp.old_report(); exception when others then rb := sqlstate || ' ' || sqlerrm; end;
  begin k := jsonb_build_object('sources', public.get_projects_plan_actual_sources(array(select key::uuid from jsonb_object_keys(b -> 'sources') key))); exception when others then k := null; end;
  perform set_config('role', 'none', true);
  insert into reports values (p_state, u, pg_temp.sorted(n), pg_temp.sorted(b), k, rn, rb);
end $$;
create function pg_temp.read_all(p_state text) returns void language sql as $$
  select pg_temp.read_as(p_state, u) from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a8', 'a9', 'b1', null]) u
$$;
select pg_temp.read_all('not counted');
select pg_temp.count_from('2026-10-01');
select pg_temp.read_all('counted');
update labour_cost_settings set enabled = false, count_in_project_cost = false, count_from = null where org_id = pg_temp.lid('a');
select pg_temp.read_all('no labour money');
update labour_cost_settings set enabled = true, count_in_project_cost = true, count_from = '2026-10-01' where org_id = pg_temp.lid('a');

-- ── the figures ─────────────────────────────────────────────────────────────────────────────────────
select is_empty($$select state, who, refused_now, refused_before from reports where now is distinct from before or refused_now is distinct from refused_before$$,
  'SUM-1 each person gets the same report as before, with labour counted, not counted and without labour money');
select is((select string_agg(x.who || ' ' || x.lines || ' to ' || x.sums, ', ' order by x.who) from (
             select r.who, (select count(*) from pg_temp.money(r.lines)) as lines, (select count(*) from pg_temp.money(r.now)) as sums from reports r where r.state = 'counted' and r.now -> 'sources' <> '{}') x),
  'a1 27 to 24, a2 27 to 24, a3 27 to 24, a4 36 to 35', 'SUM-2 the report has fewer cost lines than there are records');
select is_empty($$select r.state, r.who, x.source, x.reason from reports r cross join lateral (
      select coalesce(a.source, b.source) as source, coalesce(a.reason, b.reason) as reason, a.total as one, b.total as other, a.hours as one_hours, b.hours as other_hours
        from (select project, line ->> 'source' as source, line ->> 'reason' as reason, line ->> 'before_start' as early, case when count(line ->> 'amount') = count(*) then sum((line ->> 'amount')::numeric) end as total, sum((line ->> 'quantity')::numeric) as hours from pg_temp.money(r.now) group by 1, 2, 3, 4) a
        full join (select project, line ->> 'source' as source, line ->> 'reason' as reason, line ->> 'before_start' as early, case when count(line ->> 'amount') = count(*) then sum((line ->> 'amount')::numeric) end as total, sum((line ->> 'quantity')::numeric) as hours from pg_temp.money(r.lines) group by 1, 2, 3, 4) b
          using (project, source, reason, early)) x
     where (x.one, x.one_hours) is distinct from (x.other, x.other_hours)$$, 'SUM-3 each sum of money and of hours is the sum of the records, and unknown when one amount is unknown');
select is((select sum((line ->> 'amount')::numeric) from reports r cross join lateral pg_temp.money(r.now) m
            where r.state = 'counted' and r.who = 'a3' and m.project = pg_temp.lid('c1')::text and m.line ->> 'source' in ('timesheet_entry', 'attendance_day', 'headcount_day') and not (m.line ->> 'before_start')::boolean),
  pg_temp.ref('c1'), 'SUM-4 the labour of a project in the report is the approved hours at their rates, from the start date');
select is((select count(distinct (state, who)) from reports r where exists (select 1 from pg_temp.money(r.now) m where m.line ->> 'source' = 'attendance_day' and m.line ->> 'amount' is not null)), 8::bigint,
  'SUM-5 the comparison holds labour money for the four roles, counted and not counted');

-- ── the rights ──────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(coalesce(who, 'nobody') || ' ' || coalesce(refused_now, (select count(*)::text from jsonb_object_keys(now -> 'sources'))), ', ' order by who nulls last) from reports where state = 'counted'),
  'a1 4, a2 4, a3 4, a4 4, a5 0, a6 0, a8 42501 LIGHT_ACCOUNT: this account has one phone home screen and cannot read this, a9 42501 active organization required, b1 0, nobody 42501 active organization required', 'RIGHT-1 who reads how many projects, and who is refused');
select is((select count(*) from reports r cross join lateral pg_temp.money(r.now) m where r.who = 'a4' and m.line ->> 'amount' is not null
             and m.line ->> 'source' in ('timesheet_entry', 'attendance_day', 'headcount_day') and (m.line ->> 'person_id' is not null or m.line ->> 'record_id' is not null or m.line ->> 'labour_class_id' is not null or m.line ->> 'quantity' is not null)),
  0::bigint, 'RIGHT-2 a Project Manager gets labour money without a person, a record, a class or hours');
select is((select string_agg(r, ' ') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.get_projects_plan_actual_sources(uuid[], boolean)', 'execute'))
          || (select case when p.prosecdef then ' definer' else ' invoker' end from pg_proc p where p.oid = 'public.get_projects_plan_actual_sources(uuid[], boolean)'::regprocedure),
  'authenticated service_role invoker', 'RIGHT-3 only signed-in people call the new function, and it runs with their rights');

-- ── the other reader ────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('a3');
select is((select count(*) from public.project_plan_actual_sources(array[pg_temp.lid('c1')]) s cross join lateral jsonb_array_elements(s.sources #> '{money,data}') l),
  (select count(*) from public.work_order_cost_amounts(pg_temp.lid('c1'))), 'ROWS-1 the page of a project still gets one line for each record');
select results_eq($$select project_id, sources from public.project_plan_actual_sources(array[pg_temp.lid('c1'), pg_temp.lid('c2')])$$,
  $$select project_id, sources from public.get_projects_plan_actual_sources(array[pg_temp.lid('c1'), pg_temp.lid('c2')], false)$$, 'ROWS-2 and both functions give that answer');
select * from finish();
rollback;
