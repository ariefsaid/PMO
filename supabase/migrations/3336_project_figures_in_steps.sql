-- The project figures of the approval routes need less memory on a database connection (#3778).
-- One statement read the positions, the requests, the claims and the recorded spending of both ledger bases. It is now one short step for each of them,
-- and only the reads of the caller's own ledger basis run. Each step is small to prepare, and its plan stays small.
-- Same rows, amounts, refusals and access as before.
-- Proof: supabase/tests/3335_approval_routes_memory.test.sql. Rollback: rollback/3336_project_figures_in_steps_down.sql.
-- drops: spend_route_project_figures_core(uuid[]) | "with g as materialized (" | the same check runs once, before the first read
-- drops: spend_route_project_figures_core(uuid[]) | "select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok" | the same check runs once, before the first read
-- drops: spend_route_project_figures_core(uuid[]) | "), pos as materialized (" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "select pp.* from public.project_budget_positions_with_actuals(p_project_ids, true) pp where (select ok from g)" | the same check runs once, before the first read
-- drops: spend_route_project_figures_core(uuid[]) | ")," | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "carried as materialized (" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "'proj_spent', pp.spent::numeric + cl.amount," | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "'proj_open', case when pp.ledger_basis = 'erp' then cs.open else pp.open_commitment::numeric end," | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_route_project_figures_core(uuid[]) | "'proj_reserved', rs.reserved," | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "'proj_foreign', coalesce(cs.foreign_amount, false) or rs.foreign_amount or cl.foreign_amount," | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "'recorded', coalesce(pp.actuals_by_category, rec.by_category, '{}'::jsonb))" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "from pos pp" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "left join lateral (" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "from public.project_committed_spend(pp.project_id) c" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "where pp.ledger_basis = 'erp') cs on true" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_route_project_figures_core(uuid[]) | "select coalesce(sum(greatest(0, pr.total_value," | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "from public.procurements pr" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "where pr.org_id = (select public.auth_org_id()) and pr.project_id = pp.project_id" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "and pr.status in ('Approved','Vendor Quoted','Quote Selected')) rs" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "select coalesce(sum(case when pp.ledger_basis = 'erp' or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_route_project_figures_core(uuid[]) | "from public.expense_claims c left join carried k on k.claim_id = c.id" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "where c.org_id = (select public.auth_org_id()) and c.project_id = pp.project_id" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "and not (pp.ledger_basis = 'erp' and exists (" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_route_project_figures_core(uuid[]) | "and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))) cl" | the same rule, now in the step that reads its rows
-- drops: spend_route_project_figures_core(uuid[]) | "left join lateral (" | the same read, now a step of its own
-- drops: spend_route_project_figures_core(uuid[]) | "where pp.ledger_basis = 'pmo' and a.category is not null) rec on true" | the caller has one ledger basis, so the function branches once and prepares only that half
-- drops: spend_route_project_figures_core(uuid[]) | ";" | the same read, now a step of its own

