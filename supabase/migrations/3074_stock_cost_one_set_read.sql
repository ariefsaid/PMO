-- 3074_stock_cost_one_set_read.sql: the material cost of many projects is read as one set, not project by project.
-- project_pmo_positions (latest body: 3063) called stock_issue_cost_lines once for each project that has a posted stock document.
-- Each call checks the caller again and reads the stock documents of one project. With 30 such projects the calls took 32 ms (Admin) and
-- 68 ms (Project Manager, whose calls also check the money scope) of the 90 ms of the whole read at ten times production size.
-- stock_issue_cost_lines_set reads the same documents for a list of projects in one pass. It has the same three layers as the per-project read:
--   * stock_issue_cost_lines_core_set (definer, service role only): the rows of the core read, with the project id added;
--   * stock_issue_cost_lines_scoped_set (definer, signed-in users): the same rows, for the projects the caller's money scope covers;
--   * stock_issue_cost_lines_set (invoker): takes the core read for definer code and the service role, the scoped read for a client.
-- A light account and an inactive member are refused as before: the set reads refuse them, and project_pmo_positions still sends such a caller
-- through the per-project read, which raises the same error. The set reads accept the four money roles only. They do not take a project that
-- is outside the organisation (the per-project read raised for it); project_pmo_positions passes only projects of its own organisation.
-- Same rows, amounts, refusals and grants as before. Rollback: rollback/3074_stock_cost_one_set_read_down.sql.
-- drops: project_pmo_positions(uuid[]) | "where proj.id in (select coalesce(d.project_id, wo.project_id) from public.stock_documents d" | the projects with stock documents are no longer found first and read one by one: one set read takes all the projects, and a refused caller keeps the per-project read
-- drops: project_pmo_positions(uuid[]) | "left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = d.org_id" | the projects with stock documents are no longer found first and read one by one: one set read takes all the projects, and a refused caller keeps the per-project read
-- drops: project_pmo_positions(uuid[]) | "where d.org_id = (select g.org_id from g) and d.status = 'Posted' and d.kind in ('issue', 'return', 'count')" | the projects with stock documents are no longer found first and read one by one: one set read takes all the projects, and a refused caller keeps the per-project read
-- drops: project_pmo_positions(uuid[]) | "and coalesce(d.project_id, wo.project_id) is not null)" | the projects with stock documents are no longer found first and read one by one: one set read takes all the projects, and a refused caller keeps the per-project read
-- drops: project_pmo_positions(uuid[]) | "or (select public.actor_is_light()) is not false or not (select g.active from g)" | the projects with stock documents are no longer found first and read one by one: one set read takes all the projects, and a refused caller keeps the per-project read
create function public.stock_issue_cost_lines_core_set(p_projects uuid[])
 returns table(project_id uuid, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
 perform public.assert_not_light();
 if not public.is_active_member() or public.auth_role() is null or public.auth_role() not in ('Admin','Executive','Finance','Project Manager') then
   raise exception 'not authorized' using errcode='42501';
 end if;
 if public.org_reads_erp_ledger() then return; end if;
 return query select t.target, d.id, d.work_order_id, d.discipline_id, d.occurred_on, d.number, p.currency,
    case when p.currency=o.default_currency then -sum(l.value_delta) end
 from public.stock_documents d
 join public.stock_issue_cost_settings s on s.org_id=d.org_id and d.occurred_on>=s.effective_on
 join public.stock_ledger l on l.document_id=d.id and l.org_id=d.org_id
 left join public.work_orders wo on wo.id=d.work_order_id and wo.org_id=d.org_id
 join public.projects p on p.id=coalesce(d.project_id,wo.project_id) and p.org_id=d.org_id
 join public.organizations o on o.id=d.org_id
 cross join lateral (select case when d.kind in ('issue','return') then d.project_id
                                 when d.kind='count' and d.work_order_id is not null then wo.project_id end as target) t
 where d.org_id=(select public.auth_org_id()) and d.status='Posted' and t.target = any(p_projects)
 group by t.target,d.id,p.currency,o.default_currency;
end $function$;
revoke all on function public.stock_issue_cost_lines_core_set(uuid[]) from public, anon, authenticated;
grant execute on function public.stock_issue_cost_lines_core_set(uuid[]) to service_role;

create function public.stock_issue_cost_lines_scoped_set(p_projects uuid[])
 returns table(project_id uuid, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
begin
  return query
  select * from public.stock_issue_cost_lines_core_set(
           array(select x.id from unnest(p_projects) x(id)
                  where (select not public.actor_money_scoped()) or x.id in (select public.actor_money_projects())))
   where public.assert_not_light()
  ;
end $function$;
revoke all on function public.stock_issue_cost_lines_scoped_set(uuid[]) from public, anon;
grant execute on function public.stock_issue_cost_lines_scoped_set(uuid[]) to authenticated, service_role;

create function public.stock_issue_cost_lines_set(p_projects uuid[])
 returns table(project_id uuid, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount numeric)
 language plpgsql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
begin
  -- A light account is refused on both paths: _core_set and _scoped_set each call assert_not_light (definer-only).
  if public.money_read_is_internal() then
    return query select * from public.stock_issue_cost_lines_core_set(p_projects);
  else
    return query select * from public.stock_issue_cost_lines_scoped_set(p_projects);
  end if;
end $function$;
revoke all on function public.stock_issue_cost_lines_set(uuid[]) from public, anon;
grant execute on function public.stock_issue_cost_lines_set(uuid[]) to authenticated, service_role;

create or replace function public.project_pmo_positions(p_project_ids uuid[] default null::uuid[])
 returns table(project_id uuid, spent numeric, spent_complete boolean, committed numeric, committed_complete boolean)
 language plpgsql
 stable
 set search_path to 'public', 'pg_catalog'
as $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (                         -- the guards of both per-project functions, evaluated once
    select public.auth_org_id() as org_id,
           public.is_active_member() as active
     where not public.org_reads_erp_ledger()
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
  ), proj as materialized (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join g on p.org_id = g.org_id
      join public.organizations o on o.id = p.org_id
     where (p_project_ids is null or p.id = any (p_project_ids))
       and ((select public.money_read_is_internal()) or (select not public.actor_money_scoped())
            or p.id in (select public.actor_money_projects()))
  ), purchase as materialized (
    select pr.id, pr.project_id, pr.org_id, pr.currency, pr.origin, pr.status::text as status, pr.total_value,
           proj.currency as project_currency
      from proj join public.procurements pr on pr.project_id = proj.id and pr.org_id = proj.org_id
  ), purchase_money as materialized (              -- one row per purchase: itself, its live payments and its live invoices
    select m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency,
           sum(m.payments) > 0 as has_payment,
           sum(m.pay_bad) as pay_bad, coalesce(sum(m.pay_amount), 0) as pay_amount,
           sum(m.inv_bad) as inv_bad, sum(m.pre_tax) as pre_tax, sum(m.payable) as payable
      from (
        select pr.*, 0 as payments, 0 as pay_bad, null::numeric as pay_amount, 0 as inv_bad, null::numeric as pre_tax, null::numeric as payable
          from purchase pr
        union all
        select pr.*, 1,
               case when pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                      or pay.currency is distinct from pr.currency then 1 else 0 end,
               pay.amount, 0, null::numeric, null::numeric
          from purchase pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
         where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
        union all
        select pr.*, 0, 0, null::numeric,
               case when i.currency is distinct from pr.currency
                      or i.amount::text in ('NaN','Infinity','-Infinity') then 1 else 0 end,
               case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end,
               i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                 - coalesce(i.withheld_amount, 0)
          from purchase pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
         where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
      ) m
     group by m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency
  ), purchase_paid as materialized (               -- procurement_paid_pre_tax(pr) for every purchase; 0 when nothing is paid
    select m.*,
           case when m.pay_bad > 0 then null::numeric
                when m.pay_amount = 0 then 0::numeric
                when m.inv_bad > 0 then null::numeric
                when m.payable > 0 then round(m.pay_amount * m.pre_tax / m.payable, 2)
                else m.pay_amount end as paid
      from purchase_money m
  ), as_stock as materialized (
    select s.purchase_id from public.purchases_costed_as_stock(array(select x.id from purchase_paid x where x.has_payment)) s
  ), rows_by_project as (
    -- every project once, so a project with nothing still answers
    select proj.id as project_id, null::numeric as spent, false as spent_unknown, null::numeric as committed, false as committed_unknown
      from proj
    union all
    -- spent (project_pmo_spent_position): pre-tax paid purchases that carry a payment
    select pr.project_id, x.amount, x.amount is null, null::numeric, false
      from purchase_paid pr
      cross join lateral (select case when pr.currency = pr.project_currency then pr.paid end as amount) x
     where pr.has_payment and pr.origin is distinct from 'erp_link' and pr.id not in (select a.purchase_id from as_stock a)
    union all
    -- issued materials: one read of the issued, returned and counted stock of all the projects
    select s.project_id, x.amount, x.amount is null, null::numeric, false
      from public.stock_issue_cost_lines_set(array(select p2.id from proj p2)) s
      join proj on proj.id = s.project_id
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where not ((select public.actor_is_light()) is not false or not (select g.active from g))
    union all
    -- a refused caller is still refused: it takes the read of each project, which refuses it
    select proj.id, x.amount, x.amount is null, null::numeric, false
      from proj cross join lateral public.stock_issue_cost_lines(proj.id) s
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where (select public.actor_is_light()) is not false or not (select g.active from g)
    union all
    -- the internal hire charge, priced in the organisation's currency
    select c.project_id, c.amount, not proj.charge_in_project_currency or c.amount is null, null::numeric, false
      from public.equipment_charge_org_actuals(null) c join proj on proj.id = c.project_id
    union all
    -- committed (project_pmo_commitment_position over project_committed_spend, PMO basis): the open commitment of the
    -- committed-status purchases, in the project currency
    select pr.project_id, null::numeric, false,
           case when pr.currency is distinct from pr.project_currency then null
                when pr.status in ('Cancelled','Rejected') then 0::numeric
                when pr.origin = 'erp_link' then coalesce(pr.total_value, 0)::numeric
                when pr.paid is null then coalesce(pr.total_value, 0)::numeric
                else greatest(0::numeric, coalesce(pr.total_value, 0) - pr.paid) end,
           not (coalesce(pr.currency = pr.project_currency, false) and pr.total_value is not null
                and pr.total_value::text not in ('NaN','Infinity','-Infinity'))
      from purchase_paid pr
     where pr.status = any (public.committed_procurement_statuses())
  ), totals as (
    select r.project_id,
           case when bool_or(coalesce(r.spent_unknown, false)) then null::numeric else coalesce(sum(r.spent), 0) end as spent,
           coalesce(sum(r.committed), 0) as committed,
           not bool_or(r.committed_unknown) as committed_complete
      from rows_by_project r
     group by r.project_id
  )
  select t.project_id,
         case when g.active then t.spent end,
         case when g.active then t.spent is not null end,
         t.committed,
         t.committed_complete
    from totals t cross join g
  ;
end $function$;
