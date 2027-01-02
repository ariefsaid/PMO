-- The Finance report adds up the cost lines before they become JSON.
-- management_pack_earned_billed needs cost sums. It asked project_plan_actual_sources for each cost row as JSON, then turned that JSON into rows again to
-- add them up. 52,311 cost rows of 30 projects went through JSON twice, which took about 1 s of 2.2 s.
-- The read of the sources has one body, project_plan_actual_sources_read. It gives the cost rows, or their sums when the caller asks for sums. The sums have
-- the same groups, figures and order as 3308. project_plan_actual_sources gives the rows, as before.
-- One thing is now fixed that was open: a Project Manager reads labour lines without a record, and 3308 gave those in the order of a hash table. They follow
-- their work order, discipline and reason now. Lines with a record keep their order.
-- Same answers, same rights: all three run with the rights of the caller, and work_order_cost_amounts still decides who may read cost.
-- Proof: supabase/tests/3387_finance_report_sums_before_json.test.sql and 3308. Rollback: rollback/3387_finance_report_sums_before_json_down.sql.
-- drops: management_pack_earned_billed() | "select coalesce(jsonb_object_agg(s.project_id::text, case when jsonb_typeof(s.sources #> '{money,data}') = 'array' then jsonb_set(s.sources, '{money,data}', (" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id collate \"C\", q.source), '[]'::jsonb) from (" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "select m.source, min(m.record_id) as record_id, m.project_id, m.work_order_id, m.discipline_id," | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference," | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason," | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id) end as person_id, m.labour_class_id, m.before_start" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "from jsonb_to_recordset(s.sources #> '{money,data}') as m(source text, record_id text, project_id text, work_order_id text, discipline_id text, occurred_on text," | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id text, labour_class_id text, before_start boolean)" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | ") q)) else s.sources end), '{}'::jsonb)" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: management_pack_earned_billed() | "from public.project_plan_actual_sources(v_ids) s));" | the same sums, now in project_plan_actual_sources_read, before the JSON
-- drops: project_plan_actual_sources(uuid[]) | "declare" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_id uuid;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_ids uuid[];" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_missing boolean;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_source text;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_data jsonb;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources jsonb;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted boolean;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "if cardinality(p_project_ids) > 10000 then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "raise exception 'project selection exceeds 10000 entries' using errcode = '22023';" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_ids" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from unnest(coalesce(p_project_ids, '{}'::uuid[])) x where x is not null;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "if cardinality(v_ids) > 2048 then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "raise exception 'project selection exceeds 2048 projects' using errcode = '22023';" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "foreach v_id in array v_ids loop" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := '{}'::jsonb;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted := false;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_missing := false;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "foreach v_source in array array['orders','billing','money','finances','plans','split'] loop" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "if v_restricted and v_source in ('plans','split') then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', '[]'::jsonb));" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "continue;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "begin" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "case v_source" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'orders' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from (select id, wo_number, title, status, currency from public.work_orders w where w.project_id = v_id) q;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'billing' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) into v_data" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from (select work_order_id, b.project_id, status, currency, order_net, invoiced, pending, paid," | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "remaining, figures_complete, line_count, unpaid_count" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_billing b where b.project_id = v_id) q;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'money' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_cost_amounts(v_id) q;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'finances' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_data := public.get_project_finances(v_id);" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'plans' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from (select id, work_order_id, section_id, discipline_id, category_id, kind, value::text, note" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_plan_lines p where p.project_id = v_id) q;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "when 'split' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.work_order_id), '[]'::jsonb) into v_data" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "from (select work_order_id, percent from public.project_shared_cost_splits s where s.project_id = v_id) q;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end case;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', v_data));" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "exception when others then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object(v_source," | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "jsonb_build_object('error', jsonb_build_object('code', sqlstate, 'message', sqlerrm)));" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "if v_source = 'money' then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_restricted := true;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_missing := sqlstate = 'P0002';" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end loop;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "if v_missing then" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "v_sources := v_sources || jsonb_build_object('orders', jsonb_build_object('data', '[]'::jsonb)," | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "'billing', jsonb_build_object('data', '[]'::jsonb));" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end if;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "project_id := v_id;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "sources := v_sources;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "return next;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end loop;" | the same line, moved to project_plan_actual_sources_read
-- drops: project_plan_actual_sources(uuid[]) | "end;" | the same line, moved to project_plan_actual_sources_read

CREATE FUNCTION public.project_plan_actual_sources_read(p_project_ids uuid[], p_cost_sums boolean)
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
            select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id collate "C", q.source, q.work_order_id, q.discipline_id, q.reason, q.before_start), '[]'::jsonb) into v_data from (
              select m.source, min(m.record_id::text) as record_id, m.project_id, m.work_order_id, m.discipline_id,
                     case when count(*) = 1 then min(m.occurred_on) end as occurred_on, case when count(*) = 1 then min(m.reference) end as reference,     -- mut:pack_alone
                     m.currency, case when count(m.amount) = count(*) then sum(m.amount::numeric)::text end as amount, m.reason,                         -- mut:pack_unknown
                     sum(m.quantity) as quantity, m.quantity_unit, case when count(*) = 1 then min(m.person_id::text) end as person_id, m.labour_class_id, m.before_start
                from public.work_order_cost_amounts(v_id) m
               group by m.source, m.project_id, m.work_order_id, m.discipline_id, m.currency, m.reason, m.quantity_unit, m.labour_class_id, m.before_start   -- mut:pack_lines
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

CREATE OR REPLACE FUNCTION public.project_plan_actual_sources(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, sources jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return query select s.project_id, s.sources from public.project_plan_actual_sources_read(p_project_ids, false) s;
end;
$function$;

CREATE OR REPLACE FUNCTION public.management_pack_earned_billed()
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
      select coalesce(jsonb_object_agg(s.project_id::text, s.sources), '{}'::jsonb)
        from public.project_plan_actual_sources_read(v_ids, true) s));
end $function$;
