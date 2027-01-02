-- Rollback of 3306: puts back the definitions before it. Run the rollback of 3309 first. No row changed.
begin;
-- project_paid_claims_core of 3112
create or replace function public.project_paid_claims_core(p_projects uuid[], p_from date, p_to date)
  returns table(project_id uuid, category public.budget_category, amount numeric, as_of timestamptz)
  language sql stable set search_path = public, pg_temp as $$
  select c.project_id, c.budget_category,
         case when bool_or(c.currency is distinct from p.currency) then null::numeric else sum(c.amount) end,
         max(coalesce(c.paid_on::timestamp at time zone 'UTC', c.paid_at))
    from public.expense_claims c
    join public.projects p on p.id = c.project_id and p.org_id = c.org_id
    join public.organizations o on o.id = c.org_id
    -- a claim paid before 0423 may hold only the time of payment; with neither, it counts in every window, as a payment does
    cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
   where c.org_id = (select public.auth_org_id()) and c.project_id = any (p_projects)
     and c.kind = 'claim' and c.status = 'Paid'
     and (d.on_day is null or ((p_from is null or d.on_day >= p_from) and (p_to is null or d.on_day <= p_to)))
   group by c.project_id, c.budget_category
$$;

-- spend_route_project_figures_core of 3161
create or replace function public.spend_route_project_figures_core(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok
  ), pos as materialized (
    select pp.* from public.project_budget_positions_with_actuals(p_project_ids, true) pp where (select ok from g)
  )
  select pp.project_id,
         jsonb_build_object(
           'basis', pp.ledger_basis,
           'ledger_currency', pp.currency,
           'budget_currency', pp.budget_currency,
           'proj_budget', pp.active_budget_amount::numeric,
           'proj_spent', pp.spent::numeric + cl.amount,
           'proj_open', case when pp.ledger_basis = 'erp' then cs.open else pp.open_commitment::numeric end,
           'proj_reserved', rs.reserved,
           'proj_foreign', coalesce(cs.foreign_amount, false) or rs.foreign_amount or cl.foreign_amount,
           'recorded', coalesce(pp.actuals_by_category, rec.by_category, '{}'::jsonb))
    from pos pp
    left join lateral (
      select coalesce(sum(c.amount) filter (where c.currency = pp.budget_currency), 0) as open,
             coalesce(bool_or(c.currency is distinct from pp.budget_currency and c.amount <> 0), false) as foreign_amount
        from public.project_committed_spend(pp.project_id) c
       where pp.ledger_basis = 'erp') cs on true
    cross join lateral (
      select coalesce(sum(greatest(0, pr.total_value,
                    coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0)))
                    filter (where pr.currency = pp.budget_currency), 0) as reserved,
             coalesce(bool_or(pr.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.procurements pr
       where pr.org_id = (select public.auth_org_id()) and pr.project_id = pp.project_id
         and pr.status in ('Approved','Vendor Quoted','Quote Selected')) rs
    cross join lateral (
      select coalesce(sum(greatest(0, c.amount)) filter (where c.currency = pp.budget_currency
                       and (pp.ledger_basis = 'erp' or c.status = 'Approved')), 0) as amount,   -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
             coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.expense_claims c
       where c.org_id = (select public.auth_org_id()) and c.project_id = pp.project_id
         and c.kind = 'claim' and c.status in ('Approved','Paid')
         and not (pp.ledger_basis = 'erp' and exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
              and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))) cl
    left join lateral (
      select jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
        from public.project_finance_actuals(pp.project_id) a
       where pp.ledger_basis = 'pmo' and a.category is not null) rec on true
  ;
end $function$;

-- spend_approval_line_figures of 3175
create or replace function public.spend_approval_line_figures(p_project_ids uuid[])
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

-- labour_count_double_check of 3225
create or replace function public.labour_count_double_check(p_from date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate();
begin
  perform public.assert_not_light();
  if p_from is null then raise exception 'a start date is required' using errcode = '22023'; end if;
  return (
    with found as materialized (
      select 'purchase'::text as kind, pr.id, pr.project_id, p.name as project_name, pr.title, v.name as party, paid.on_day as paid_on,
             case when paid.undated then public.procurement_paid_pre_tax(pr) else public.procurement_paid_pre_tax_between(pr, p_from, null) end as amount
        from public.procurements pr
        join public.projects p on p.id = pr.project_id and p.org_id = v_org and p.currency = pr.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
        left join public.companies v on v.id = pr.vendor_id and v.org_id = v_org
       cross join lateral (select count(*) as n, bool_or(y.date is null) as undated, max(y.date) as on_day
                             from public.payments y
                            where y.procurement_id = pr.id and y.org_id = v_org and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2
                              and y.erp_cancelled_at is null and (y.date is null or y.date >= p_from)) paid                 -- mut:double_window
       where pr.org_id = v_org and pr.budget_category = 'Labor' and pr.origin is distinct from 'erp_link' and paid.n > 0
         and not public.purchase_costs_as_stock(pr.id)
      union all
      select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount
        from public.expense_claims c
        join public.projects p on p.id = c.project_id and p.org_id = v_org and p.currency = c.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
       cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
       where c.org_id = v_org and c.kind = 'claim' and c.status = 'Paid' and c.budget_category = 'Labor' and (d.on_day is null or d.on_day >= p_from)
    ), known as (select * from found where amount <> 0)
    select jsonb_build_object('count', (select count(*) from known), 'total', (select round(coalesce(sum(amount), 0), 2)::text from known),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.id, 'project_id', r.project_id, 'project_name', r.project_name, 'title', r.title,
                                                            'party', r.party, 'paid_on', r.paid_on, 'amount', round(r.amount, 2)::text) order by r.paid_on desc nulls last, r.id)
                          from (select * from known order by paid_on desc nulls last, id limit 200) r), '[]')));
end $$;

drop function if exists public.claim_lines_in_spend_approval(uuid[]);
drop index if exists public.expense_claim_lines_link_idx;
drop function if exists public.claim_lines_in_project_cost(uuid[],text[]);
drop function if exists public.claim_line_purchases(uuid, uuid[]);
commit;
