-- 3306_claim_link_in_project_cost.sql — project cost and the approval figures count a purchase and the claim line that names it once.
-- Owner, 2 January 2027: "use the same field in both costs". The field is expense_claim_lines.procurement_id (3280). Daily profit has its own rule (3290).
-- The rule: a line that names a purchase adds nothing in a figure where that purchase counts. Until then the line counts. The amount of the purchase
-- decides, also when the claim is higher or lower.
--   claim_line_purchases .......... the link, one read for all the projects. Every figure uses it.
--   claim_lines_in_project_cost ... project cost asks its own purchase rule: paid, or received into stock that costs when it is issued.
--   claim_lines_in_spend_approval . the approval figures ask theirs: project cost, an approved request or an open order.
-- With a connected accounting system that holds the ledger the link removes nothing, because the ledger decides what it holds.
-- Work order cost follows in 3309.
-- Tests: supabase/tests/3306_claim_link_in_costs.test.sql. Rollback: rollback/3306_claim_link_in_project_cost_down.sql.

-- One project reads its few linked lines by claim, instead of every linked line of the organisation.
create index expense_claim_lines_link_idx on public.expense_claim_lines (claim_id) include (org_id, id, procurement_id, amount) where procurement_id is not null;

-- The claim lines of these projects that name a purchase. Advances are never cost, so only claims.
create function public.claim_line_purchases(p_org uuid, p_projects uuid[])
  returns table(line_id uuid, claim_id uuid, procurement_id uuid, amount numeric, status text)
  language sql stable set search_path = public, pg_temp as $$
  select l.id, l.claim_id, l.procurement_id, l.amount, c.status::text
    from public.expense_claim_lines l join public.expense_claims c on c.id = l.claim_id and c.org_id = p_org
   where l.org_id = p_org and l.procurement_id is not null and c.project_id = any (p_projects) and c.kind = 'claim'
