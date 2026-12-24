-- 3070_project_delivery_read_once.sql: the project delivery read and the open commitment read compute each total once for all rows.
-- Both reads got a plan that recomputed a whole total for every project (or purchase) when the list of ids was long.
-- Each total is now computed one time and joined. The rows, the figures, the grants and every rule stay the same.
-- Rollback: rollback/3070_project_delivery_read_once_down.sql.
-- drops: procurement_open_commitments(uuid[]) | "create function public.procurement_open_commitments(p_ids uuid[])" | the totals are computed once for all purchases, not once per purchase
-- drops: procurement_open_commitments(uuid[]) | "), paid as (" | the totals are computed once for all purchases, not once per purchase
-- drops: procurement_open_commitments(uuid[]) | "), invoiced as (" | the totals are computed once for all purchases, not once per purchase
-- drops: get_projects_delivery(uuid[]) | "with eff as (" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "select pr.id, pr.project_id, pr.currency, pr.total_value" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "commitment as (" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "select proj.id as project_id," | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "coalesce(sum(o.amount) filter (where p.currency = proj.currency), 0) as amount," | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "coalesce(bool_and(coalesce(p.currency = proj.currency, false) and p.total_value is not null" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "and p.total_value::text not in ('NaN','Infinity','-Infinity')) filter (where p.id is not null), true) as complete" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "left join cprocs p on p.project_id = proj.id" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "where public.auth_role() in ('Admin','Executive','Project Manager','Finance')" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "group by proj.id" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "coalesce((select sum(li.budgeted_amount)" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "where v.project_id = proj.id and v.status = 'Active'), 0) as budget," | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "case when cm.complete then cm.amount else null end as committed_spend" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "from proj" | the totals are computed once for all projects, not once per project
-- drops: get_projects_delivery(uuid[]) | "left join commitment cm on cm.project_id = proj.id" | the totals are computed once for all projects, not once per project

create or replace function public.procurement_open_commitments(p_ids uuid[])
returns table (procurement_id uuid, amount numeric)
language sql stable security invoker set search_path = public, pg_catalog as $$
  with flag as (
    select public.org_reads_erp_ledger() as erp
  ), procs as (
    select p.id, p.org_id, p.currency, p.status, p.origin, p.total_value
      from public.procurements p where p.id = any (p_ids)
  ), held as (
    select h.procurement_id, h.held
      from public.procurement_ledger_held_many((select array_agg(id) from procs where (select erp from flag))) h
  ), paid as materialized (
    select pay.procurement_id,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from p.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from procs p join public.payments pay on pay.procurement_id = p.id and pay.org_id = p.org_id
     where not (select erp from flag) and p.origin is distinct from 'erp_link'
       and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), invoiced as materialized (
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from p.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from procs p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p.org_id
     where not (select erp from flag) and p.origin is distinct from 'erp_link'
       and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  )
  select p.id,
         case
           when p.status::text in ('Cancelled','Rejected') then 0::numeric
           when (select erp from flag) then greatest(0::numeric, coalesce(p.total_value, 0) - coalesce(h.held, 0))
           when p.origin = 'erp_link' then coalesce(p.total_value, 0)::numeric
           else (select case when x.paid is null then coalesce(p.total_value, 0)::numeric
                             else greatest(0::numeric, coalesce(p.total_value, 0) - x.paid) end
                   from (select case when pa.bad > 0 then null::numeric
                                     when coalesce(pa.amount, 0) = 0 then 0::numeric
                                     when iv.bad > 0 then null::numeric
                                     when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)
                                     else pa.amount end as paid) x)
         end
    from procs p
    left join held h on h.procurement_id = p.id
    left join paid pa on pa.procurement_id = p.id
    left join invoiced iv on iv.procurement_id = p.id
$$;

