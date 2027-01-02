-- 3306_claim_link_in_project_cost.sql — project cost and the approval figures count a purchase and the claim line that names it once.
-- Owner, 2 January 2027: "use the same field in both costs". The field is expense_claim_lines.procurement_id (3280). Daily profit has its own rule (3290).
-- The rule: a line that names a purchase adds nothing in a figure where that purchase counts. Until then the line counts. The amount of the purchase
-- decides, also when the claim is higher or lower.
--   claim_line_purchases .......... the link, one read for all the projects. Every figure uses it.
--   claim_lines_in_project_cost ... project cost asks its own purchase rule: paid, or received into stock that costs when it is issued.
--   claim_lines_in_spend_approval . the approval figures ask theirs: project cost, an approved request or an open order.
--                                   One budget line asks for the purchases of that line only. The salary check asks for the purchases in its own list.
--   claims_on_open_orders ......... spending and open orders together (budget used, budget left, a project at risk): the part of the spending that an open
--                                   order holds already. Spending alone keeps that part until the purchase is paid. get_project_finances sends it
--                                   per budget category, because the browser takes spending and open orders off the budget of a category.
-- With a connected accounting system that holds the ledger the link removes nothing, because the ledger decides what it holds.
-- Work order cost follows in 3309.
-- Tests: supabase/tests/3306_claim_link_in_costs.test.sql. Rollback: rollback/3306_claim_link_in_project_cost_down.sql.

-- One project reads its few linked lines by claim, instead of every linked line of the organisation.
create index expense_claim_lines_link_idx on public.expense_claim_lines (claim_id) include (org_id, id, procurement_id, amount) where procurement_id is not null;

-- The claim lines of these projects that name a purchase. Advances are never cost, so only claims.
-- The purchase has the organisation and the project of the claim now. 3280 refuses a move, and this read asks again: a purchase of another project never removes a cost.
create function public.claim_line_purchases(p_org uuid, p_projects uuid[])
  returns table(line_id uuid, claim_id uuid, procurement_id uuid, amount numeric, status text)
  language sql stable set search_path = public, pg_temp as $$
  select l.id, l.claim_id, l.procurement_id, l.amount, c.status::text
    from public.expense_claim_lines l join public.expense_claims c on c.id = l.claim_id and c.org_id = p_org
    join public.procurements pr on pr.id = l.procurement_id and pr.org_id = p_org and pr.project_id = c.project_id   -- mut:link_same_project mut:link_same_org
   where l.org_id = p_org and l.procurement_id is not null and c.project_id = any (p_projects) and c.kind = 'claim'
$$;
comment on function public.claim_line_purchases(uuid, uuid[]) is 'The claim lines of these projects that name the purchase they paid, while that purchase is on the project of the claim. Each cost figure asks its own rule whether that purchase counts.';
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
create function public.claim_lines_in_spend_approval(p_projects uuid[]) returns table(line_id uuid, in_project_cost boolean, in_open_order boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_buys uuid[];
begin
  if p_projects = '{}' then return; end if;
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
    select b.id, false as is_order from buy b where b.status in ('Approved', 'Vendor Quoted', 'Quote Selected')
       and greatest(0, b.total_value, coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = b.id), 0)) > 0   -- mut:link_approval_hold
    union all
    select o.procurement_id, true from public.procurement_open_commitments(array(select b.id from buy b where b.status = any (public.committed_procurement_statuses()))) o where o.amount > 0   -- mut:link_approval_open
  )
  select k.line_id, k.line_id in (select s.line_id from spent s), k.procurement_id in (select a.id from asked a where a.is_order) from public.claim_line_purchases(v_org, p_projects) k
   where k.line_id in (select s.line_id from spent s) or k.procurement_id in (select a.id from asked a);
end $$;
comment on function public.claim_lines_in_spend_approval(uuid[]) is 'The claim lines that add nothing to the approval figures, because the purchase that they name is reserved, open or spent there.';
revoke all on function public.claim_lines_in_spend_approval(uuid[]) from public, anon;
grant execute on function public.claim_lines_in_spend_approval(uuid[]) to authenticated, service_role;

-- The paid claim lines that project cost still holds while an open order holds the same purchase. A figure of spending plus open orders takes this amount off.
-- The reader sees the claims by their own row access, as in the approval figures. Without a ledger only.
create function public.claims_on_open_orders(p_projects uuid[]) returns table(project_id uuid, category public.budget_category, amount numeric)
  language sql stable set search_path = public, pg_temp as $$
  select c.project_id, c.budget_category, sum(l.amount)
    from public.claim_lines_in_spend_approval(p_projects) k
    join public.expense_claim_lines l on l.id = k.line_id
    join public.expense_claims c on c.id = l.claim_id and c.status = 'Paid'   -- mut:link_used_paid. An approved claim is not in the spending
   where k.in_open_order and not k.in_project_cost                            -- mut:link_used_order
   group by c.project_id, c.budget_category
$$;
comment on function public.claims_on_open_orders(uuid[]) is 'Per project and budget category of the claim, the part of the spending that an open order holds already, because a paid claim line names that order.';
revoke all on function public.claims_on_open_orders(uuid[]) from public, anon;
grant execute on function public.claims_on_open_orders(uuid[]) to authenticated, service_role;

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

