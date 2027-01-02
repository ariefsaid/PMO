-- 3300_finance_report_with_labour.test.sql — the Finance report and the project page answer as the definitions before 3300 (3308 and 3118, kept here as old_).
-- Each person reads in four states: labour not priced, priced and not counted, counted, and counted with a connected ledger. An order of lines without a record is free, so
-- the cost lines are compared as a list in one fixed order. Every other part is compared as it is. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   mut:sums_lines: group by the record too ........................................... 'FRL-1 ...' and 'FRL-3 ...'
--   mut:sums_unknown: sum the known amounts only ...................................... 'FRL-1 ...' and 'FRL-4 ...'
--   mut:sums_alone: leave the date or the reference out of a line that stands alone ... 'FRL-1 ...'
--   give project_plan_actual_sources the sums ......................................... 'FRL-2 ...'
--   put the body of 3308 back into management_pack_earned_billed ..................... 'FRL-10 ...'
--   make project_plan_actual_sources_read SECURITY DEFINER ............................ 'FRL-2 ...' and 'FRL-8 ...'
\set pfx 3300
begin;
create extension if not exists pgtap;
select plan(10);
\ir fixtures/322x_labour_seed.inc
set local session_replication_role = replica;
update organizations set discipline_profit_enabled = true where id in (pg_temp.lid('a'), pg_temp.lid('b'));
-- order e1 gets two purchases without a bill. One is paid in another currency, so its amount is unknown.
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id)
  select pg_temp.lid(i), pg_temp.lid('a'), 'Made-up purchase ' || i, 'Ordered', 80, pg_temp.lid('c1'), 'IDR', 'Materials', pg_temp.lid('a6') from unnest(array['66', '67']) i;
insert into purchase_orders (id, org_id, procurement_id, po_number, date, status, amount, currency, work_order_id)
  select pg_temp.lid(o), pg_temp.lid('a'), pg_temp.lid(i), 'PO-' || i, '2026-10-15', 'Issued', 80, 'IDR', pg_temp.lid('e1') from (values ('74', '66'), ('75', '67')) v(o, i);
insert into payments (id, org_id, procurement_id, pay_number, date, status, amount, currency)
  values (pg_temp.lid('79'), pg_temp.lid('a'), pg_temp.lid('66'), 'PAY-79', '2026-10-20', 'Paid', 80, 'IDR'), (pg_temp.lid('7a'), pg_temp.lid('a'), pg_temp.lid('67'), 'PAY-7a', '2026-10-20', 'Paid', 80, 'USD');
set local session_replication_role = origin;

-- ── the earlier definitions ─────────────────────────────────────────────────────────────────────────
create function pg_temp.old_project_plan_actual_sources(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, sources jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id uuid;
  v_ids uuid[];
  v_missing boolean;
  v_source text;
  v_data jsonb;
  v_sources jsonb;
  v_restricted boolean;
begin
  if cardinality(p_project_ids) > 10000 then
    raise exception 'project selection exceeds 10000 entries' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_ids
    from unnest(coalesce(p_project_ids, '{}'::uuid[])) x where x is not null;
  if cardinality(v_ids) > 2048 then
    raise exception 'project selection exceeds 2048 projects' using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    v_sources := '{}'::jsonb;
    v_restricted := false;
    v_missing := false;
    foreach v_source in array array['orders','billing','money','finances','plans','split'] loop
      if v_restricted and v_source in ('plans','split') then
        v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', '[]'::jsonb));
        continue;
      end if;
      begin
        case v_source
        when 'orders' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data
          from (select id, wo_number, title, status, currency from public.work_orders w where w.project_id = v_id) q;
        when 'billing' then
          select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) into v_data
          from (select work_order_id, b.project_id, status, currency, order_net, invoiced, pending, paid,
                       remaining, figures_complete, line_count, unpaid_count
                  from public.work_order_billing b where b.project_id = v_id) q;
        when 'money' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data
            from public.work_order_cost_amounts(v_id) q;
        when 'finances' then
          v_data := public.get_project_finances(v_id);
        when 'plans' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data
          from (select id, work_order_id, section_id, discipline_id, category_id, kind, value::text, note
                  from public.work_order_plan_lines p where p.project_id = v_id) q;
        when 'split' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.work_order_id), '[]'::jsonb) into v_data
          from (select work_order_id, percent from public.project_shared_cost_splits s where s.project_id = v_id) q;
        end case;
        v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', v_data));
      exception when others then
        v_sources := v_sources || jsonb_build_object(v_source,
          jsonb_build_object('error', jsonb_build_object('code', sqlstate, 'message', sqlerrm)));
        if v_source = 'money' then
          v_restricted := true;
          v_missing := sqlstate = 'P0002';
        end if;
      end;
    end loop;
    if v_missing then
      v_sources := v_sources || jsonb_build_object('orders', jsonb_build_object('data', '[]'::jsonb),
        'billing', jsonb_build_object('data', '[]'::jsonb));
    end if;
    project_id := v_id;
    sources := v_sources;
    return next;
  end loop;
