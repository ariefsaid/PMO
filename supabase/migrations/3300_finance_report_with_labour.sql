-- 3300_finance_report_with_labour.sql — the Finance report adds up its cost lines in SQL. No figure, no right and no caller changes.
--   With labour counted one project gives thousands of cost lines. The report made a JSON record of each line, and then read all of them again to add them up (3308).
--   project_plan_actual_sources_read   the body of project_plan_actual_sources (3118) with one choice: the cost lines as they are, or added up. The sum rule is the rule of
--                                      3308: one line for each source, work order, discipline, currency and reason. One unknown amount makes the sum unknown. A line that stands
--                                      alone keeps its date, reference and person. record_id names one of the records.
--   project_plan_actual_sources        asks it for the lines as they are, for the project page.
--   management_pack_earned_billed      asks it for the sums.
--   All three run with the rights of the caller, so work_order_cost_amounts and get_project_finances decide what each person reads, as before.
-- Test: supabase/tests/3300_finance_report_with_labour.test.sql. Rollback: rollback/3300_finance_report_with_labour_down.sql.
--
-- drops: project_plan_actual_sources(uuid[]) | "declare" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_id uuid;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_ids uuid[];" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_missing boolean;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_source text;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_data jsonb;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources jsonb;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted boolean;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "begin" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "if cardinality(p_project_ids) > 10000 then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "raise exception 'project selection exceeds 10000 entries' using errcode = '22023';" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_ids" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from unnest(coalesce(p_project_ids, '{}'::uuid[])) x where x is not null;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "if cardinality(v_ids) > 2048 then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "raise exception 'project selection exceeds 2048 projects' using errcode = '22023';" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "foreach v_id in array v_ids loop" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := '{}'::jsonb;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted := false;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_missing := false;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "foreach v_source in array array['orders','billing','money','finances','plans','split'] loop" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "if v_restricted and v_source in ('plans','split') then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', '[]'::jsonb));" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "continue;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "begin" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "case v_source" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'orders' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from (select id, wo_number, title, status, currency from public.work_orders w where w.project_id = v_id) q;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'billing' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) into v_data" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from (select work_order_id, b.project_id, status, currency, order_net, invoiced, pending, paid," | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "remaining, figures_complete, line_count, unpaid_count" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_billing b where b.project_id = v_id) q;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'money' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_cost_amounts(v_id) q;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'finances' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_data := public.get_project_finances(v_id);" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'plans' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from (select id, work_order_id, section_id, discipline_id, category_id, kind, value::text, note" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_plan_lines p where p.project_id = v_id) q;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "when 'split' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.work_order_id), '[]'::jsonb) into v_data" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "from (select work_order_id, percent from public.project_shared_cost_splits s where s.project_id = v_id) q;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end case;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', v_data));" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "exception when others then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source," | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "jsonb_build_object('error', jsonb_build_object('code', sqlstate, 'message', sqlerrm)));" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "if v_source = 'money' then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted := true;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_missing := sqlstate = 'P0002';" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end loop;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "if v_missing then" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object('orders', jsonb_build_object('data', '[]'::jsonb)," | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "'billing', jsonb_build_object('data', '[]'::jsonb));" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "project_id := v_id;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "sources := v_sources;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "return next;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end loop;" | The same line in project_plan_actual_sources_read.
-- drops: project_plan_actual_sources(uuid[]) | "end;" | The same line in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "'sources', (" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "select coalesce(jsonb_object_agg(s.project_id::text, case when jsonb_typeof(s.sources #> '{money,data}') = 'array' then jsonb_set(s.sources, '{money,data}', (" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id collate \"C\", q.source), '[]'::jsonb) from (" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "select m.source, min(m.record_id) as record_id, m.project_id, m.work_order_id, m.discipline_id," | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference," | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason," | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id) end as person_id, m.labour_class_id, m.before_start" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "from jsonb_to_recordset(s.sources #> '{money,data}') as m(source text, record_id text, project_id text, work_order_id text, discipline_id text, occurred_on text," | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id text, labour_class_id text, before_start boolean)" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | ") q)) else s.sources end), '{}'::jsonb)" | The same sums, made in project_plan_actual_sources_read.
-- drops: management_pack_earned_billed() | "from public.project_plan_actual_sources(v_ids) s));" | The same sums, made in project_plan_actual_sources_read.

create function public.project_plan_actual_sources_read(p_project_ids uuid[], p_cost_sums boolean)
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
          if p_cost_sums then
            select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data from (
              select m.source, min(m.record_id::text collate "C") as record_id, m.project_id, m.work_order_id, m.discipline_id,
                     case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference,     -- mut:sums_alone
                     m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason,                         -- mut:sums_unknown
                     sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id::text) end as person_id, m.labour_class_id, m.before_start
                from public.work_order_cost_amounts(v_id) m
               group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start   -- mut:sums_lines
            ) q;
          else
            select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data
              from public.work_order_cost_amounts(v_id) q;
          end if;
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
revoke all on function public.project_plan_actual_sources_read(uuid[], boolean) from public, anon;
grant execute on function public.project_plan_actual_sources_read(uuid[], boolean) to authenticated, service_role;

create or replace function public.project_plan_actual_sources(p_project_ids uuid[])
 returns table(project_id uuid, sources jsonb)
 language sql stable set search_path to 'public', 'pg_temp' as $$
  select * from public.project_plan_actual_sources_read(p_project_ids, false)
$$;

create or replace function public.management_pack_earned_billed() returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_earned jsonb;
  v_ids uuid[];
  v_sources jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb),
         coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids
    from public.management_pack_earned() e;
  -- a statement of its own: it gives its memory back before the answer is made
  select coalesce(jsonb_object_agg(s.project_id::text, s.sources), '{}'::jsonb) into v_sources from public.project_plan_actual_sources_read(v_ids, true) s;
  return jsonb_build_object(
    'earned', v_earned,
    'projects', (select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb)
                   from public.projects p where p.id = any (v_ids)),
    'sources', v_sources);
end $$;
