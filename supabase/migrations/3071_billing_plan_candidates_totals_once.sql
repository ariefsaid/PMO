-- 3071_billing_plan_candidates_totals_once.sql: the organisation-wide billing plan read computes the work order billing totals once.
-- The orders part joined the billing totals view to the project list, and the database repeated the totals for each work order.
-- The totals are now read once into a set and then filtered. The rows, the order, the bound, the role gate and the figures are the same.
-- Rollback: rollback/3071_billing_plan_candidates_totals_once_down.sql.
-- drops: billing_plan_candidates(uuid,uuid) | "from public.work_order_billing b" | the order totals are read from the once-computed set

create or replace function public.billing_plan_candidates(p_project uuid default null, p_work_order uuid default null)
  returns table (
    kind text, project_id uuid, project_name text, currency text, work_order_id uuid, wo_number text,
    boq_item_id uuid, item_code text, description text, unit text, earning_basis text, rate numeric,
    contract_quantity numeric, accepted_quantity numeric, claimed_quantity numeric, unclaimed_quantity numeric,
    value numeric, accepted_on date, today date)
  language sql stable security invoker set search_path = public as $$
  with tz as (
    select coalesce((select o.default_timezone from public.organizations o where o.id = public.auth_org_id()), 'UTC') as name
  ), eligible as materialized (
    -- 2964: only a project with a confirmed acceptance can return a line, so the per-project billing read runs for those alone.
    select pr.id, pr.name, pr.currency from public.projects pr
     where ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or (select public.actor_holds_job_role('lead_engineer')))   -- mut:rr_lead_billing_plan (2904)
       and pr.archived_at is null
       and (p_project is null or pr.id = p_project)
       and exists (select 1 from public.work_order_acceptances ac where ac.project_id = pr.id and ac.status = 'Confirmed')
  ), lines as (
    select 'line'::text as kind, pr.id as project_id, pr.name as project_name, pr.currency::text as currency,
           wo.id as work_order_id, wo.wo_number, b.id as boq_item_id, b.item_code, b.description, b.unit, b.earning_basis::text,
           b.rate::numeric, b.quantity::numeric as contract_quantity,
           (a.x ->> 'accepted_quantity')::numeric as accepted_quantity, (a.x ->> 'claimed_quantity')::numeric as claimed_quantity,
           (a.x ->> 'accepted_quantity')::numeric - (a.x ->> 'claimed_quantity')::numeric as unclaimed_quantity,
           round(((a.x ->> 'accepted_quantity')::numeric - (a.x ->> 'claimed_quantity')::numeric) * b.rate, 2) as value
      from eligible pr
      cross join lateral (select public.get_project_billing(pr.id) as j) g
      cross join lateral jsonb_array_elements(coalesce(g.j -> 'boq', '[]'::jsonb)) l(x)
      cross join lateral jsonb_array_elements(coalesce(l.x -> 'allocations', '[]'::jsonb)) a(x)
      join public.boq_items b on b.id = (a.x ->> 'boq_item_id')::uuid
      join public.work_orders wo on wo.id = (a.x ->> 'work_order_id')::uuid
     where (p_work_order is null or wo.id = p_work_order)
       and (a.x ->> 'accepted_quantity') is not null
       and (a.x ->> 'accepted_quantity')::numeric > (a.x ->> 'claimed_quantity')::numeric
  ), billing as materialized (
    -- 3071: the order billing totals are computed once for all orders. Left to the outer filters the database repeated the whole
    -- totals read for each order (about 3,000 orders by 4,000 invoices in the test size).
    select * from public.work_order_billing
  ), orders as (
    select 'order'::text, pr.id, pr.name, b.currency::text, b.work_order_id, b.wo_number,
           null::uuid, null::text, b.title::text, null::text, null::text, null::numeric,
           null::numeric, null::numeric, null::numeric, null::numeric, b.remaining::numeric
      from billing b
      join public.projects pr on pr.id = b.project_id
     where ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or (select public.actor_holds_job_role('lead_engineer')))   -- mut:rr_lead_billing_plan (2904)
       and pr.archived_at is null
       and (p_project is null or pr.id = p_project)
       and (p_work_order is null or b.work_order_id = p_work_order)
       and b.line_count = 0 and b.figures_complete and b.remaining > 0 and b.status in ('Issued', 'Closed')
       -- An order with contract lines is counted through its lines above, never again as a lump (no double count).
       and not exists (select 1 from public.work_order_lines wl where wl.work_order_id = b.work_order_id)
  ), pool as (
    select * from lines union all select * from orders
  )
  select pool.kind, pool.project_id, pool.project_name, pool.currency, pool.work_order_id, pool.wo_number,
         pool.boq_item_id, pool.item_code, pool.description, pool.unit, pool.earning_basis, pool.rate,
         pool.contract_quantity, pool.accepted_quantity, pool.claimed_quantity, pool.unclaimed_quantity, pool.value,
         (select (max(ac.confirmed_at) at time zone tz.name)::date from public.work_order_acceptances ac
           where ac.work_order_id = pool.work_order_id and ac.status = 'Confirmed') as accepted_on,
         (now() at time zone tz.name)::date as today
    from pool cross join tz
   order by pool.value desc, pool.project_name, pool.work_order_id, pool.item_code nulls last, pool.boq_item_id nulls last
   limit 501
$$;
