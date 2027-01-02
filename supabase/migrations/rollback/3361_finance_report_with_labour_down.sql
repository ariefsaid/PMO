-- Rollback of 3361: puts back the definitions before it. No table changed.
begin;
-- project_plan_actual_sources of 3042, with the billing of every work order (3118)
create or replace function public.project_plan_actual_sources(p_project_ids uuid[])
returns table(project_id uuid, sources jsonb)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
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
$$;
-- management_pack_earned_billed of 3308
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
drop function public.get_projects_plan_actual_sources(uuid[], boolean);
commit;
