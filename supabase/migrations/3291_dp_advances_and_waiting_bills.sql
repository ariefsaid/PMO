-- 3291_dp_advances_and_waiting_bills.sql — daily profit: two figures beside the profit. Neither is a cost.
-- dp_unsettled_advances gives the same figure as get_expense_advance_aging, without the person and for one project.
-- dp_waiting_bills counts the bills that still need a person: a rental bill without its days, and a bill that no day can carry yet.
-- Internal functions. Each filters on p_org and no client role may call it.
-- Test: supabase/tests/3288_dp_cost_variable.test.sql. Rollback: rollback/3291_dp_advances_and_waiting_bills_down.sql.

-- drops: dp_unsettled_advances(uuid,uuid) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_unsettled_advances(p_org uuid, p_project uuid) returns table (currency text, advance_count integer, outstanding numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  select a.currency, count(*)::integer, sum(a.amount - s.settled - a.returned_amount)
    from public.expense_claims a
    cross join lateral (select coalesce(sum(c.advance_applied), 0) as settled from public.expense_claims c where c.advance_id = a.id and c.org_id = p_org and c.status = 'Paid') s
   where a.org_id = p_org and a.project_id = p_project and a.kind = 'advance' and a.status = 'Paid' and a.amount - s.settled - a.returned_amount > 0
   group by a.currency order by a.currency;
end $$;

-- drops: dp_waiting_bills(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_waiting_bills(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, rental_bills_waiting integer, bills_without_day integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with bill as materialized (
    select b.*, b.is_rental and not b.is_subcontract as rental, b.has_machine_days or b.has_fuel_days as has_days from public.dp_live_bills(p_org, p_projects) b where not b.is_posted_elsewhere
  ), work as materialized (   -- asked only for the certificates of the bills that can have no day, because it prices all the work of a certificate
    select distinct w.certificate_id from public.dp_certificate_work(p_org, (
      select array_agg(distinct b.certificate_id) from bill b where b.certificate_id is not null and b.payment_day is null and b.bill_day between p_from and p_to)) w
  ), waits as (
    select b.project_id,
           b.rental and not b.has_days and (b.bill_day between p_from and p_to or b.payment_day between p_from and p_to
             or (p.rental_from <= p_to and p.rental_to >= p_from)) as rental,
           not b.rental and not b.has_days and b.payment_day is null and b.bill_day between p_from and p_to
             and not exists (select 1 from work w where w.certificate_id = b.certificate_id)
             and not exists (select 1 from public.stock_documents d where d.org_id = p_org and d.procurement_id = b.procurement_id and d.kind = 'receive' and d.status = 'Posted')
             and (b.is_subcontract or b.certificate_id is not null
                  or not exists (select 1 from public.procurement_receipts r where r.org_id = p_org and r.procurement_id = b.procurement_id and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null)) as no_day
      from bill b join public.procurements p on p.id = b.procurement_id and p.org_id = p_org
  )
  select w.project_id, (count(*) filter (where w.rental))::integer, (count(*) filter (where w.no_day))::integer
    from waits w where coalesce(w.rental, false) or coalesce(w.no_day, false) group by w.project_id;
end $$;