-- project_budget_positions_with_actuals: last definition 3161.
-- drops: project_budget_positions_with_actuals(uuid[],boolean) | "then p.spent + p.committed" | the same line, without the claim that an open order carries.
create or replace function public.project_budget_positions_with_actuals(p_project_ids uuid[], p_by_category boolean)
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean, actuals_by_category jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role()::text as role,
           public.is_active_member() as active_member,
           public.org_reads_erp_ledger() as uses_erp
  ), projects as materialized (
    select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency,
           o.default_currency as org_currency,
           case when c.uses_erp then coalesce(
             (select m.attrs->>'currency'
                from public.external_master_records m
               where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'
                 and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'
               order by m.active desc, m.external_id limit 1),
             o.default_currency)
             else p.currency end as currency,
           c.uses_erp
      from public.projects p
      join caller c on c.org_id = p.org_id
      join public.organizations o on o.id = p.org_id
     where c.active_member
       and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])
       and (p_project_ids is null or p.id = any(p_project_ids))
  ), active_versions as (
    select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency
      from public.budget_versions v
      join projects p on p.id = v.project_id and p.org_id = v.org_id
     where v.status = 'Active'
     order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ), active_budgets as (
    select v.project_id,
           v.currency as budget_currency,
           case when count(li.id) filter (
                        where li.id is not null
                          and (li.budgeted_amount is null
                               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))
                      ) > 0 then null::numeric
                else coalesce(sum(li.budgeted_amount) filter (
                               where li.id is not null
                                 and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')
                             ), 0::numeric)
           end as active_budget_amount
      from active_versions v
      left join public.budget_line_items li
        on li.budget_version_id = v.id and li.org_id = v.org_id
     group by v.project_id, v.currency
  ), pmo_positions as materialized (
    select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete
      from public.project_pmo_positions(
        (select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)
      ) pp
     where exists (select 1 from projects p where not p.uses_erp)
  ), on_orders as materialized (                   -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, o.amount
      from public.claims_on_open_orders((select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p where not p.uses_erp)) o
  ), erp_enabled as materialized (
    select true as enabled from projects p where p.uses_erp limit 1
  ), erp_per_project as materialized (
    -- 2789: a short list (a project page, an approval) reads each asked project's actuals; no list or a long one reads
    -- the organisation once. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    -- ponytail: cutoff 10 sits below where one organisation pass beats per-project passes; tune from measurements.
    select coalesce(cardinality(p_project_ids) <= 10, false) as yes
  ), erp_actual_rows as materialized (
    select a.project_id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join lateral public.project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join projects p
      cross join lateral public.project_mapped_actuals(p.id, null) a
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charge_rows as materialized (
    select c.project_id, c.n, c.amount
      from erp_enabled e
      cross join lateral public.equipment_charge_org_actuals(null) c
      join projects p on p.id = c.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, c.n, c.amount
      from erp_enabled e
      cross join projects p
      cross join lateral public.equipment_charge_project_actuals(p.id, null) c
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charges as (
    -- Hire charges are priced in organizations.default_currency; preserve an unknown amount rather than coalescing it.
    select c.project_id,
           sum(c.n)::bigint as charge_count,
           case when count(*) filter (where c.amount is null
                       or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
                else sum(c.amount) end as charge_amount
      from erp_charge_rows c
     group by c.project_id
  ), erp_ledger_readings as materialized (
    -- ERP actual snapshots contain only populated project readings. With no row for the project,
    -- the current model cannot distinguish an authoritative empty ledger from an absent reading;
    -- treat absence as unknown even when an internal charge has an as-of timestamp.
    select distinct s.project_id
      from erp_enabled e
      cross join lateral (
        select latest.snapshot_id
          from public.erp_actuals_snapshot latest
         where latest.org_id = (select org_id from caller)
         order by latest.created_at desc, latest.id desc
         limit 1
      ) generation
      join public.erp_actuals_snapshot s
        on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id
      join projects p on p.id = s.project_id and p.uses_erp
  ), erp_actuals as (
    select a.project_id,
           case when count(*) filter (where a.mapped) = 0
                  or count(*) filter (where a.mapped and (
                       a.actuals_to_date is null
                       or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')
                     )) > 0
                  or bool_or(l.project_id is not null) is not true
                  -- Do not relabel an org-currency hire charge as the ERP/company currency.
                  or (coalesce(max(c.charge_count), 0) > 0
                      and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))
                then null::numeric
                -- project_mapped_actuals_all already includes mapped hire charges. Remove those from its subtotal,
                -- then add all charges once so categories without an ERP account mapping remain in project consumption.
                else sum(a.actuals_to_date) filter (where a.mapped)
                     - coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)
                     + coalesce(max(c.charge_amount), 0::numeric)
           end as actual
      from erp_actual_rows a
      join projects p on p.id = a.project_id and p.uses_erp
      left join erp_ledger_readings l on l.project_id = a.project_id
      left join erp_charges c on c.project_id = a.project_id
     group by a.project_id, p.org_currency, p.currency
  ), erp_by_category as (                          -- 3161: the same rows by category, for the approval routes   -- mut:actuals_by_category
    select a.project_id,
           jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
      from erp_actual_rows a
     where p_by_category
     group by a.project_id
  ), gathered as (                                 -- one row per project from each source, then one total: no list is joined to another
    select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency,
           null::text as budget_currency, null::numeric as active_budget_amount,
           null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete,
           null::numeric as actual, null::jsonb as by_category
      from projects p
    union all
    select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null, null from active_budgets b
    union all
    select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null, null
      from pmo_positions pp
    union all
    select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual, null from erp_actuals ea
    union all
    select ec.project_id, null, null, null, null, null, null, null, null, null, null, null, null, ec.by_category from erp_by_category ec
  ), project_facts as (
    select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status,
           max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency,
           max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed,
           bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual,
           (array_agg(f.by_category) filter (where f.by_category is not null))[1] as by_category
      from gathered f
     group by f.project_id
  ), source_positions as (
    select p.project_id,
           case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           p.budget_currency,
           p.active_budget_amount,
           case when p.uses_erp then p.actual else p.spent end as spent,
           case when p.uses_erp then null::numeric
                when p.committed_complete then p.committed
                else null::numeric end as open_commitment,
           case when p.uses_erp then p.actual
                when p.spent_complete and p.spent is not null
                     and p.committed_complete and p.committed is not null
                  then p.spent + p.committed - coalesce((select sum(o.amount) from on_orders o where o.project_id = p.project_id), 0)
                else null::numeric end as consumption,
           p.status,
           p.archived_at,
           p.project_currency,
           p.by_category,
           (p.currency is not null and p.currency = p.project_currency
             and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match
      from project_facts p
  ), ratios as (
    select s.*,
           s.consumption is not null as complete,
           case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match
                then s.consumption / s.active_budget_amount end as used_ratio,
           (s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible
      from source_positions s
  )
  select r.project_id,
         r.ledger_basis,
         r.currency,
         r.budget_currency,
         r.active_budget_amount::text,
         r.spent::text,
         r.open_commitment::text,
         r.consumption::text,
         r.complete,
         r.used_ratio::text,
         case when r.used_ratio is null then null::text else round(r.used_ratio * 100)::text end as used_percent,
         case when r.used_ratio is null then null::text else (r.consumption - r.active_budget_amount)::text end as consumption_variance,
         r.risk_eligible,
         case when not r.risk_eligible then false
              when r.used_ratio is null then null
              else r.used_ratio >= 0.9 end as at_risk,
         r.by_category
    from ratios r
  ;
end $function$;

-- get_project_finances: last definition 3222.
-- drops: get_project_finances(uuid) | "'equipment_charge_amount',equipment_charge_to_date::text) order by category) from gl where category is not null)" | the same fields, rows and order, and claims_on_orders.
CREATE OR REPLACE FUNCTION public.get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role(); v_org uuid := public.auth_org_id();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = v_org and si.project_id = p_project_id
      and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1) <> 2 and si.erp_cancelled_at is null
      and si.paired_erp_invoice_id is null   -- 0498 (#1602, PD-ECA-11): count the ERP copy once
  ), invoice_gross as (
    select i.*, case
      when i.amount is null or i.amount::text in ('NaN','Infinity','-Infinity') then null
      when i.tax_treatment = 'inclusive' then i.amount
      when i.tax_treatment = 'exclusive' and i.tax_amount is not null
        and i.tax_amount::text not in ('NaN','Infinity','-Infinity') then i.amount + i.tax_amount
      else null end as gross
    from invoice_rows i
  ), inv as (
    select currency,count(*)::int as invoice_count,
      count(*) filter(where gross is null)::int as missing_gross,
      count(*) filter(where amount is null or amount::text in ('NaN','Infinity','-Infinity'))::int as missing_amount,
      count(*) filter(where erp_outstanding_amount is null or erp_outstanding_amount::text in ('NaN','Infinity','-Infinity'))::int as missing_outstanding,
      sum(amount) as invoiced,sum(erp_outstanding_amount) as outstanding,
      sum(gross-erp_outstanding_amount) as settled,
      case when count(distinct tax_treatment) = 1 then min(tax_treatment) else 'mixed' end as tax_basis
    from invoice_gross group by currency
  ), work as (
    select w.currency,
      count(*) filter(where w.net is null or w.net::text in ('NaN','Infinity','-Infinity')
                     or w.recovery is null or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work,
      sum(w.net+w.recovery) as revenue
    from public.sales_invoice_work_billed w join invoice_rows i on i.id = w.id and i.org_id = w.org_id
    where not w.is_down_payment group by w.currency
  ), chosen_budget as (
    select v.* from public.budget_versions v
    where v.org_id = v_org and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), gl as (
    select * from public.project_finance_actuals(p_project_id)
  ), on_orders as materialized (                   -- 3306: per category, the paid claims in the spending whose purchase is an open order
    select o.category, o.amount
      from public.claims_on_open_orders(case when public.holds_spend_approval_authority(v_role) then array[p_project_id] else '{}'::uuid[] end) o
  ), contract_rows as (
    select i.id, i.si_number, i.pmo_number, i.invoice_date,
           case when i.currency <> p.currency or p.tax_treatment not in ('inclusive','exclusive')
                     or i.tax_treatment not in ('inclusive','exclusive') or i.amount is null or i.tax_amount is null
                     or i.amount::text in ('NaN','Infinity','-Infinity') or i.tax_amount::text in ('NaN','Infinity','-Infinity')
                then null
                when i.tax_treatment = p.tax_treatment then i.amount
                when p.tax_treatment = 'inclusive' then i.amount+i.tax_amount
                else i.amount-i.tax_amount end as amount
    from invoice_rows i cross join public.projects p
    -- #1471 FR-006: only Contract billing draws down the contract. `inv`, `work`, settlement, outstanding, cash and
    -- margin inputs keep reading invoice_rows (both kinds), which is what makes FR-007 hold by construction.
    where p.id = p_project_id and i.billing_kind = 'contract'
  ), contract_sum as (
    select case when count(*) filter(where amount is null) > 0 then null
                else coalesce(sum(amount),0) end as amount from contract_rows
  ), target_invoices as (
    select si.*
      from public.sales_invoices si
     where si.org_id = v_org and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as materialized (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = v_org and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = v_org
  ), receipt_allocations as (
    select r.id as receipt_id, r.org_id as receipt_org_id, r.sales_invoice_id as receipt_invoice_id,
           r.currency as receipt_currency, a.ordinality::int as allocation_ordinal,
           ap.invoice_id_text, ap.invoice_number_text, ap.currency_text, ap.allocation_amount,
           coalesce(ap.shape_valid, false) as shape_valid,
           by_id.id as resolved_invoice_id, by_id.project_id as resolved_invoice_project_id,
           by_id.currency as resolved_invoice_currency, by_id.pmo_native as resolved_invoice_native,
           by_id.status as resolved_invoice_status, by_id.erp_docstatus as resolved_invoice_docstatus,
           by_id.erp_cancelled_at as resolved_invoice_cancelled_at,
           by_number.id as number_invoice_id, by_number.project_id as number_invoice_project_id,
           coalesce(by_id.id, by_number.id) as source_invoice_id,
           (by_id.id is not null and by_number.id is not null and by_id.id is distinct from by_number.id) as identity_conflict,
           (by_id.id is not null and
             case when r.pmo_native then
               by_id.pmo_native and by_id.status in ('Unpaid','Paid') and by_id.erp_docstatus is null
                 and by_id.erp_cancelled_at is null and by_id.project_id = p_project_id
             else
               not by_id.pmo_native and by_id.status in ('Submitted','Unpaid','Paid') and by_id.erp_docstatus = 1
                 and by_id.erp_cancelled_at is null
             end) as invoice_lifecycle_valid,
           (ap.currency_text is not null and ap.currency_text ~ '^[A-Z]{3}$'
             and ap.currency_text = r.currency and ap.currency_text = by_id.currency) as currency_valid
      from receipt_scope r
      left join lateral jsonb_array_elements(
        case when not r.pmo_native and jsonb_typeof(r.allocation_details) = 'array'
             then r.allocation_details else '[]'::jsonb end
      ) with ordinality as a(value, ordinality) on true
      cross join lateral (
        select a.value->>'invoice_id' as invoice_id_text,
               a.value->>'invoice_number' as invoice_number_text,
               a.value->>'currency' as currency_text,
               case when length(a.value->>'amount') <= 15
                          and a.value->>'amount' ~ '^[0-9]+[.][0-9]{2}$'
                    then (a.value->>'amount')::numeric end as allocation_amount,
               (jsonb_typeof(a.value) = 'object'
                 and a.value ? 'invoice_id' and jsonb_typeof(a.value->'invoice_id') in ('string','null')
                 and a.value ? 'invoice_number' and jsonb_typeof(a.value->'invoice_number') in ('string','null')
                 and a.value ? 'amount' and jsonb_typeof(a.value->'amount') in ('string','null')
                 and a.value ? 'currency' and jsonb_typeof(a.value->'currency') in ('string','null')) as shape_valid
      ) ap
      left join public.sales_invoices by_id
        on by_id.org_id = r.org_id
       and by_id.id = case when ap.invoice_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then ap.invoice_id_text::uuid end
      left join public.external_refs er
        on er.org_id = r.org_id and er.domain = 'revenue' and er.external_record_id = ap.invoice_number_text
      left join public.sales_invoices by_number
        on by_number.org_id = r.org_id and by_number.id::text = er.pmo_record_id
  ), receipt_allocation_totals as (
    select ra.receipt_id,
           count(ra.allocation_ordinal)::int as allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not ra.shape_valid or ra.allocation_amount is null))::int as invalid_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (ra.resolved_invoice_id is null
               or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id)))::int as unresolved_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not coalesce(ra.currency_valid, false)))::int as currency_mismatch_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
             and not coalesce(ra.invoice_lifecycle_valid, false))::int as invalid_invoice_lifecycle_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id = p_project_id)::int as target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id is distinct from p_project_id)::int as non_target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.identity_conflict)::int as identity_conflict_count,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null), 0::numeric) as allocated_total,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null and ra.resolved_invoice_project_id = p_project_id), 0::numeric) as target_allocated_total,
           coalesce(bool_or(ra.source_invoice_id = ra.receipt_invoice_id) filter (where ra.allocation_ordinal is not null), false) as fk_allocation_matches
      from receipt_allocations ra
     group by ra.receipt_id
  ), native_invoice_allocations as materialized (
    select a.incoming_payment_id, a.cash_amount, a.currency, ni.pmo_native, ni.status,
           ni.erp_docstatus, ni.erp_cancelled_at, ni.currency as invoice_currency
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (a.pmo_native and a.status in ('Unpaid','Paid') and a.erp_docstatus is null
                                       and a.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from a.invoice_currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from native_invoice_allocations a
      join receipt_scope r on r.id = a.incoming_payment_id
     group by a.incoming_payment_id
  ), receipt_facts as (
    select r.*,
           coalesce(at.allocation_count, 0) as allocation_count,
           coalesce(at.invalid_allocation_count, 0) as invalid_allocation_count,
           coalesce(at.unresolved_allocation_count, 0) as unresolved_allocation_count,
           coalesce(at.currency_mismatch_count, 0) as currency_mismatch_count,
           coalesce(at.invalid_invoice_lifecycle_count, 0) as invalid_invoice_lifecycle_count,
           coalesce(at.target_allocation_count, 0) as target_allocation_count,
           coalesce(at.non_target_allocation_count, 0) as non_target_allocation_count,
           coalesce(at.identity_conflict_count, 0) as identity_conflict_count,
           coalesce(at.allocated_total, 0::numeric) as allocated_total,
           coalesce(at.target_allocated_total, 0::numeric) as target_allocated_total,
           coalesce(at.fk_allocation_matches, false) as fk_allocation_matches,
           coalesce(na.native_cash, 0::numeric) as native_cash,
           coalesce(na.native_lifecycle_bad, 0) as native_lifecycle_bad,
           coalesce(na.native_currency_bad, 0) as native_currency_bad,
           coalesce((r.cancelled_at is not null or
             (not r.pmo_native and (r.erp_cancelled_at is not null or r.erp_docstatus = 2
               or r.erp_docstatus = 0 or (r.status = 'Scheduled' and r.erp_docstatus is null)))), false) as is_excluded,
           (r.pmo_native and r.status = 'Paid' and r.erp_docstatus is null and r.erp_cancelled_at is null)
             or (not r.pmo_native and r.status = 'Paid' and r.erp_docstatus = 1
               and r.erp_cancelled_at is null and r.cancelled_at is null) as posting_confirmed,
           (r.amount is not null and r.amount::text ~ '^[0-9]+[.][0-9]{2}$' and r.amount < 1000000000000
             and r.received_amount is not null and r.received_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.received_amount < 1000000000000
             and r.withheld_amount is not null and r.withheld_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.withheld_amount < 1000000000000) as header_money_valid,
           (r.currency is not null and r.currency ~ '^[A-Z]{3}$') as receipt_currency_valid
      from receipt_scope r
      left join receipt_allocation_totals at on at.receipt_id = r.id
      left join native_alloc na on na.receipt_id = r.id
  ), receipt_reason_rows as (
    select rf.id as receipt_id, 'posting-unconfirmed'::text as reason
      from receipt_facts rf where not rf.is_excluded and not coalesce(rf.posting_confirmed, false)
    union all
    select rf.id, 'allocation-unreported'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.allocation_details is null
    union all
    select ra.receipt_id, 'allocation-invalid'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (not ra.shape_valid or ra.allocation_amount is null)
    union all
    select ra.receipt_id, 'allocation-unresolved'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (ra.resolved_invoice_id is null
         or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id))
    union all
    select ra.receipt_id, 'currency-mismatch'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and not coalesce(ra.currency_valid, false)
    union all
    select ra.receipt_id, 'source-inconsistent'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.identity_conflict
    union all
    select ra.receipt_id, 'invoice-lifecycle'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
       and not coalesce(ra.invoice_lifecycle_valid, false)
    union all
    select rf.id, 'invoice-lifecycle'
      from receipt_facts rf where not rf.is_excluded and rf.pmo_native and rf.native_lifecycle_bad > 0
    union all
    select rf.id, 'currency-mismatch'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.receipt_currency_valid, false)
         or (rf.pmo_native and rf.native_currency_bad > 0))
    union all
    select rf.id, 'source-inconsistent'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.header_money_valid, false)
         or rf.amount is distinct from (rf.received_amount + rf.withheld_amount)
         or (not rf.pmo_native and rf.allocation_count > 0 and rf.sales_invoice_id is not null
             and not rf.fk_allocation_matches)
         or (not rf.pmo_native and rf.allocated_total > rf.amount)
         or (not rf.pmo_native and rf.withheld_amount = 0 and rf.allocated_total > rf.received_amount)
         or (not rf.pmo_native and rf.withheld_amount > 0 and rf.allocation_count > 0
             and rf.allocated_total <> rf.amount))
    union all
    select rf.id, 'ambiguous-withholding'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.withheld_amount > 0
       and (rf.allocation_count = 0 or rf.target_allocation_count <> rf.allocation_count
         or rf.allocated_total <> rf.amount or rf.invalid_allocation_count > 0
         or rf.unresolved_allocation_count > 0 or rf.currency_mismatch_count > 0
         or rf.invalid_invoice_lifecycle_count > 0)
  ), receipt_reasons as (
    select rr.receipt_id, array_agg(distinct rr.reason order by rr.reason) as reasons
      from receipt_reason_rows rr group by rr.receipt_id
  ), receipt_classified as (
    select rf.*,
           coalesce(rr.reasons, array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
      left join receipt_reasons rr on rr.receipt_id = rf.id
     where not rf.is_excluded
  ), receipt_cash_buckets as (
    select rc.currency, sum(rc.cash_amount)::text as amount
      from receipt_classified rc
     where cardinality(rc.reasons) = 0
     group by rc.currency
  ), receipt_bucket_json as (
    select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.amount) order by b.currency), '[]'::jsonb) as buckets
      from receipt_cash_buckets b
  ), receipt_cash_payload as (
    select case when count(*) filter (where cardinality(rc.reasons) > 0) > 0 then
      jsonb_build_object('state','incomplete','buckets','[]'::jsonb,'receipt_count',count(*)::int,
        'reasons',coalesce((select jsonb_agg(reason order by reason) from
          (select distinct reason from receipt_reason_rows) distinct_reasons),'[]'::jsonb))
      else jsonb_build_object('state','known','buckets',(select buckets from receipt_bucket_json),'receipt_count',count(*)::int)
      end as payload
      from receipt_classified rc
  )
  select jsonb_build_object(
    'project_id',p.id,
    'contract_invoiced',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                           then null else cs.amount::text end,
    'remaining_to_invoice',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                    or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                               then null else (p.contract_value-cs.amount)::text end,
    -- #1471 FR-009: present only when comparable Contract billing exceeds a known contract value. Built from the same
    -- contract_rows as contract_invoiced, so the list reconciles to contract_billing by construction.
    'contract_excess',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                              or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                              or cs.amount is null or cs.amount <= p.contract_value then null
                      else jsonb_build_object(
                        'amount',(cs.amount-p.contract_value)::text,
                        'contract_billing',cs.amount::text,
                        'contributors',coalesce((select jsonb_agg(jsonb_build_object(
                            'invoice_id',r.id,'invoice_number',coalesce(r.si_number,r.pmo_number),
                            'invoice_date',r.invoice_date,'contribution',r.amount::text)
                          order by r.invoice_date desc nulls last,r.id) from contract_rows r where r.amount <> 0),'[]'::jsonb)) end,
    'cash_received',(select payload from receipt_cash_payload),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'currency',i.currency,'invoice_count',i.invoice_count,'missing_amount',i.missing_amount,
      'missing_outstanding',i.missing_outstanding,'tax_basis',i.tax_basis,
      'invoiced',case when i.missing_amount = 0 then i.invoiced::text end,
      'outstanding',case when i.missing_outstanding = 0 then i.outstanding::text end,
      'settled',case when i.missing_gross = 0 and i.missing_outstanding = 0 then i.settled::text end,
      'work_revenue',case when coalesce(w.missing_work,0) = 0 then coalesce(w.revenue,0)::text end,
      'missing_work',coalesce(w.missing_work,0)
    ) order by i.currency) from inv i left join work w on w.currency = i.currency),'[]'::jsonb),
    'budget',(select jsonb_build_object('id',b.id,'name',b.name,'version',b.version,'status',b.status,
                                      'currency',b.currency,'amount',bs.amount::text)
              from chosen_budget b cross join budget_sum bs),
    'actuals',jsonb_build_object(
      'currency',case when public.org_reads_erp_ledger() then coalesce((select m.attrs->>'currency' from public.external_master_records m where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$' order by m.active desc, m.external_id limit 1), o.default_currency) else p.currency end,'as_of',(select max(actuals_as_of) from gl),
      'excludes_restricted_rows',not coalesce(public.holds_spend_approval_authority(v_role),false),
      'total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and actuals_to_date is null) > 0 then null
                          else sum(actuals_to_date) filter(where mapped) end::text from gl),
      -- 0376 (#1271): the split of `total` into ERP-project-tagged and rule-attributed cost.
      'tagged_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and tagged_to_date is null) > 0 then null
                          else sum(tagged_to_date) filter(where mapped) end::text from gl),
      'attributed_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and attributed_to_date is null) > 0 then null
                          else sum(attributed_to_date) filter(where mapped) end::text from gl),
      -- 0497 (#1519, FR-EQU-051): the hire-rate internal charge, inside `total`, stated on its own.
      'equipment_charge_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and equipment_charge_to_date is null) > 0 then null
                          else sum(equipment_charge_to_date) filter(where mapped) end::text from gl),
      'categories',(select jsonb_agg(jsonb_build_object('category',category,'mapped',mapped,
                                                       'amount',actuals_to_date::text,
                                                       'tagged_amount',tagged_to_date::text,
                                                       'attributed_amount',attributed_to_date::text,
                                                       'equipment_charge_amount',equipment_charge_to_date::text)
                                     -- 3306: what a screen adds back when it takes spending and open orders off the budget of the category. No key without such a claim.
                                     || coalesce((select jsonb_build_object('claims_on_orders', k.amount::text) from on_orders k where k.category = gl.category), '{}'::jsonb)   -- mut:link_used_category
                                     order by category) from gl where category is not null)  -- 0497
    ) || coalesce((select jsonb_build_object('uncategorized', jsonb_build_object('amount', source_sum::text)) from gl where category is null), '{}'::jsonb)
      -- 3222: labour inside `total` and inside the category Labor, stated on its own. No key while labour is not counted.
      || coalesce((select jsonb_build_object('labour', jsonb_build_object('from', k.count_from, 'amount', round(k.amount, 2)::text, 'hours', k.hours::text,
                                                                           'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null))
                     from public.project_labour_cost(array[p.id], null, null) k), '{}'::jsonb)   -- mut:labour_key
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;

-- project_list_health: last definition 2840.
-- drops: project_list_health() | "then (pp.spent + pp.committed) / ab.amount end ratio) r on true" | the same line, without the claim that an open order carries.
create or replace function public.project_list_health()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
           public.is_active_member() active, public.actor_money_scoped() money_scoped,
           public.org_reads_erp_ledger() erp, public.actor_shown_prices() shown, public.actor_is_light() light
  ), money_projects as materialized (
    select public.actor_money_projects() id where (select money_scoped from caller)
  ), visible as materialized (
    select p.id, p.currency
    from public.projects p cross join caller c
    where c.active and p.org_id = c.org_id and p.archived_at is null
      and (p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project')
  ), scoped as materialized (
    select p.* from visible p cross join caller c
    where c.role in ('Admin','Executive','Project Manager','Finance')
      and (not c.money_scoped or p.id in (select id from money_projects))
      and c.light is not true and c.shown
  ), scoped_ids as materialized (
    select coalesce(array_agg(id), '{}'::uuid[]) ids from scoped
  ), pmo_rows as materialized (
    -- Document-basis organisations: the spending positions are read once and feed both the ranking facts and
    -- the availability verdict (a caller whose prices are hidden has an empty scope, so reads none of it).
    select pp.* from caller c cross join lateral public.project_pmo_positions((select ids from scoped_ids)) pp
    where not c.erp
  ), on_orders as materialized (                   -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, o.amount from caller c cross join lateral public.claims_on_open_orders((select ids from scoped_ids)) o
    where not c.erp
  ), availability as materialized (
    -- Accounting-ledger organisations keep the definer availability read; a field account is never sent to it.
    select a.* from caller c cross join lateral public.project_list_money_availability((select ids from scoped_ids)) a
    where c.erp and c.light is not true
    union all
    select s.id, exists (select 1 from public.budget_versions v where v.project_id = s.id and v.status = 'Active'
                           and v.org_id = (select org_id from caller)),
      coalesce(coalesce(pp.spent_complete, true) and pp.spent::text ~ '^-?[0-9]+([.][0-9]{1,2})?$' and s.currency ~ '^[A-Z]{3}$', false),
      false
    from scoped s left join pmo_rows pp on pp.project_id = s.id
    where not (select erp from caller)
  ), milestone_signal as (
    -- A milestone has a delivery signal when it carries an input percentage or any live leaf task belongs to it,
    -- directly or through a live task group. Two existence probes replace the OR join that fanned every
    -- milestone out to all of its tasks.
    select m.id, m.project_id, m.weight,
      (m.input_pct is not null
       or exists (select 1 from public.tasks t where t.milestone_id = m.id and t.archived_at is null
         and not exists (select 1 from public.tasks child where child.parent_task_id = t.id
           and child.archived_at is null and child.tombstoned_at is null))
       or exists (select 1 from public.task_groups g join public.tasks t on t.task_group_id = g.id
         where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
         and not exists (select 1 from public.tasks child where child.parent_task_id = t.id
           and child.archived_at is null and child.tombstoned_at is null))) has_signal
    from public.project_milestones m join visible p on p.id = m.project_id
  ), delivery as (
    select project_id, bool_or(has_signal) and sum(weight) <> 0 has_delivery
    from milestone_signal group by project_id
  ), positions as materialized (
    -- Accounting-ledger organisations keep the full positions engine. Document-basis organisations need five of
    -- its fields: read the same pieces directly (the latest Active budget version and its amount, the document
    -- spending position) and apply the engine's used-ratio and risk rule.
    select x.project_id, x.currency, x.budget_currency, x.at_risk, x.spent, x.active_budget_amount
    from caller c cross join lateral public.project_budget_positions((select ids from scoped_ids)) x
    where c.erp
    union all
    select s.id, s.currency, ab.budget_currency,
      case when not s.eligible then false when r.ratio is null then null else r.ratio >= 0.9 end,
      pp.spent::text, ab.amount::text
    from (select p.id, p.currency, (p.archived_at is null and p.status::text = any(public.active_delivery_project_statuses())) eligible
          from public.projects p join scoped sp on sp.id = p.id where not (select erp from caller)) s
    left join lateral (
      select v.currency budget_currency,
        case when count(li.id) filter (where li.id is not null and (li.budgeted_amount is null
               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))) > 0 then null::numeric
          else coalesce(sum(li.budgeted_amount) filter (where li.id is not null
               and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')), 0::numeric) end amount
      from (select v2.id, v2.currency from public.budget_versions v2
            where v2.project_id = s.id and v2.status = 'Active' and v2.org_id = (select org_id from caller)
            order by v2.version desc, v2.created_at desc, v2.id desc limit 1) v
      left join public.budget_line_items li on li.budget_version_id = v.id and li.org_id = (select org_id from caller)
      group by v.currency) ab on true
    left join pmo_rows pp on pp.project_id = s.id
    left join lateral (select case when pp.spent_complete and pp.spent is not null and pp.committed_complete and pp.committed is not null
        and ab.amount > 0 and s.currency is not null and ab.budget_currency = s.currency
        then (pp.spent + pp.committed - coalesce((select sum(o.amount) from on_orders o where o.project_id = s.id), 0)) / ab.amount end ratio) r on true   -- mut:link_used_list
  ), active_budget as (
    select v.project_id,
           count(li.id) filter (where li.budgeted_amount is null or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) = 0 readable,
           sum(li.budgeted_amount) amount
    from public.budget_versions v
    join scoped p on p.id = v.project_id
    left join public.budget_line_items li on li.budget_version_id = v.id and li.org_id = v.org_id
    where v.status = 'Active'
    group by v.project_id
  ), facts as (
  select p.id, x.currency, x.budget_currency,
         coalesce(x.currency = p.currency and x.budget_currency = p.currency and x.at_risk, false) at_risk,
         coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
             then round(x.spent::numeric / x.active_budget_amount::numeric * 100) > 100
                  and abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
             else false end else false end, false) over_budget
         ,coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
               then abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
               else false end else false end, false) has_budget_used
  from scoped p join positions x on x.project_id = p.id
  left join active_budget b on b.project_id = p.id
  )
  select coalesce(jsonb_object_agg(v.id, jsonb_build_object('currency', f.currency, 'budget_currency', f.budget_currency,
    'at_risk', coalesce(f.at_risk, false), 'over_budget', coalesce(f.over_budget, false),
    'has_budget', coalesce(a.has_budget, false), 'has_budget_used', coalesce(f.has_budget_used, false), 'has_actual', coalesce(a.has_actual, false),
    'restricted', coalesce(a.restricted, false), 'has_delivery', coalesce(d.has_delivery, false))), '{}'::jsonb)
  from visible v left join facts f on f.id = v.id
  left join availability a on a.project_id = v.id left join delivery d on d.project_id = v.id
$$;

-- get_executive_dashboard: last definition 3115.
-- drops: get_executive_dashboard() | "and (case when r.ledger_owned then r.actual else r.actual + r.committed end)" | the same line, without the claim that an open order carries.
-- drops: get_executive_dashboard() | "then (case when p.ledger_owned then p.actual else p.actual + p.committed end) / p.active_budget" | the same line, without the claim that an open order carries.
create or replace function public.get_executive_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  return (
  with flag as materialized (                         -- 0656: the org's ledger basis is read once, not once per project and column
    select public.org_reads_erp_ledger() as erp,
           coalesce(public.holds_spend_approval_authority(public.auth_role()), false) as holds
  ),
  pma as materialized (                               -- 0376: one org-wide actuals read; 0656: only when the ledger is the basis
    select * from public.project_mapped_actuals_all(null) where (select erp from flag)
  ),
  pma_p as (
    select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
      sum(actuals_to_date) as actual_sum,
      (count(*) filter (where mapped and actuals_to_date is not null))::int as cov_count,
      (count(*) filter (where mapped))::int as cov_total
    from pma group by project_id
  ),
  pmo as materialized (                               -- 0770: the PMO spent/committed positions for every project in one pass, not one call per project
    select * from public.project_pmo_positions(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) where not (select erp from flag)
  ),
  on_orders as materialized (                         -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, sum(o.amount) as amount from public.claims_on_open_orders(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) o where not (select erp from flag) group by o.project_id
  ),
  av as (                                             -- latest Active budget version per project (its currency)
    select distinct on (v.project_id) v.project_id, v.currency as budget_currency
    from public.budget_versions v where v.status = 'Active'
    order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ),
  ab as (
    select v.project_id, sum(li.budgeted_amount) as active_budget
    from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
    where v.status = 'Active' group by v.project_id
  ),
  cat_cov as (                                        -- Active-budget categories vs. mapped, read ledger categories
    select r.project_id, count(r.category) as n, count(ok.category) as n_ok
    from (select distinct v.project_id, li.category
            from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
           where v.status = 'Active') r
    left join (select project_id, category from pma where mapped and actuals_to_date is not null) ok
      on ok.project_id = r.project_id and ok.category = r.category
    group by r.project_id
  ),
  active as (
    select * from public.projects where status = 'Ongoing Project' and archived_at is null
  ),
  billed_work as materialized (
    select si.project_id,si.currency,sum(w.net+w.recovery) as revenue,
      count(*) filter(where w.net is null or w.recovery is null
        or w.net::text in ('NaN','Infinity','-Infinity')
        or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work
    from public.sales_invoice_work_billed w
    join public.sales_invoices si on si.id=w.id and si.org_id=w.org_id
    where si.org_id=(select public.auth_org_id()) and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1)<>2 and si.erp_cancelled_at is null and not w.is_down_payment
    group by si.project_id,si.currency
  ),
  project_money_raw as (
    select p.id, p.org_id, p.name, p.status, p.currency, p.contract_value,
      case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0) else p.contract_value end as contract_net,
      ab.active_budget, av.budget_currency, (av.project_id is not null) as has_active,
      case when f.erp then o.default_currency else p.currency end as actual_currency,
      case when not f.erp then pmo.spent_complete
        -- 0381 (#1374): no Active budget → the project header's rule: every cost category mapped and read.
        when av.project_id is null then (coalesce(pp.n, 0) > 0 and pp.all_ok) and f.holds
        else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
      case when f.erp then (case when o.default_currency = p.currency then pp.actual_sum else null end)
           else pmo.spent end as actual,
      case when f.erp then null else pmo.committed end as committed,
      coalesce(oo.amount, 0) as on_open_orders,
      case when f.erp then true else coalesce(pmo.committed_complete, false) end as committed_complete,
      case when f.erp then coalesce(pp.cov_count, 0) else 1 end as actual_coverage_count,
      case when f.erp then coalesce(pp.cov_total, 0) else 1 end as actual_coverage_total,
      f.erp as ledger_owned
    from public.projects p
    cross join flag f
    left join public.organizations o on o.id = p.org_id
    left join av on av.project_id = p.id
    left join ab on ab.project_id = p.id
    left join pma_p pp on pp.project_id = p.id
    left join cat_cov cc on cc.project_id = p.id
    left join pmo on pmo.project_id = p.id
    left join on_orders oo on oo.project_id = p.id
    where p.archived_at is null
  ),
  project_money as (
    select r.*,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)-r.actual
      end as realized_margin,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)
      end as known_billed_revenue
    from project_money_raw r left join billed_work b on b.project_id=r.id and b.currency=r.currency   -- one row per project and currency
  ),
  on_hand as (
    select p.* from project_money p where p.status::text=any(public.on_hand_project_statuses())
  ),
  on_hand_currency as (
    select currency, sum(contract_net) as contract_value,
      sum(actual) filter(where actual_currency=currency and actual_complete) as actual_known,
      sum(contract_net - actual) filter(where actual_currency=currency and actual_complete) as contract_remaining,
      sum(actual_coverage_count) as actual_coverage_count,
      sum(actual_coverage_total) as actual_coverage_total,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency) as actual_project_count,
      count(*) as actual_project_total,
      sum(realized_margin) as realized_margin_known,
      sum(known_billed_revenue) as known_billed_revenue,
      count(*) filter (where actual is null or not actual_complete or actual_currency<>currency or realized_margin is null) as unknown_projects
    from on_hand group by currency
  ),
  pipeline as (
    select p.*, coalesce((select c.win_probability from public.pipeline_stage_config c where c.status=p.status),0) as win_prob,
      ab.active_budget
    from public.projects p left join ab on ab.project_id = p.id
    where p.status::text=any(public.pipeline_project_statuses()) and p.archived_at is null
  ),
  pipeline_currency as (
    select currency, sum(contract_value) as total_value,
      sum(contract_value*go_probability*get_probability) as weighted_value,
      sum(case when active_budget > 0 then contract_value-active_budget else null end) as forecast_margin,
      count(*) filter(where active_budget is null or active_budget<=0) as no_active_budget
    from pipeline group by currency
  ),
  active_currency as (select currency,sum(contract_value) as contract_value from active group by currency),
  delivery_risk_basis as (
    select p.* from project_money_raw p
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  delivery_risk_summary as (
    select count(*)::int as active_delivery_projects,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency)::int as active_delivery_actual_project_count,
      count(*)::int as active_delivery_actual_project_total,
      coalesce(sum(actual_coverage_count),0)::int as active_delivery_actual_coverage_count,
      coalesce(sum(actual_coverage_total),0)::int as active_delivery_actual_coverage_total,
      count(*) filter (where active_budget is null or active_budget <= 0
        or not actual_complete or actual is null
        or not committed_complete
        or actual_currency is distinct from budget_currency
        or actual_currency is distinct from currency)::int as risk_unchecked_projects
    from delivery_risk_basis
  ),
  attention as (
    select count(*)::int as n from project_money_raw r
    where r.status::text=any(public.active_delivery_project_statuses())
      and r.has_active and r.budget_currency = r.currency and r.actual_complete and r.committed_complete
      -- 0700: budget consumption. A PMO-basis figure is spent + open commitment (one order total, never twice);
      -- a ledger org keeps its ledger Actual. A NULL either side leaves the ratio NULL, i.e. not at risk.
      and (case when r.ledger_owned then r.actual else r.actual + r.committed - r.on_open_orders end)   -- mut:link_used_risk
        / nullif(r.active_budget,0) >= 0.9
  ),
  -- 0732 (#1418): the attention ranking. "Today" is the org-local day (0441's inline rule), so an item is overdue
  -- on the same calendar day every screen calls it overdue.
  org_day as materialized (
    select public.org_today(public.auth_org_id()) as today
  ),
  -- Overdue tasks: the whats_overdue rule (agent-chat/overdue.ts) — open status, end_date before today, live row,
  -- and a leaf (#2807): a parent's own status and due date feed no figure.
  overdue_task_counts as (
    select t.project_id, count(*)::int as n
    from public.tasks t cross join org_day d
    where t.status in ('To Do','In Progress','Blocked')
      and t.end_date is not null and t.end_date < d.today
      and t.tombstoned_at is null and t.archived_at is null
      and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    group by t.project_id
  ),
  -- Milestone progress as get_project_milestones derives it (#2807: leaves only; archived tasks excluded).
  milestone_progress as (
    select m.id, m.project_id, m.target_date,
      coalesce(m.input_pct,
               count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
               0) as effective_pct,
      count(t.id)::int as task_count
    from public.project_milestones m
    left join lateral (
      select t.id, t.status from public.tasks t
      where t.milestone_id = m.id and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
      union
      select t.id, t.status from public.task_groups g
      join public.tasks t on t.task_group_id = g.id
      where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    ) t on true
    where m.target_date is not null
    group by m.id
  ),
  -- Overdue milestone: the project-detail rule — target date past, effective % under 100, and the phase started.
  overdue_milestone_counts as (
    select mp.project_id, count(*)::int as n
    from milestone_progress mp cross join org_day d
    where mp.target_date < d.today
      and mp.effective_pct < 100
      and (mp.effective_pct > 0 or mp.task_count > 0)
    group by mp.project_id
  ),
  -- Overdue client invoices: the AR due-date rule (revenueDisplay.deriveArDueDate) over the open, unpaired rows.
  invoice_due as (
    select si.project_id,
      case when si.received_date is not null then si.received_date + coalesce(c.erp_payment_terms_days, 30)
           when si.erp_due_date is not null then si.erp_due_date
           else si.invoice_date + coalesce(c.erp_payment_terms_days, 30) end as due_date
    from public.sales_invoices si
    left join public.companies c on c.id = si.customer_id and c.org_id = si.org_id
    where si.status in ('Submitted','Unpaid') and si.paired_erp_invoice_id is null
      -- 3115: a credit note or a settled balance (zero or below) is never overdue; an unknown balance still counts.
      and (si.erp_outstanding_amount is null or round(si.erp_outstanding_amount, 2) > 0)
      -- 3115: a balance that is only retention still held is not due (#2625), the same rule as my_home_needs. The ERP invoice reads the retention of its paired PMO claim.
      and not exists (select 1 from public.claim_retention cr
        where cr.org_id = si.org_id and cr.held > 0 and round(cr.held, 2) >= round(si.erp_outstanding_amount, 2)
          and cr.claim_id = coalesce((select pmo.id from public.sales_invoices pmo where pmo.paired_erp_invoice_id = si.id and pmo.org_id = si.org_id limit 1), si.id))
  ),
  overdue_invoice_counts as (
    select i.project_id, count(*)::int as n
    from invoice_due i cross join org_day d
    where i.project_id is not null and i.due_date is not null and i.due_date < d.today
    group by i.project_id
  ),
  -- Waiting approvals: the project-scoped pending queues (a Requested procurement, a Submitted expense claim).
  approval_queue as (
    select q.project_id, sum(q.n)::int as n from (
      select pr.project_id, count(*) as n from public.procurements pr
       where pr.status = 'Requested' and pr.project_id is not null
       group by pr.project_id
      union all
      select ec.project_id, count(*) as n from public.expense_claims ec
       where ec.status = 'Submitted' and ec.project_id is not null
       group by ec.project_id
    ) q group by q.project_id
  ),
  -- The active population the screen lists (the active delivery set — the FE's ACTIVE_PROJECT_STATUSES, so Close
  -- Out is NOT in it), with each signal and the budget-consumption ratio on the same guards as the at-risk rule
  -- (null when it cannot be compared).
  attention_basis as (
    select p.id,
      coalesce(ot.n, 0) as overdue_tasks,
      coalesce(om.n, 0) as overdue_milestones,
      coalesce(oi.n, 0) as overdue_invoices,
      coalesce(aq.n, 0) as waiting_approvals,
      case when p.has_active and p.active_budget > 0
             and p.budget_currency = p.currency
             and p.actual_currency = p.currency
             and p.actual_complete and p.committed_complete
           then (case when p.ledger_owned then p.actual else p.actual + p.committed - p.on_open_orders end) / p.active_budget   -- mut:link_used_ratio
      end as budget_used_ratio
    from project_money p
    left join overdue_task_counts ot on ot.project_id = p.id
    left join overdue_milestone_counts om on om.project_id = p.id
    left join overdue_invoice_counts oi on oi.project_id = p.id
    left join approval_queue aq on aq.project_id = p.id
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  attention_scored as (
    select b.*, (b.overdue_tasks + b.overdue_milestones + b.overdue_invoices) as overdue_items
    from attention_basis b
  ),
  attention_ranked as (
    select s.*,
      (case when s.overdue_items > 0 then 1 else 0 end)
      + (case when s.budget_used_ratio > 1 then 1 else 0 end)
      + (case when s.waiting_approvals > 0 then 1 else 0 end) as attention_signals
    from attention_scored s
  )
  select json_build_object(
    'active_projects',(select count(*) from active),
    'total_contract_value',case when (select count(*) from active_currency)<=1
      then (select sum(contract_value) from active_currency) else null end,
    'total_contract_value_by_currency',coalesce((select json_object_agg(currency,contract_value) from active_currency),'{}'::json),
    'on_hand_value',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_value) from on_hand_currency) else null end,
    'on_hand_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from on_hand_currency c),'[]'::json),
    'on_hand_contract_remaining',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_remaining) from on_hand_currency) else null end,
    'on_hand_margin',case when (select count(*) from on_hand_currency)=0 then 0
      when (select count(*) from on_hand_currency)=1
      then (select case when contract_value<>0 then contract_remaining/contract_value else null end from on_hand_currency)
      else null end,
    'on_hand_realized_margin',case when (select count(*) from on_hand_currency)<=1 then (select sum(realized_margin_known) from on_hand_currency) else null end,
    'on_hand_realized_margin_by_currency',coalesce((select json_agg(json_build_object('currency',currency,'known_amount',realized_margin_known,'known_billed_revenue',known_billed_revenue,'unknown_projects',unknown_projects) order by currency) from on_hand_currency),'[]'::json),
    'on_hand_actual_known',case when (select count(*) from on_hand_currency)<=1 then (select actual_known from on_hand_currency) else null end,
    'on_hand_actual_project_count',coalesce((select sum(actual_project_count) from on_hand_currency),0),
    'on_hand_actual_project_total',coalesce((select sum(actual_project_total) from on_hand_currency),0),
    'on_hand_actual_coverage_count',coalesce((select sum(actual_coverage_count) from on_hand_currency),0),
    'on_hand_actual_coverage_total',coalesce((select sum(actual_coverage_total) from on_hand_currency),0),
    'pipeline_total_value',case when (select count(*) from pipeline_currency)<=1 then (select sum(total_value) from pipeline_currency) else null end,
    'pipeline_total_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from pipeline_currency c),'[]'::json),
    'pipeline_weighted_value',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 then (select sum(weighted_value) from pipeline_currency) else null end,
    'pipeline_projected_margin',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 and (select no_active_budget from pipeline_currency)=0 then (select sum(forecast_margin)/nullif(sum(total_value),0) from pipeline_currency) else null end,
    'projects_at_risk',(select n from attention),
    'active_delivery_projects',(select active_delivery_projects from delivery_risk_summary),
    'active_delivery_actual_project_count',(select active_delivery_actual_project_count from delivery_risk_summary),
    'active_delivery_actual_project_total',(select active_delivery_actual_project_total from delivery_risk_summary),
    'active_delivery_actual_coverage_count',(select active_delivery_actual_coverage_count from delivery_risk_summary),
    'active_delivery_actual_coverage_total',(select active_delivery_actual_coverage_total from delivery_risk_summary),
    'risk_unchecked_projects',(select risk_unchecked_projects from delivery_risk_summary),
    'projects_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.projects where archived_at is null group by status) s),'[]'::json),
    'procurements_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.procurements group by status) s),'[]'::json),
    'top_projects',coalesce((select json_agg(t order by t.contract_value desc) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status
      from project_money p left join public.companies c on c.id=(select pr.client_id from public.projects pr where pr.id=p.id)
      where p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project'
      order by p.contract_value desc limit 5
    ) t),'[]'::json),
    -- 0732 (#1418): the same project fields as top_projects, in attention order, over the whole active population.
    'attention_projects',coalesce((select json_agg(t) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status,
        r.overdue_items,r.overdue_tasks,r.overdue_milestones,r.overdue_invoices,r.waiting_approvals,
        coalesce(r.budget_used_ratio > 1, false) as over_budget,r.budget_used_ratio,r.attention_signals
      from attention_ranked r
      join project_money p on p.id = r.id
      left join public.projects pr on pr.id = r.id
      left join public.companies c on c.id = pr.client_id and c.org_id = pr.org_id
      order by r.attention_signals desc, r.overdue_items desc, r.waiting_approvals desc,
        r.budget_used_ratio desc nulls last, p.contract_value desc nulls last, r.id
      limit 5
    ) t),'[]'::json)
  ));