create or replace function get_projects_delivery(p_ids uuid[])
  returns table (
    project_id    uuid,
    delivery_pct  numeric,
    committed_spend numeric,
    budget        numeric
  )
  language sql stable security invoker set search_path = public as $$
  with eff as materialized (
    select
      m.project_id,
      m.weight,
      coalesce(
        m.input_pct,
        count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
        0
      ) as effective_pct,
      (m.input_pct is not null or count(t.id) > 0) as has_signal
    from project_milestones m
    left join lateral (
      select t.id, t.status from tasks t
       where t.milestone_id = m.id and t.archived_at is null
         and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based
      union
      select t.id, t.status from task_groups g join tasks t on t.task_group_id = g.id   -- #2679: a task in an active group linked to m
       where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
         and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based
    ) t on true
    where m.project_id = any(p_ids)
    group by m.id
  ),
  -- The 0396 body selected the requested projects without an explicit org filter: under the caller's RLS that
  -- is the caller's org, and under service_role it is the requested set (the commitment figure stays NULL there,
  -- exactly as the per-project function returned). Keep that row set: rows are returned for EVERY requested
  -- project; only the commitment figure needs the four money roles, so that gate sits on its own CTE.
  proj as (
    select p.id, p.currency
      from public.projects p
     where p.id = any(p_ids)
  ),
  -- The per-project commitment position is exactly `sum(procurement_open_commitment)` over the project's
  -- committed-status purchases, in the project currency. 0723 already computes that CASE for many purchases
  -- in one set-based call (proved row for row by supabase/tests/0651_committed_spend_equivalence.test.sql),
  -- so the delivery read reuses it instead of calling the position once per project.
  cprocs as (
    select pr.id, pr.project_id, pr.currency, pr.total_value, proj.currency as project_currency
      from public.procurements pr
      join proj on proj.id = pr.project_id
     where pr.org_id = public.auth_org_id()
       and (select public.auth_role()) in ('Admin','Executive','Project Manager','Finance')   -- the commitment figure is for the four money roles only
       and pr.status::text = any (public.committed_procurement_statuses())
  ),
  open_commitment as materialized (
    select o.procurement_id, o.amount
      from public.procurement_open_commitments((select array_agg(id) from cprocs)) o
  ),
  commitment_by_project as materialized (
    select p.project_id,
           -- project_pmo_commitment_position: the project-currency open commitment, ignoring other currencies.
           coalesce(sum(o.amount) filter (where p.currency = p.project_currency), 0) as amount,
           -- ...and complete only while every committed purchase is in the project currency and readable.
           coalesce(bool_and(coalesce(p.currency = p.project_currency, false) and p.total_value is not null
                             and p.total_value::text not in ('NaN','Infinity','-Infinity')), true) as complete
      from cprocs p
      left join open_commitment o on o.procurement_id = p.id
     group by p.project_id
  ),
  budgets as materialized (
    select v.project_id, sum(li.budgeted_amount) as budget
      from budget_versions v join budget_line_items li on li.budget_version_id = v.id
     where v.project_id = any(p_ids) and v.status = 'Active'
     group by v.project_id
  ),
  committed as (
    select
      proj.id as project_id,
      coalesce(bg.budget, 0) as budget,
      -- only the four money roles read the commitment figure
      case when public.auth_role() in ('Admin','Executive','Project Manager','Finance')
                and coalesce(cm.complete, true) then coalesce(cm.amount, 0) else null end as committed_spend
    from proj
    left join budgets bg on bg.project_id = proj.id
    left join commitment_by_project cm on cm.project_id = proj.id
  )
  select
    c.project_id,
    case
      when bool_or(e.has_signal) then sum(e.weight * e.effective_pct) / nullif(sum(e.weight), 0)
      else null
    end as delivery_pct,
    c.committed_spend,
    c.budget
  from committed c
  left join eff e on e.project_id = c.project_id
  group by c.project_id, c.committed_spend, c.budget;
$$;

revoke all     on function get_projects_delivery(uuid[]) from public;
grant  execute on function get_projects_delivery(uuid[]) to   authenticated;
revoke execute on function get_projects_delivery(uuid[]) from anon;
