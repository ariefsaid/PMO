-- 2930_billing_plan_candidates_work_order.sql — the plan candidates can be read for ONE work order (#3130 review, M1).
-- A work order's "Done, not yet claimed" list read the whole project's candidates, which stop at 501 rows (highest value
-- first), and filtered on the client: on a large project an order whose lines rank past the cap showed a short total or
-- "all claimed". The optional p_work_order narrows both arms (contract lines and money-only orders) BEFORE the cap.
-- Body restated from 2904 (1376 plus the Lead Engineer job role admission) with only the two work-order lines added; same role gate, SECURITY INVOKER, writes nothing.
-- Callers with no argument or p_project only are unchanged (both parameters default to null).
-- Proven by supabase/tests/2930_billing_plan_candidates_work_order.test.sql. REVERSE: rollback/2930_billing_plan_candidates_work_order_down.sql
-- drops: billing_plan_candidates(uuid) | "create function public.billing_plan_candidates(p_project uuid default null)" | re-signatured with the optional work-order filter (#3130)
-- drops: billing_plan_candidates(uuid) | "revoke all on function public.billing_plan_candidates(uuid) from public, anon;" | re-signatured with the optional work-order filter (#3130)
-- drops: billing_plan_candidates(uuid) | "grant execute on function public.billing_plan_candidates(uuid) to authenticated, service_role;" | re-signatured with the optional work-order filter (#3130)
begin;
drop function public.billing_plan_candidates(uuid);
create function public.billing_plan_candidates(p_project uuid default null, p_work_order uuid default null)
  returns table (
    kind text, project_id uuid, project_name text, currency text, work_order_id uuid, wo_number text,
    boq_item_id uuid, item_code text, description text, unit text, earning_basis text, rate numeric,
    contract_quantity numeric, accepted_quantity numeric, claimed_quantity numeric, unclaimed_quantity numeric,
    value numeric, accepted_on date, today date)
  language sql stable security invoker set search_path = public as $$
  with tz as (
    select coalesce((select o.default_timezone from public.organizations o where o.id = public.auth_org_id()), 'UTC') as name
  ), lines as (
    select 'line'::text as kind, pr.id as project_id, pr.name as project_name, pr.currency::text as currency,
           wo.id as work_order_id, wo.wo_number, b.id as boq_item_id, b.item_code, b.description, b.unit, b.earning_basis::text,
           b.rate::numeric, b.quantity::numeric as contract_quantity,
           (a.x ->> 'accepted_quantity')::numeric as accepted_quantity, (a.x ->> 'claimed_quantity')::numeric as claimed_quantity,
           (a.x ->> 'accepted_quantity')::numeric - (a.x ->> 'claimed_quantity')::numeric as unclaimed_quantity,
           round(((a.x ->> 'accepted_quantity')::numeric - (a.x ->> 'claimed_quantity')::numeric) * b.rate, 2) as value
      from public.projects pr
      cross join lateral (select public.get_project_billing(pr.id) as j) g
      cross join lateral jsonb_array_elements(coalesce(g.j -> 'boq', '[]'::jsonb)) l(x)
      cross join lateral jsonb_array_elements(coalesce(l.x -> 'allocations', '[]'::jsonb)) a(x)
      join public.boq_items b on b.id = (a.x ->> 'boq_item_id')::uuid
      join public.work_orders wo on wo.id = (a.x ->> 'work_order_id')::uuid
     where ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or (select public.actor_holds_job_role('lead_engineer')))   -- mut:rr_lead_billing_plan (2904)
       and pr.archived_at is null
       and (p_project is null or pr.id = p_project)
       and (p_work_order is null or wo.id = p_work_order)
       and exists (select 1 from public.work_order_acceptances ac where ac.project_id = pr.id and ac.status = 'Confirmed')
       and (a.x ->> 'accepted_quantity') is not null
       and (a.x ->> 'accepted_quantity')::numeric > (a.x ->> 'claimed_quantity')::numeric
  ), orders as (
    select 'order'::text, pr.id, pr.name, b.currency::text, b.work_order_id, b.wo_number,
           null::uuid, null::text, b.title::text, null::text, null::text, null::numeric,
           null::numeric, null::numeric, null::numeric, null::numeric, b.remaining::numeric
      from public.work_order_billing b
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
revoke all on function public.billing_plan_candidates(uuid, uuid) from public, anon;
grant execute on function public.billing_plan_candidates(uuid, uuid) to authenticated, service_role;
commit;
