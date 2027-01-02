-- The budget line figures of the approval routes need less memory on a database connection (#3778).
-- One statement read the reserved requests, the open orders, the claims and the claim lines that name a purchase. PostgreSQL prepared it with 4 MB at once.
-- It is now one step for each of them, and the claim lines are read only when one names a purchase. Each step is small to prepare.
-- Same rows, amounts, refusals and access as before.
-- Proof: supabase/tests/3335_approval_routes_memory.test.sql. Rollback: rollback/3337_budget_line_figures_in_steps_down.sql.
-- drops: spend_approval_line_figures(uuid[]) | "with g as materialized (" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok," | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "public.auth_org_id() as org_id," | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "public.org_reads_erp_ledger() as erp" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "), v as materialized (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "select bv.project_id, bv.currency from public.budget_versions bv, g" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "where g.ok and bv.org_id = g.org_id and bv.project_id = any (p_project_ids) and bv.status = 'Active'" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "), reserved as (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "from public.procurements pr join v on v.project_id = pr.project_id, g" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "where pr.org_id = g.org_id and pr.budget_category is not null" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "group by pr.project_id, pr.budget_category" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "), ord as materialized (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "from public.procurements pr join v on v.project_id = pr.project_id, g" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "where pr.org_id = g.org_id and pr.budget_category is not null" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "), open_orders as (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "group by ord.project_id, ord.category" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "), linked as materialized (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "from public.claim_lines_in_spend_approval(p_project_ids) k" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "), claims as (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "coalesce(sum(case when g.erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_approval_line_figures(uuid[]) | "from public.expense_claims c join v on v.project_id = c.project_id left join carried k on k.claim_id = c.id, g" | the same check runs once, before the first read
-- drops: spend_approval_line_figures(uuid[]) | "where c.org_id = g.org_id and c.budget_category is not null" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "and not (g.erp and exists (" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_approval_line_figures(uuid[]) | "group by c.project_id, c.budget_category" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "), keys as (" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "select k.project_id, k.category from reserved k" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "union select k.project_id, k.category from open_orders k" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "union select k.project_id, k.category from claims k" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "jsonb_build_object('other_used', coalesce(r.amount, 0) + coalesce(o.amount, 0) + coalesce(c.amount, 0)," | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "'foreign', coalesce(r.foreign_amount, false) or coalesce(o.foreign_amount, false)" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "or coalesce(c.foreign_amount, false))" | the same rule, now in the step that reads its rows
-- drops: spend_approval_line_figures(uuid[]) | "from keys k" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "left join reserved r on r.project_id = k.project_id and r.category = k.category" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "left join open_orders o on o.project_id = k.project_id and o.category = k.category" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | "left join claims c on c.project_id = k.project_id and c.category = k.category" | the same read, now a step of its own
-- drops: spend_approval_line_figures(uuid[]) | ";" | the same read, now a step of its own

create or replace function public.spend_approval_line_figures(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, category budget_category, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_org uuid;
  v_erp boolean;
  v_ver jsonb;       -- the Active budget of each project: {project_id, currency}
  v_ids uuid[];      -- the same projects, so that each read finds their records by index. "(select v_ids)" hides its length, so one plan serves every call
  v_parts jsonb := '[]';   -- one row per project, budget line and source: {project_id, category, amount, foreign_amount}
  v_part jsonb;
  v_linked jsonb;
begin
  if p_project_ids = '{}' then return; end if;   -- mut:no_projects_no_work
  v_org := public.auth_org_id();
  v_erp := public.org_reads_erp_ledger();
  if (public.is_active_member() and public.holds_spend_approval_authority(public.auth_role())) is not true then return; end if;   -- mut:line_authority
  v_ver := (select jsonb_agg(jsonb_build_object('project_id', bv.project_id, 'currency', bv.currency)) from public.budget_versions bv
             where bv.org_id = v_org and bv.project_id = any (p_project_ids) and bv.status = 'Active');
  if v_ver is null then return; end if;
  v_ids := array(select v.project_id from jsonb_to_recordset(v_ver) v(project_id uuid));

  -- Reserved (ADR-0034). The request being decided is 'Requested', so it is never in its own sum. DD-APR-5: each
  -- request counts at least zero, so a negative row that predates the CHECKs cannot make room on the line.
  v_part := (
  select jsonb_agg(to_jsonb(r)) from (
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, pr.total_value,
             coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join jsonb_to_recordset(v_ver) v(project_id uuid, currency text) on v.project_id = pr.project_id
     where pr.org_id = v_org and pr.project_id = any ((select v_ids)::uuid[]) and pr.budget_category is not null
       and pr.status in ('Approved','Vendor Quoted','Quote Selected')
     group by pr.project_id, pr.budget_category) r);
  v_parts := v_parts || coalesce(v_part, '[]');

  -- Open orders: what the order total holds beyond recorded spending (0560, 0858).
  v_part := (
  with ord as materialized (
    select pr.id, pr.project_id, pr.budget_category as category, pr.currency is distinct from v.currency as foreign_amount
      from public.procurements pr join jsonb_to_recordset(v_ver) v(project_id uuid, currency text) on v.project_id = pr.project_id
     where pr.org_id = v_org and pr.project_id = any ((select v_ids)::uuid[]) and pr.budget_category is not null
       and pr.status in ('Ordered','Received','Vendor Invoiced','Paid')
  )
  select jsonb_agg(to_jsonb(r)) from (
    select ord.project_id, ord.category, sum(greatest(0, oc.amount)) as amount, bool_or(ord.foreign_amount) as foreign_amount
      from ord left join public.procurement_open_commitments((select array_agg(x.id) from ord x)) oc on oc.procurement_id = ord.id   -- mut:orders_read_once
     group by ord.project_id, ord.category) r);
  v_parts := v_parts || coalesce(v_part, '[]');

  -- 3306: the claim lines whose purchase is reserved, open or spent in the project. With an accounting system there is none.
  v_linked := (select jsonb_agg(to_jsonb(k)) from public.claim_lines_in_spend_approval(p_project_ids) k);
  if v_linked is not null then
    v_linked := (
    with linked as materialized (
      select l.claim_id, l.amount, l.procurement_id, c.budget_category as category, k.in_project_cost, k.in_open_order
        from jsonb_to_recordset(v_linked) k(line_id uuid, in_project_cost boolean, in_open_order boolean)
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
    )
    select jsonb_agg(to_jsonb(c)) from carried c);
  end if;

  -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
  -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
  -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
  -- ledger actual already.
  v_part := (
  select jsonb_agg(to_jsonb(r)) from (
    select c.project_id, c.budget_category as category,
           coalesce(sum(case when v_erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                             else coalesce(k.in_cost, 0) - coalesce(k.amount, 0) end), 0) as amount,   -- mut:link_approval_line
             -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join jsonb_to_recordset(v_ver) v(project_id uuid, currency text) on v.project_id = c.project_id
      left join jsonb_to_recordset(v_linked) k(claim_id uuid, amount numeric, in_cost numeric) on k.claim_id = c.id
     where c.org_id = v_org and c.project_id = any ((select v_ids)::uuid[]) and c.budget_category is not null
       and c.kind = 'claim' and c.status in ('Approved','Paid')
       and not (v_erp and exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
                and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))
     group by c.project_id, c.budget_category) r);
  v_parts := v_parts || coalesce(v_part, '[]');

  return query
  select k.project_id, k.category,
         jsonb_build_object('other_used', sum(coalesce(k.amount, 0)), 'foreign', bool_or(coalesce(k.foreign_amount, false)))
    from jsonb_to_recordset(v_parts) k(project_id uuid, category public.budget_category, amount numeric, foreign_amount boolean)
   group by k.project_id, k.category;
end $function$;
