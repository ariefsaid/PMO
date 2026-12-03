-- Keep the project Orders table and lazy panels on one shared read; include the rail's clearance switch in shell bootstrap.
-- drops: project_orders_table(uuid,boolean,boolean) | "select w.id, w.wo_number, w.title, w.status, w.project_id, w.end_date, w.created_at" | Retain the old order projection and append the area/group ids needed by the bundled list metadata.
-- drops: project_orders_table(uuid,boolean,boolean) | "'openSteps',coalesce(s.open,0),'late',coalesce(s.late,0)+coalesce(c.late,0)" | Retain both existing row values while appending the open task count to the same read.
-- drops: shell_bootstrap() | "select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews from public.organizations limit 1) o)," | Extend the same shell seed projection with the clearance switch.
-- One set-based read for the project's Orders table. Every relation retains the caller's RLS.
create or replace function public.project_orders_table(
  p_project_id uuid, p_billing boolean default true, p_cost boolean default true
) returns jsonb language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
with rights as materialized (
  select public.is_active_member() and not public.actor_is_light()
    and public.auth_role() in ('Admin','Executive','Finance','Project Manager')
    and public.project_money_in_scope(p_project_id) as money,
    public.org_today(public.auth_org_id()) as today
), orders as materialized (
  select w.id, w.wo_number, w.title, w.status, w.project_id, w.end_date, w.created_at, w.area_id, w.group_id
  from public.work_orders w
  where w.project_id = p_project_id and w.org_id = public.auth_org_id()
), accepted as (
  select a.work_order_id, al.boq_item_id, sum(al.quantity) quantity
  from public.work_order_acceptances a
  join orders w on w.id = a.work_order_id
  join public.work_order_acceptance_lines al on al.acceptance_id = a.id
  where a.status = 'Confirmed'
  group by a.work_order_id, al.boq_item_id
), allocations as materialized (
  select l.id, l.work_order_id, l.quantity, b.id item_id, b.rate, b.discipline_id,
    coalesce(a.quantity, 0) accepted
  from public.work_order_lines l
  join orders w on w.id = l.work_order_id
  left join public.boq_items b on b.id = l.boq_item_id and b.project_id = p_project_id
  left join accepted a on a.work_order_id = l.work_order_id and a.boq_item_id = l.boq_item_id
), progress as (
  select work_order_id,
    case when count(item_id) = count(*) and sum(coalesce(rate,0) * quantity) > 0
      then sum(coalesce(rate,0) * least(accepted,quantity)) / sum(coalesce(rate,0) * quantity) * 100 end pct
  from allocations group by work_order_id
), discipline_rows as (
  select work_order_id, discipline_id, min(id::text) first_line
  from allocations where discipline_id is not null group by work_order_id, discipline_id
), disciplines_by_order as (
  select work_order_id, jsonb_agg(discipline_id order by first_line) ids
  from discipline_rows group by work_order_id
), steps as (
  select s.work_order_id, count(*) open,
    count(*) filter (where s.started_on is not null and s.target_days is not null
      and r.today - s.started_on > s.target_days) late
  from public.work_order_billing_steps s join orders w on w.id = s.work_order_id
  cross join rights r
  where w.status = 'Issued' and s.project_id = p_project_id and s.done_on is null and s.skipped_on is null
  group by s.work_order_id
), closeout as (
  select c.work_order_id, count(*) late
  from public.work_order_closeout_items c join orders w on w.id = c.work_order_id cross join rights r
  where w.status = 'Issued' and c.done_on is null and c.due_on < r.today group by c.work_order_id
), billing as materialized (
  select b.* from public.work_order_billing b cross join rights r
  where b.project_id = p_project_id and p_billing and r.money
), costs as materialized (
  select c.value row from rights r,
    lateral jsonb_array_elements(case when p_cost and r.money
      then public.work_order_dashboard_costs(array[p_project_id]) else '[]'::jsonb end) c
), task_counts as (
  select t.work_order_id, count(*) open_count
  from public.tasks t join orders w on w.id = t.work_order_id
  where t.project_id = p_project_id and t.status <> 'Done' and t.archived_at is null and t.tombstoned_at is null
    and exists (select 1 from public.projects p where p.id = p_project_id)
  group by t.work_order_id
), table_rows as (
  select w.created_at, w.id, coalesce(s.late,0) + coalesce(c.late,0) late,
    jsonb_build_object(
      'id',w.id,'wo_number',w.wo_number,'title',w.title,'status',w.status,
      'project_id',w.project_id,'project_name',null,'end_date',w.end_date,
      'disciplineIds',coalesce(d.ids,'[]'::jsonb),'progress',p.pct,
      'billing',case when b.work_order_id is not null then jsonb_build_object(
        'currency',b.currency,'invoiced',b.invoiced,'orderNet',b.order_net,'complete',b.figures_complete) end,
      'cost',case when f.row is not null then jsonb_build_object(
        'currency',f.row->'currency','direct',f.row->'direct','plan',f.row->'plan') end,
      'openSteps',coalesce(s.open,0),'late',coalesce(s.late,0)+coalesce(c.late,0),
      'openTaskCount',coalesce(tc.open_count,0)
    ) row
  from orders w left join progress p on p.work_order_id=w.id
  left join disciplines_by_order d on d.work_order_id=w.id
  left join steps s on s.work_order_id=w.id left join closeout c on c.work_order_id=w.id
  left join billing b on b.work_order_id=w.id left join costs f on f.row->>'workOrderId'=w.id::text
  left join task_counts tc on tc.work_order_id=w.id
)
select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(row order by late desc,created_at desc,id) from table_rows),'[]'::jsonb),
  'disciplines',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'code',d.code,'name',d.name) order by d.name,d.code)
    from public.cost_disciplines d where d.org_id=public.auth_org_id() and d.archived_at is null),'[]'::jsonb),
  'areas',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'code',a.code,'name',a.name,'description',a.description,'archived_at',a.archived_at) order by a.name,a.code)
    from public.work_order_areas a where a.org_id=public.auth_org_id() and (a.archived_at is null or exists (select 1 from orders w where w.area_id=a.id))),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.code,'name',g.name,'archived_at',g.archived_at) order by g.name,g.code)
    from public.work_order_groups g where g.org_id=public.auth_org_id() and (g.archived_at is null or exists (select 1 from orders w where w.group_id=g.id))),'[]'::jsonb),
  'costError',p_cost and not coalesce((select money from rights),false)
);
$$;
revoke all on function public.project_orders_table(uuid,boolean,boolean) from public,anon;
grant execute on function public.project_orders_table(uuid,boolean,boolean) to authenticated;

