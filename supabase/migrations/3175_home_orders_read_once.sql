-- 3175_home_orders_read_once.sql: the figures of a budget line read the open amount of all its orders at once (#3239).
-- The function asked procurement_open_commitment for one order at a time, about 8 ms each. A project with 226 orders took 1.8 s, and the
-- home asks twice (waiting purchases and waiting expense claims). procurement_open_commitments answers for a list with the same rules
-- (0651_committed_spend_equivalence.test.sql), so every figure stays the same.
-- No change to permissions, row rules, volatility or the result (3175_home_orders_read_once.test.sql).
-- drops: spend_approval_line_figures(uuid[]) | "sum(greatest(0, public.procurement_open_commitment(pr))) as amount," | the same amount comes from the list function, joined by order
-- drops: spend_approval_line_figures(uuid[]) | "select pr.project_id, pr.budget_category as category," | the orders are read first in "ord", with the same row conditions
-- drops: spend_approval_line_figures(uuid[]) | "bool_or(pr.currency is distinct from v.currency) as foreign_amount" | worked out for each order in "ord", then joined with bool_or
-- drops: spend_approval_line_figures(uuid[]) | "group by pr.project_id, pr.budget_category" | the same grouping, on the columns of "ord"
-- Source: the head definition (3112). Rollback: rollback/3175_home_orders_read_once_down.sql.

CREATE OR REPLACE FUNCTION public.spend_approval_line_figures(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, category budget_category, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  if p_project_ids = '{}' then return; end if;   -- mut:no_projects_no_work
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok,
           public.auth_org_id() as org_id,
           public.org_reads_erp_ledger() as erp
  ), v as materialized (
    select bv.project_id, bv.currency from public.budget_versions bv, g
     where g.ok and bv.org_id = g.org_id and bv.project_id = any (p_project_ids) and bv.status = 'Active'
  ), reserved as (
    -- Reserved (ADR-0034). The request being decided is 'Requested', so it is never in its own sum. DD-APR-5: each
    -- request counts at least zero, so a negative row that predates the CHECKs cannot make room on the line.
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, pr.total_value,
             coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Approved','Vendor Quoted','Quote Selected')
     group by pr.project_id, pr.budget_category
  ), ord as materialized (
    select pr.id, pr.project_id, pr.budget_category as category, pr.currency is distinct from v.currency as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Ordered','Received','Vendor Invoiced','Paid')
  ), open_orders as (
    -- Open orders: what the order total holds beyond recorded spending (0560, 0858).
    select ord.project_id, ord.category, sum(greatest(0, oc.amount)) as amount, bool_or(ord.foreign_amount) as foreign_amount
      from ord left join public.procurement_open_commitments((select array_agg(x.id) from ord x)) oc on oc.procurement_id = ord.id   -- mut:orders_read_once
     group by ord.project_id, ord.category
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(greatest(0, c.amount)) filter (where g.erp or c.status = 'Approved'), 0) as amount,   -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join v on v.project_id = c.project_id, g
     where c.org_id = g.org_id and c.budget_category is not null
       and c.kind = 'claim' and c.status in ('Approved','Paid')
       and not (g.erp and exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
                and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))
     group by c.project_id, c.budget_category
  ), keys as (
    select k.project_id, k.category from reserved k
    union select k.project_id, k.category from open_orders k
    union select k.project_id, k.category from claims k
  )
  select k.project_id, k.category,
         jsonb_build_object('other_used', coalesce(r.amount, 0) + coalesce(o.amount, 0) + coalesce(c.amount, 0),
                            'foreign', coalesce(r.foreign_amount, false) or coalesce(o.foreign_amount, false)
                                       or coalesce(c.foreign_amount, false))
    from keys k
    left join reserved r on r.project_id = k.project_id and r.category = k.category
    left join open_orders o on o.project_id = k.project_id and o.category = k.category
    left join claims c on c.project_id = k.project_id and c.category = k.category
  ;
end $function$;