end $function$;

-- labour_count_double_check: last definition 3225.
-- drops: labour_count_double_check(date) | "with found as materialized (" | the same line, without the claim lines that a counted purchase carries.
-- drops: labour_count_double_check(date) | "select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount" | the same line, without the claim lines that a counted purchase carries.
-- drops: labour_count_double_check(date) | "case when paid.undated then public.procurement_paid_pre_tax(pr) else public.procurement_paid_pre_tax_between(pr, p_from, null) end as amount" | the same line, and a column after it that says if the record counts with its purchase.
-- drops: labour_count_double_check(date) | "), known as (select * from found where amount <> 0)" | the same rule, and a claim that counts with its purchase stays in the list.
-- drops: labour_count_double_check(date) | "'party', r.party, 'paid_on', r.paid_on, 'amount', round(r.amount, 2)::text) order by r.paid_on desc nulls last, r.id)" | the same fields and order, and counted_with_purchase.
create or replace function public.labour_count_double_check(p_from date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate();
begin
  perform public.assert_not_light();
  if p_from is null then raise exception 'a start date is required' using errcode = '22023'; end if;
  return (
    with bought as materialized (
      select 'purchase'::text as kind, pr.id, pr.project_id, p.name as project_name, pr.title, v.name as party, paid.on_day as paid_on,
             case when paid.undated then public.procurement_paid_pre_tax(pr) else public.procurement_paid_pre_tax_between(pr, p_from, null) end as amount,
             false as with_purchase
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
    ), carried as materialized (                   -- 3306: only a purchase in this list takes a claim line off, so that the list holds the amount once
      select k.claim_id, sum(k.amount) as amount from public.claim_line_purchases(v_org, array(select x.id from public.projects x where x.org_id = v_org)) k
       where k.status = 'Paid' and not public.org_reads_erp_ledger() and k.procurement_id in (select b.id from bought b where b.amount <> 0)   -- mut:link_labour_own
       group by k.claim_id
    ), found as materialized (
      select b.* from bought b
      union all
      select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount - coalesce(k.amount, 0),   -- mut:link_labour_check
             k.amount is not null and k.amount = c.amount
        from public.expense_claims c
        join public.projects p on p.id = c.project_id and p.org_id = v_org and p.currency = c.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
       cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
        left join carried k on k.claim_id = c.id
       where c.org_id = v_org and c.kind = 'claim' and c.status = 'Paid' and c.budget_category = 'Labor' and (d.on_day is null or d.on_day >= p_from)
    ), known as (select * from found where amount <> 0 or with_purchase)   -- mut:link_labour_shown. A person compares this list with the records
    select jsonb_build_object('count', (select count(*) from known), 'total', (select round(coalesce(sum(amount), 0), 2)::text from known),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.id, 'project_id', r.project_id, 'project_name', r.project_name, 'title', r.title,
                                                            'party', r.party, 'paid_on', r.paid_on, 'amount', round(r.amount, 2)::text, 'counted_with_purchase', r.with_purchase) order by r.paid_on desc nulls last, r.id)
                          from (select * from known order by paid_on desc nulls last, id limit 200) r), '[]')));
end $$;