$$;
comment on function public.claim_line_purchases(uuid, uuid[]) is 'The claim lines of these projects that name the purchase they paid. Each cost figure asks its own rule whether that purchase counts.';
revoke all on function public.claim_line_purchases(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_line_purchases(uuid, uuid[]) to service_role;

-- The lines that add nothing to project cost. The purchase counts there by the functions of project cost itself: procurement_paid_pre_tax gives 0 while
-- nothing is paid and null for a paid amount that cannot be read, and goods in stock cost when they are issued (purchases_costed_as_stock).
-- Only an approved or paid claim is in a figure. A figure that holds paid claims only asks for those, so that fewer purchases are read.
create function public.claim_lines_in_project_cost(p_projects uuid[], p_statuses text[] default array['Approved', 'Paid']) returns table(line_id uuid, claim_id uuid, amount numeric)
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_buys uuid[];
begin
  if public.org_reads_erp_ledger() then return; end if;
  v_buys := array(select distinct k.procurement_id from public.claim_line_purchases(v_org, p_projects) k where k.status = any (p_statuses));
  if v_buys = '{}' then return; end if;
  return query
  with counted as materialized (
    select pr.id from public.procurements pr
     where pr.org_id = v_org and pr.id = any (v_buys) and pr.origin is distinct from 'erp_link'   -- mut:link_erp_link
       and exists (select 1 from public.payments pay where pay.procurement_id = pr.id and pay.org_id = v_org and pay.status = 'Paid')   -- speed only: without a payment the next line gives 0
       and public.procurement_paid_pre_tax(pr) is distinct from 0                                 -- mut:link_zero
    union
    select s.purchase_id from public.purchases_costed_as_stock(v_buys) s                          -- mut:link_stock
  )
  select k.line_id, k.claim_id, k.amount from public.claim_line_purchases(v_org, p_projects) k
   where k.status = any (p_statuses) and k.procurement_id in (select x.id from counted x);
end $$;
comment on function public.claim_lines_in_project_cost(uuid[], text[]) is 'The claim lines that add nothing to project cost, because the purchase that they name counts there.';
revoke all on function public.claim_lines_in_project_cost(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.claim_lines_in_project_cost(uuid[], text[]) to service_role;

-- project_paid_claims_core: last definition 3112.
-- drops: project_paid_claims_core(uuid[],date,date) | "case when bool_or(c.currency is distinct from p.currency) then null::numeric else sum(c.amount) end," | the same line, without the claim lines that a counted purchase carries.
create or replace function public.project_paid_claims_core(p_projects uuid[], p_from date, p_to date)
  returns table(project_id uuid, category public.budget_category, amount numeric, as_of timestamptz)
  language sql stable set search_path = public, pg_temp as $$
  with carried as materialized (                   -- 3306: the part of a claim that a counted purchase carries, in whatever window that purchase was paid
    select k.claim_id, sum(k.amount) as amount from public.claim_lines_in_project_cost(p_projects, array['Paid']) k group by k.claim_id
  )
  select c.project_id, c.budget_category,
         case when bool_or(c.currency is distinct from p.currency) then null::numeric else sum(c.amount - coalesce(k.amount, 0)) end,   -- mut:link_project_cost
         max(coalesce(c.paid_on::timestamp at time zone 'UTC', c.paid_at))
    from public.expense_claims c
    join public.projects p on p.id = c.project_id and p.org_id = c.org_id
    join public.organizations o on o.id = c.org_id
    left join carried k on k.claim_id = c.id
    -- a claim paid before 0423 may hold only the time of payment; with neither, it counts in every window, as a payment does
    cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
   where c.org_id = (select public.auth_org_id()) and c.project_id = any (p_projects)
     and c.kind = 'claim' and c.status = 'Paid'
     and c.amount is distinct from k.amount        -- a claim that adds nothing makes no category unknown   -- mut:link_whole_claim
     and (d.on_day is null or ((p_from is null or d.on_day >= p_from) and (p_to is null or d.on_day <= p_to)))
   group by c.project_id, c.budget_category
$$;

-- The lines that add nothing to the approval figures. An invoker function calls it, so a signed-in approver holds the right. It gives line ids, never an amount.
create function public.claim_lines_in_spend_approval(p_projects uuid[]) returns table(line_id uuid, in_project_cost boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_buys uuid[];
begin
  perform public.assert_not_light();
  if not public.is_active_member() or not public.holds_spend_approval_authority(public.auth_role()) or public.org_reads_erp_ledger() then return; end if;   -- mut:link_approval_role
  v_buys := array(select distinct k.procurement_id from public.claim_line_purchases(v_org, p_projects) k);
  if v_buys = '{}' then return; end if;
  return query
  with spent as materialized (
    select s.line_id from public.claim_lines_in_project_cost(p_projects) s
  ), buy as materialized (
    select pr.id, pr.status::text as status, pr.total_value from public.procurements pr where pr.org_id = v_org and pr.id = any (v_buys)
  ), asked as (                                    -- an approved request is reserved and an order is open, as the figures of a budget line count them
    select b.id from buy b where b.status in ('Approved', 'Vendor Quoted', 'Quote Selected')
       and greatest(0, b.total_value, coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = b.id), 0)) > 0   -- mut:link_approval_hold
    union all
    select o.procurement_id from public.procurement_open_commitments(array(select b.id from buy b where b.status = any (public.committed_procurement_statuses()))) o where o.amount > 0   -- mut:link_approval_open
  )
  select k.line_id, k.line_id in (select s.line_id from spent s) from public.claim_line_purchases(v_org, p_projects) k
   where k.line_id in (select s.line_id from spent s) or k.procurement_id in (select a.id from asked a);
end $$;
comment on function public.claim_lines_in_spend_approval(uuid[]) is 'The claim lines that add nothing to the approval figures, because the purchase that they name is reserved, open or spent there.';
revoke all on function public.claim_lines_in_spend_approval(uuid[]) from public, anon;
grant execute on function public.claim_lines_in_spend_approval(uuid[]) to authenticated, service_role;

-- spend_route_project_figures_core: last definition 3161.
-- drops: spend_route_project_figures_core(uuid[]) | "select coalesce(sum(greatest(0, c.amount)) filter (where c.currency = pp.budget_currency" | the same line, without the claim lines that a counted purchase carries.
-- drops: spend_route_project_figures_core(uuid[]) | "and (pp.ledger_basis = 'erp' or c.status = 'Approved')), 0) as amount," | the same line, without the claim lines that a counted purchase carries.
-- drops: spend_route_project_figures_core(uuid[]) | "from public.expense_claims c" | the same line, without the claim lines that a counted purchase carries.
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
  ),
  carried as materialized (                         -- 3306: per claim, what its purchases carry here, and the part of it that project cost still holds
    select l.claim_id, sum(l.amount) as amount, coalesce(sum(l.amount) filter (where not k.in_project_cost), 0) as in_cost
      from public.claim_lines_in_spend_approval(p_project_ids) k join public.expense_claim_lines l on l.id = k.line_id group by l.claim_id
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
      select coalesce(sum(case when pp.ledger_basis = 'erp' or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                                else -coalesce(k.in_cost, 0) end) filter (where c.currency = pp.budget_currency), 0) as amount,   -- mut:link_approval_paid
               -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
             coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.expense_claims c left join carried k on k.claim_id = c.id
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

-- spend_approval_line_figures: last definition 3175.
-- drops: spend_approval_line_figures(uuid[]) | "coalesce(sum(greatest(0, c.amount)) filter (where g.erp or c.status = 'Approved'), 0) as amount," | the same line, without the claim lines that a counted purchase carries.
-- drops: spend_approval_line_figures(uuid[]) | "from public.expense_claims c join v on v.project_id = c.project_id, g" | the same line, without the claim lines that a counted purchase carries.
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
  ), carried as materialized (                         -- 3306: per claim, what its purchases carry here, and the part of it that project cost still holds
    select l.claim_id, sum(l.amount) as amount, coalesce(sum(l.amount) filter (where not k.in_project_cost), 0) as in_cost
      from public.claim_lines_in_spend_approval(p_project_ids) k join public.expense_claim_lines l on l.id = k.line_id group by l.claim_id
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(case when g.erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                             else -coalesce(k.in_cost, 0) end), 0) as amount,   -- mut:link_approval_line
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

