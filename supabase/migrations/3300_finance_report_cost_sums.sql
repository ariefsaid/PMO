-- 3300_finance_report_cost_sums.sql: the Finance report reads cost sums, not cost rows.
-- project_plan_actual_sources gave one row for each cost record. On a large organisation that is tens of thousands of rows for a
-- report that shows totals for each project, and the connection holds all of them at once. Its one caller is
-- get_projects_plan_actual_sources (2779), and the one caller of that is management_pack_earned_billed (3144).
-- From here the source 'money' gives one row for each group of cost records. The columns and their names stay, so the app reads it with the same parser.
--   a group       the same source, project, work order, discipline, currency, reason, quantity unit, labour class and side of the labour
--                 start date. A record without an amount is never in a group with one that has an amount: such a cost stays unknown.
--   amount        the sum, as text. It is null when the records have no amount.
--   quantity      the sum of the quantities that are known.
--   record_id     the lowest record of the group. The parser refuses a cost row that names no record, unless it is the
--                 masked labour of a Project Manager. That labour has no record here either.
--   occurred_on, reference, person_id   null: a group has none.
-- The rights, the errors of each source and the other five sources do not change. The page of a project reads work_order_cost_amounts itself and keeps its rows.
-- Rollback: supabase/migrations/rollback/3300_finance_report_cost_sums_down.sql
-- Test: supabase/tests/3300_finance_report_cost_sums.test.sql
-- project_plan_actual_sources: last definition 3118.
-- drops: project_plan_actual_sources(uuid[]) | "select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data" | the same line over the groups, with more columns in the order
-- drops: project_plan_actual_sources(uuid[]) | "from public.work_order_cost_amounts(v_id) q;" | the same read, inside the grouping
CREATE OR REPLACE FUNCTION public.project_plan_actual_sources(p_project_ids uuid[])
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
          select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source, q.work_order_id, q.discipline_id, q.reason, q.before_start), '[]'::jsonb) into v_data
          from (select c.source, min(c.record_id::text)::uuid as record_id, c.project_id, c.work_order_id, c.discipline_id,      -- mut:sums_record
                       null::date as occurred_on, null::text as reference, c.currency, sum(c.amount::numeric)::text as amount,
                       c.reason, sum(c.quantity) as quantity, c.quantity_unit, null::uuid as person_id, c.labour_class_id, c.before_start
                  from public.work_order_cost_amounts(v_id) c
                 group by c.source, c.project_id, c.work_order_id, c.discipline_id, c.currency, c.reason, c.quantity_unit, c.labour_class_id, c.before_start,
                          c.amount is null) q;                                                                                  -- mut:sums_unknown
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
