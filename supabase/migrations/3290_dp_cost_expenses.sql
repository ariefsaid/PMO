-- 3290_dp_cost_expenses.sql — daily profit: the cost of expense claims. An approved or paid claim costs on the expense date of each line.
-- The handover of an advance is never a cost: the claim that spends it is. A claim that waits for approval is shown apart.
-- A line that names a purchase with a counted cost adds nothing (3280).
-- A claim whose lines do not add up to its amount is marked on the day of its approval, because the rest has no expense date.
-- Internal function. It filters on p_org and no client role may call it.
-- Test: supabase/tests/3288_dp_cost_variable.test.sql. Rollback: rollback/3290_dp_cost_expenses_down.sql.

-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with claim as (
    select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, p.currency as project_currency, o.default_currency as org_currency,
           public.org_date(p_org, coalesce(c.approved_at, c.created_at)) as approved_on
      from public.expense_claims c join public.projects p on p.id = c.project_id and p.org_id = p_org join public.organizations o on o.id = p_org
     where c.org_id = p_org and c.project_id = any(p_projects) and c.kind = 'claim' and c.status in ('Approved', 'Paid', 'Submitted')  -- mut:dp_expense_advance
  ), entry as (
    select public.dp_cost_entry(c.project_id, l.expense_date, 'expenses', c.currency, c.project_currency, c.org_currency,
             case when c.counts then l.amount else 0 end, 0, case when c.counts then 0 else l.amount end) as e
      from claim c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org where l.expense_date between p_from and p_to
       and l.id <> all (array(select public.dp_lines_paid_by_purchase(p_org, p_projects, p_from, p_to)))  -- mut:dp_line_linked. 3280: the purchase carries the spending
    union all
    select public.dp_cost_entry(c.project_id, c.approved_on, 'expenses', c.currency, c.project_currency, c.org_currency, p_missing => 1)
      from claim c where c.counts and c.approved_on between p_from and p_to
       and c.amount is distinct from (select coalesce(sum(l.amount), 0) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = p_org)
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f;
end $$;
