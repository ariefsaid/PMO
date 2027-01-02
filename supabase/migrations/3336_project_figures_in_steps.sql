-- The project figures of the approval routes need less memory on a database connection (#3778).
-- One statement read the positions, the requests, the claims and the recorded spending of both ledger bases. It is now one short step for each of them,
-- and only the reads of the caller's own ledger basis run. Each step is small to prepare, and its plan stays small.
-- project_committed_spend, which the figures read with an accounting system, also prepares only the half of the caller's own ledger basis.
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
-- drops: project_committed_spend(uuid) | "with proj as (" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "select pr.id, pr.currency from public.projects pr where pr.id = p_project_id" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "), flag as (" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "select public.org_reads_erp_ledger() as erp" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "), procs as (" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "from public.procurements p join proj on p.project_id = proj.id" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "where p.status::text = any (public.committed_procurement_statuses())" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "from public.procurement_ledger_held_many((select array_agg(id) from procs where (select erp from flag))) h" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "where not (select erp from flag) and p.origin is distinct from 'erp_link'" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "where not (select erp from flag) and p.origin is distinct from 'erp_link'" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "), positions as (" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "when (select erp from flag) then greatest(0::numeric, coalesce(p.total_value, 0) - coalesce(h.held, 0))" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "group by p.currency" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "select proj.currency, coalesce(pos.amount, 0)::numeric, true" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "from proj left join positions pos on pos.currency = proj.currency" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "from positions pos cross join proj" | the same read, now a step of its own
-- drops: project_committed_spend(uuid) | "where pos.currency is distinct from proj.currency and pos.amount <> 0" | the same rule, now in the step that reads its rows
-- drops: project_committed_spend(uuid) | "order by 3 desc, 1" | the same rule, now in the step that reads its rows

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

create or replace function public.project_committed_spend(p_project_id uuid)
 RETURNS TABLE(currency text, amount numeric, is_project_currency boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
declare
  v_currency text;
  v_sums jsonb;   -- currency -> what the orders still hold; a currency without a known amount holds null
begin
  select pr.currency into v_currency from public.projects pr where pr.id = p_project_id;
  if not found then return; end if;
  -- An organisation has an accounting system or its own documents, so only one of the two reads is prepared.
  if public.org_reads_erp_ledger() then   -- mut:committed_one_half
    v_sums := (
  with procs as materialized (
    select p.id, p.currency, p.status, p.total_value
      from public.procurements p
     where p.project_id = p_project_id and p.status::text = any (public.committed_procurement_statuses())
  ), held as (
    select h.procurement_id, h.held
      from public.procurement_ledger_held_many((select array_agg(id) from procs)) h
  )
    select jsonb_agg(jsonb_build_object('currency', s.currency, 'amount', s.amount)) from (
    select p.currency,
           sum(case
                 when p.status::text in ('Cancelled','Rejected') then 0::numeric
                 else greatest(0::numeric, coalesce(p.total_value, 0) - coalesce(h.held, 0))
               end) as amount
      from procs p
      left join held h on h.procurement_id = p.id
     group by p.currency) s);
  else
    v_sums := (
  with procs as materialized (
    select p.id, p.org_id, p.currency, p.status, p.origin, p.total_value
      from public.procurements p
     where p.project_id = p_project_id and p.status::text = any (public.committed_procurement_statuses())
  ), paid as (
    select pay.procurement_id,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from p.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from procs p join public.payments pay on pay.procurement_id = p.id and pay.org_id = p.org_id
     where p.origin is distinct from 'erp_link'
       and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), invoiced as (
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from p.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from procs p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p.org_id
     where p.origin is distinct from 'erp_link'
       and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  )
    select jsonb_agg(jsonb_build_object('currency', s.currency, 'amount', s.amount)) from (
    select p.currency,
           sum(case
                 when p.status::text in ('Cancelled','Rejected') then 0::numeric
                 when p.origin = 'erp_link' then coalesce(p.total_value, 0)::numeric
                 else (select case when x.paid is null then coalesce(p.total_value, 0)::numeric
                                   else greatest(0::numeric, coalesce(p.total_value, 0) - x.paid) end
                         from (select case when pa.bad > 0 then null::numeric
                                           when coalesce(pa.amount, 0) = 0 then 0::numeric
                                           when iv.bad > 0 then null::numeric
                                           when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)
                                           else pa.amount end as paid) x)
               end) as amount
      from procs p
      left join paid pa on pa.procurement_id = p.id
      left join invoiced iv on iv.procurement_id = p.id
     group by p.currency) s);
  end if;
  return query
  with positions as (
    select s.currency, s.amount from jsonb_to_recordset(v_sums) s(currency text, amount numeric)
  )
  select v_currency, coalesce((select pos.amount from positions pos where pos.currency = v_currency), 0)::numeric, true
  union all
  select pos.currency, pos.amount, false
    from positions pos
   where pos.currency is distinct from v_currency and pos.amount <> 0
  order by 3 desc, 1;
end $function$;