-- drops: shell_bootstrap() | "select default_locale, default_number_locale, default_timezone from public.organizations limit 1) o)," | Expanded the same caller-visible organization projection with shell settings.
create or replace function public.shell_bootstrap()
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare
  v_profile jsonb;
  v_out jsonb;
  v_hide boolean;
begin
  select to_jsonb(p) into v_profile from public.profiles p where p.id = auth.uid();
  if v_profile is null then
    return jsonb_build_object('profile', null);
  end if;

  v_hide := public.get_hide_prices_enabled();
  v_out := jsonb_build_object(
    'profile', v_profile,
    'org', (select to_jsonb(o) from (
        select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, clearance_checklist_enabled from public.organizations limit 1) o),
    'terminology', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select term_key, locale, singular, plural from public.org_terminology limit 200) t),
    'role_names', (select coalesce(jsonb_agg(r), '[]'::jsonb) from (
        select role_key, locale, name from public.org_role_names limit 100) r),
    'stage_names', (select coalesce(jsonb_agg(s order by s.status), '[]'::jsonb) from (
        select status, label_en, label_id from public.pipeline_stage_config order by status limit 12) s),
    'is_operator', public.is_operator(),
    'hide_prices_enabled', v_hide
  );
  if v_hide then
    v_out := v_out || jsonb_build_object('may_see_prices', public.get_may_see_prices());
  end if;
  if public.is_active_member() then
    v_out := v_out || jsonb_build_object(
      'safety_records_enabled', public.safety_records_enabled(),
      'may_order_purchases', public.actor_may_order_purchases(),
      'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (
          select id, org_id, external_tier, domain from public.external_domain_ownership) d),
      'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (
          select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at
          from public.external_project_bindings where org_id = (v_profile->>'org_id')::uuid and disconnected_at is null) b),
      'features', (select coalesce(jsonb_agg(f), '[]'::jsonb) from public.resolved_org_features() f),
      'plan', (select to_jsonb(pl) from public.resolved_org_plan() pl limit 1)
    );
  end if;
  return v_out;
end $$;

revoke all on function public.shell_bootstrap() from public, anon;
grant execute on function public.shell_bootstrap() to authenticated, service_role;

comment on function public.shell_bootstrap() is
  'The signed-in shell''s start-up reads in one call. Security invoker: RLS and each called function decide what is returned.';