-- labour_count_double_check: last definition 3225.
-- drops: labour_count_double_check(date) | "with found as materialized (" | the same line, without the claim lines that a counted purchase carries.
-- drops: labour_count_double_check(date) | "select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount" | the same line, without the claim lines that a counted purchase carries.
create or replace function public.labour_count_double_check(p_from date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate();
begin
  perform public.assert_not_light();
  if p_from is null then raise exception 'a start date is required' using errcode = '22023'; end if;
  return (
    with carried as materialized (                 -- 3306: what a counted purchase carries is not in project cost a second time
      select k.claim_id, sum(k.amount) as amount from public.claim_lines_in_project_cost(array(select x.id from public.projects x where x.org_id = v_org), array['Paid']) k group by k.claim_id
    ), found as materialized (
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
      select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount - coalesce(k.amount, 0)   -- mut:link_labour_check
        from public.expense_claims c
        join public.projects p on p.id = c.project_id and p.org_id = v_org and p.currency = c.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
       cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
        left join carried k on k.claim_id = c.id
       where c.org_id = v_org and c.kind = 'claim' and c.status = 'Paid' and c.budget_category = 'Labor' and (d.on_day is null or d.on_day >= p_from)
    ), known as (select * from found where amount <> 0)
    select jsonb_build_object('count', (select count(*) from known), 'total', (select round(coalesce(sum(amount), 0), 2)::text from known),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.id, 'project_id', r.project_id, 'project_name', r.project_name, 'title', r.title,
                                                            'party', r.party, 'paid_on', r.paid_on, 'amount', round(r.amount, 2)::text) order by r.paid_on desc nulls last, r.id)
                          from (select * from known order by paid_on desc nulls last, id limit 200) r), '[]')));
end $$;
