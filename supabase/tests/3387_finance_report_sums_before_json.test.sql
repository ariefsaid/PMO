-- 3387: the Finance report adds up the cost lines before they become JSON, and answers the same.
-- 3308 proves the sums. Here the bodies of 3118 and 3308 are kept word for word (_was_3387*), and old = new for every role.
-- MUTATION NOTES: mut:pack_lines, mut:pack_unknown, mut:pack_alone ... 'FRS-001 ...'; give sums to project_plan_actual_sources ... 'FRS-002 ...'
\set pfx 3387
begin;
create extension if not exists pgtap;
select plan(6);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc

create function public._was_3387_sources(p_project_ids uuid[])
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

create function public._was_3387()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
        from public._was_3387_sources(v_ids) s));
end $function$;

grant execute on function public._was_3387(), public._was_3387_sources(uuid[]) to authenticated;
set local session_replication_role = replica;
update organizations set discipline_profit_enabled = true where id in (pg_temp.lid('a'), pg_temp.lid('b'));
update payments set currency = 'USD' where id = pg_temp.lid('76');   -- one amount that cannot be read
set local session_replication_role = origin;
create function pg_temp.both(p_when text) returns table (at text, who text, what text, was text, now text) language sql as $$
  select p_when, u, w.what, (select string_agg(r, E'\n') from pg_temp.as_user(u, w.was) r), (select string_agg(r, E'\n') from pg_temp.as_user(u, w.now) r)
    from unnest(array['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'aa', 'b1']) u,
         (values ('report', 'select public._was_3387()::text', 'select public.management_pack_earned_billed()::text'),
                 ('rows', 'select s::text from public._was_3387_sources(' || pg_temp.all_ids() || ') s', 'select s::text from public.project_plan_actual_sources(' || pg_temp.all_ids() || ') s')) w(what, was, now) $$;
-- The report, with the lines that have a record in their order, and the lines without a record (they had no fixed order before 3387) sorted.
create function pg_temp.norm(p text) returns text language plpgsql as $$
begin
  if p is null or p not like '{%' then return p; end if;
  return (select jsonb_build_object('earned', p::jsonb -> 'earned', 'projects', p::jsonb -> 'projects', 'sources', (
    select jsonb_object_agg(s.key, s.value - 'money' || jsonb_build_object('error', s.value #> '{money,error}',
      'with_record', (select jsonb_agg(l order by n) from jsonb_array_elements(s.value #> '{money,data}') with ordinality x(l, n) where l ->> 'record_id' is not null),
      'without', (select jsonb_agg(l order by l::text) from jsonb_array_elements(s.value #> '{money,data}') l where l ->> 'record_id' is null)))
      from jsonb_each(p::jsonb -> 'sources') s))::text);
end $$;
create temp table seen as select * from pg_temp.both('no labour');
select pg_temp.count_from('2026-10-02');
insert into seen select * from pg_temp.both('labour');
select is((select string_agg(at || ' ' || who, ', ') from seen where what = 'report' and pg_temp.norm(was) is distinct from pg_temp.norm(now)), null, 'FRS-001 every role reads the same report, with and without labour in the cost, or the same refusal');
select is((select string_agg(at || ' ' || who, ', ') from seen where what = 'rows' and was is distinct from now), null, 'FRS-002 project_plan_actual_sources still gives each cost row');
select ok((select bool_and(now like '%"source": "timesheet_entry"%' and now like '%"source": "vendor_bill"%' and now like '%"amount": null%') and count(*) = 3 from seen where what = 'report' and at = 'labour' and who in ('a1', 'a2', 'a3')),
  'FRS-003 the report that is compared has labour, bills and an amount that is not known');
select ok((select bool_and(length(r.now) < length(s.now)) from seen r join seen s using (at, who) where r.what = 'report' and s.what = 'rows' and r.who = 'a1'), 'FRS-003 and the report is shorter than the rows');
select ok((select bool_and(not p.prosecdef and p.provolatile = 's') and count(*) = 3 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('management_pack_earned_billed', 'project_plan_actual_sources', 'project_plan_actual_sources_read')), 'FRS-004 all three run with the rights of the caller');
select is((select string_agg(r || ' ' || f, ', ' order by f collate "C") from unnest(array['anon', 'authenticated']) r, unnest(array['management_pack_earned_billed()', 'project_plan_actual_sources(uuid[])', 'project_plan_actual_sources_read(uuid[], boolean)']) f
    where has_function_privilege(r, 'public.' || f, 'execute')), 'authenticated management_pack_earned_billed(), authenticated project_plan_actual_sources(uuid[]), authenticated project_plan_actual_sources_read(uuid[], boolean)',
  'FRS-004 visitors may not ask');
select * from finish();
rollback;
