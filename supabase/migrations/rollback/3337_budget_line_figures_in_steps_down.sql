-- Rollback of 3337: the definition live before it.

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
  ), linked as materialized (                          -- 3306: the claim lines whose purchase is reserved, open or spent in the project
    select l.claim_id, l.amount, l.procurement_id, c.budget_category as category, k.in_project_cost, k.in_open_order
      from public.claim_lines_in_spend_approval(p_project_ids) k
      join public.expense_claim_lines l on l.id = k.line_id join public.expense_claims c on c.id = l.claim_id
  ), stocked as materialized (
    select s.purchase_id from public.purchases_costed_as_stock(array(select x.procurement_id from linked x)) s
  ), carried as materialized (
    -- Per claim, what the purchases of this budget line carry. A purchase is on the line of its own category; goods in stock are spent on Materials.
    -- The recorded spending left out every line that project cost left out (in_cost), also for a purchase of another budget line.
    select x.claim_id, coalesce(sum(x.amount) filter (where h.on_line), 0) as amount, coalesce(sum(x.amount) filter (where x.in_project_cost), 0) as in_cost
      from linked x left join public.procurements pr on pr.id = x.procurement_id
     cross join lateral (select pr.id in (select s.purchase_id from stocked s) as stock) g
     cross join lateral (select (pr.budget_category = x.category and (x.in_open_order or not x.in_project_cost or not g.stock))   -- mut:link_line_category
                             or (x.category = 'Materials' and x.in_project_cost and g.stock) as on_line) h                        -- mut:link_line_stock
     group by x.claim_id
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(case when g.erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                             else coalesce(k.in_cost, 0) - coalesce(k.amount, 0) end), 0) as amount,   -- mut:link_approval_line
             -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join v on v.project_id = c.project_id left join carried k on k.claim_id = c.id, g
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