create or replace function public.spend_route_project_figures_core(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_org uuid;
  v_pos jsonb;        -- the budget positions of the projects
  v_ids uuid[];       -- their projects, so that each read finds their records by index. "(select v_ids)" hides its length, so one plan serves every call
  v_erp boolean;      -- an organisation has one ledger basis, so every position has the same one
  v_reserved jsonb;   -- project -> {amount, foreign}
  v_claims jsonb;     -- project -> {amount, foreign}
  v_extra jsonb;      -- project -> with an accounting system {open, foreign}, without it the recorded spending by category
begin
  if (public.is_active_member() and public.holds_spend_approval_authority(public.auth_role())) is not true then return; end if;   -- mut:figures_authority
  v_pos := (select jsonb_agg(to_jsonb(pp)) from public.project_budget_positions_with_actuals(p_project_ids, true) pp);
  if v_pos is null then return; end if;
  v_ids := array(select pp.project_id from jsonb_to_recordset(v_pos) pp(project_id uuid));
  v_org := public.auth_org_id();
  v_erp := v_pos->0->>'ledger_basis' = 'erp';

  -- Reserved: the approved requests that are not an order yet.
  v_reserved := (
  select jsonb_object_agg(r.project_id, jsonb_build_object('amount', r.reserved, 'foreign', r.foreign_amount))
    from (select pr.project_id,
                 coalesce(sum(greatest(0, pr.total_value,
                    coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0)))
                    filter (where pr.currency = pp.budget_currency), 0) as reserved,
                 coalesce(bool_or(pr.currency is distinct from pp.budget_currency), false) as foreign_amount
            from jsonb_to_recordset(v_pos) pp(project_id uuid, budget_currency text)
            join public.procurements pr on pr.project_id = pp.project_id
           where pr.org_id = v_org and pr.project_id = any ((select v_ids)::uuid[])
             and pr.status in ('Approved','Vendor Quoted','Quote Selected')
           group by pr.project_id) r);

  -- The claims that are not in the recorded spending.
  v_claims := (
  with carried as materialized (                   -- 3306: per claim, what its purchases carry here, and the part of it that project cost still holds
    select l.claim_id, sum(l.amount) as amount, coalesce(sum(l.amount) filter (where not k.in_project_cost), 0) as in_cost
      from public.claim_lines_in_spend_approval(p_project_ids) k join public.expense_claim_lines l on l.id = k.line_id group by l.claim_id
  )
  select jsonb_object_agg(r.project_id, jsonb_build_object('amount', r.amount, 'foreign', r.foreign_amount))
    from (select c.project_id,
                 coalesce(sum(case when v_erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                                else -coalesce(k.in_cost, 0) end) filter (where c.currency = pp.budget_currency), 0) as amount,   -- mut:link_approval_paid
                   -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
                 coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
            from jsonb_to_recordset(v_pos) pp(project_id uuid, budget_currency text)
            join public.expense_claims c on c.project_id = pp.project_id
            left join carried k on k.claim_id = c.id
           where c.org_id = v_org and c.project_id = any ((select v_ids)::uuid[])
             and c.kind = 'claim' and c.status in ('Approved','Paid')
             and not (v_erp and exists (
               select 1 from public.expense_posting_erp_mirror m
                where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
                  and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))
           group by c.project_id) r);

  -- Only the half of the caller's own ledger basis is prepared.
  if v_erp then   -- mut:figures_one_half
    v_extra := (select jsonb_object_agg(pp.project_id, jsonb_build_object('open', cs.open, 'foreign', cs.foreign_amount))
                  from jsonb_to_recordset(v_pos) pp(project_id uuid, budget_currency text)
                 cross join lateral (
                   select coalesce(sum(c.amount) filter (where c.currency = pp.budget_currency), 0) as open,
                          coalesce(bool_or(c.currency is distinct from pp.budget_currency and c.amount <> 0), false) as foreign_amount
                     from public.project_committed_spend(pp.project_id) c) cs);
  else
    v_extra := (select jsonb_object_agg(pp.project_id, rec.by_category)
                  from jsonb_to_recordset(v_pos) pp(project_id uuid)
                 cross join lateral (
                   select jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
                     from public.project_finance_actuals(pp.project_id) a
                    where a.category is not null) rec);
  end if;

  return query
  select pp.project_id,
         jsonb_build_object(
           'basis', pp.ledger_basis,
           'ledger_currency', pp.currency,
           'budget_currency', pp.budget_currency,
           'proj_budget', pp.active_budget_amount::numeric,
           'proj_spent', pp.spent::numeric + coalesce((v_claims->k.id->>'amount')::numeric, 0),
           'proj_open', case when v_erp then (v_extra->k.id->>'open')::numeric else pp.open_commitment::numeric end,
           'proj_reserved', coalesce((v_reserved->k.id->>'amount')::numeric, 0),
           'proj_foreign', (v_erp and (v_extra->k.id->>'foreign')::boolean) or coalesce((v_reserved->k.id->>'foreign')::boolean, false)
                           or coalesce((v_claims->k.id->>'foreign')::boolean, false),
           'recorded', coalesce(pp.actuals_by_category, case when not v_erp then nullif(v_extra->k.id, 'null') end, '{}'::jsonb))
    from jsonb_to_recordset(v_pos) pp(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text,
           open_commitment text, actuals_by_category jsonb)
   cross join lateral (select pp.project_id::text as id) k;
end $function$;