end;
$function$;
create function pg_temp.old_management_pack_earned_billed() returns jsonb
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
        from pg_temp.old_project_plan_actual_sources(v_ids) s));
end $$;

-- ── every person in every state ─────────────────────────────────────────────────────────────────────
-- the cost lines of one project in a fixed order
create function pg_temp.in_order(p_sources jsonb) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p_sources #> '{money,data}') = 'array' then jsonb_set(p_sources, '{money,data}',
    (select coalesce(jsonb_agg(l.value order by l.value::text collate "C"), '[]') from jsonb_array_elements(p_sources #> '{money,data}') l)) else p_sources end $$;
create function pg_temp.in_order_all(p_pack jsonb) returns jsonb language sql immutable as $$
  select jsonb_set(p_pack, '{sources}', (select coalesce(jsonb_object_agg(s.key, pg_temp.in_order(s.value)), '{}') from jsonb_each(p_pack -> 'sources') s)) $$;
create temp table report (state text, who text, now jsonb, before jsonb);
create temp table page (state text, who text, project uuid, now jsonb, before jsonb, sums jsonb);
grant all on report, page to authenticated;
create function pg_temp.take(p_state text) returns void language plpgsql as $$
declare w text; ids uuid[] := array(select pg_temp.lid(c) from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c99']) c);
begin
  foreach w in array array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a8', 'a9', 'b1', null] loop
    perform pg_temp.act_as(w);
    perform set_config('role', 'authenticated', true);
    begin
      insert into report select p_state, coalesce(w, 'nobody'), pg_temp.in_order_all(public.management_pack_earned_billed()), pg_temp.in_order_all(pg_temp.old_management_pack_earned_billed());
    exception when others then insert into report select p_state, coalesce(w, 'nobody'), to_jsonb(sqlstate), to_jsonb(sqlstate); end;
    insert into page select p_state, coalesce(w, 'nobody'), n.project_id, pg_temp.in_order(n.sources), pg_temp.in_order(b.sources), pg_temp.in_order(s.sources)
      from public.project_plan_actual_sources(ids) n full join pg_temp.old_project_plan_actual_sources(ids) b using (project_id) full join public.project_plan_actual_sources_read(ids, true) s using (project_id);
    perform set_config('role', 'none', true);
  end loop;
end $$;
update labour_cost_settings set enabled = false where org_id = pg_temp.lid('a');
select pg_temp.take('1 not priced');
update labour_cost_settings set enabled = true where org_id = pg_temp.lid('a');
select pg_temp.take('2 priced');
select pg_temp.count_from('2026-10-01');
select pg_temp.take('3 counted');
set local session_replication_role = replica;
insert into external_org_bindings (org_id, external_tier, status, site_url, secret_ref, config) values (pg_temp.lid('a'), 'erpnext', 'active', 'https://ledger.example.invalid', 'made-up', '{}');
set local session_replication_role = origin;
select pg_temp.take('4 ledger');

select is_empty('select state, who from report where now is distinct from before', 'FRL-1 the report is the same answer for each person in each state');
select is_empty('select state, who, project from page where now is distinct from before', 'FRL-2 and so are the sources of the project page, line for line');
create temp view lines as
  select r.state, r.who, s.key as project, l.value as line from report r cross join lateral jsonb_each(r.now -> 'sources') s cross join lateral jsonb_array_elements(s.value #> '{money,data}') l
   where jsonb_typeof(r.now) = 'object';
select is_empty($$select 1 from lines group by state, who, project, line ->> 'source', line ->> 'work_order_id', line ->> 'discipline_id', line ->> 'currency', line ->> 'reason', line ->> 'quantity_unit',
                    line ->> 'labour_class_id', line ->> 'before_start' having count(*) > 1$$, 'FRL-3 the report has one line for each source, work order, discipline, currency and reason');
select is((select string_agg(distinct coalesce(line ->> 'amount', 'unknown'), ', ') from lines where line ->> 'source' = 'purchase_balance' and line ->> 'reason' = 'counted' and line ->> 'work_order_id' = pg_temp.lid('e1')::text and state < '4'),
  'unknown', 'FRL-4 one unknown amount makes the sum unknown');
-- The cases are not empty: who reads how many projects, how many cost lines are in the report and how many records they stand for.
select is((select string_agg(concat_ws(' ', x.state, x.who, x.n, 'of', x.records), ', ' order by x.state, x.who) from (
    select l.state, l.who, count(*) as n, (select sum(jsonb_array_length(p.now #> '{money,data}')) from page p where p.state = l.state and p.who = l.who and p.project::text in (select project from lines k where k.state = l.state and k.who = l.who)) as records
      from lines l where l.who in ('a2', 'a4') group by l.state, l.who) x), '1 not priced a2 15 of 22, 1 not priced a4 15 of 22, 2 priced a2 21 of 28, 2 priced a4 30 of 33, 3 counted a2 25 of 29, 3 counted a4 36 of 38, 4 ledger a2 22 of 28, 4 ledger a4 31 of 33', 'FRL-5 the report has fewer lines than the records that they stand for, for Finance and for the masked lines of a Project Manager');
select is((select string_agg(distinct r.who || ' ' || n.reads, ', ' order by r.who || ' ' || n.reads) from report r
            cross join lateral (select case when jsonb_typeof(r.now) = 'string' then r.now #>> '{}' else (select count(*)::text from jsonb_object_keys(r.now -> 'sources')) end as reads) n), 'a1 4, a2 4, a3 4, a4 4, a5 0, a6 0, a8 42501, a9 42501, b1 0, nobody 42501', 'FRL-6 who reads how many projects in the report, and who is refused');
select is((select string_agg(distinct who || ' ' || coalesce(now #>> '{money,error,code}', 'reads'), ', ' order by who || ' ' || coalesce(now #>> '{money,error,code}', 'reads')) from (select who, now from page where project = pg_temp.lid('c1') union all select who, sums from page where project = pg_temp.lid('c1')) x(who, now)),
  'a1 reads, a2 reads, a3 reads, a4 reads, a5 P0002, a6 42501, a8 42501, a9 42501, b1 P0002, nobody 42501', 'FRL-7 the read with sums refuses the same people as the read without');
select is((select string_agg(concat_ws(' ', p.proname, p.prosecdef, p.provolatile, array_to_string(p.proconfig, ',')), '; ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('project_plan_actual_sources', 'project_plan_actual_sources_read', 'management_pack_earned_billed')),
  'management_pack_earned_billed f s search_path=public, pg_temp; project_plan_actual_sources f s search_path=public, pg_temp; project_plan_actual_sources_read f s search_path=public, pg_temp',
  'FRL-8 each of the three runs with the rights of the caller');
select is((select string_agg(concat_ws(' ', r, p.proname), ', ') from pg_proc p cross join unnest(array['anon', 'authenticated']) r where p.pronamespace = 'public'::regnamespace
             and p.proname in ('project_plan_actual_sources', 'project_plan_actual_sources_read', 'management_pack_earned_billed') and has_function_privilege(r, p.oid, 'execute') is distinct from (r = 'authenticated')), null,
  'FRL-9 only signed-in people may call them');
-- The answer is the same with the body of 3308, so only this case shows when a later migration puts that body back.
select is((select p.prosrc ~ '\mproject_plan_actual_sources_read\M' and p.prosrc !~ '\mjsonb_to_recordset\M' from pg_proc p where p.oid = 'public.management_pack_earned_billed()'::regprocedure), true,
  'FRL-10 the report asks for the sums and makes no JSON record of each cost line');
select * from finish();
rollback;
