-- A role still named by a setting (an approval step, a billing or close-out owner) blocks the delete below by its foreign key: clear it first.
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
            where schemaname = 'public' and policyname in ('opm_no_overhead', 'opm_writes_managed_insert', 'opm_writes_managed_update', 'opm_writes_managed_delete')
  loop execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename); end loop;
end $$;
-- 2823_vendor_bill_job_roles.sql
create or replace view public.procurements_masked with (security_invoker = false, security_barrier = true) as
select
  x.amount_approved_by_id,
  x.approval_notes,
  x.approved_by_id,
  case when (select public.actor_may_see_prices_now()) then x.approved_total_value end as approved_total_value,
  x.budget_category,
  x.code,
  x.created_at,
  x.currency,
  x.id,
  x.import_batch_id,
  x.import_key,
  x.import_normalized_ref,
  x.imported_at,
  x.is_subcontract,
  x.org_id,
  x.origin,
  x.po_number,
  x.pr_number,
  x.project_id,
  x.rejection_notes,
  x.requested_by_id,
  x.status,
  x.title,
  case when (select public.actor_may_see_prices_now()) then x.total_value end as total_value,
  x.updated_at,
  case when (select public.actor_may_see_prices_now()) then x.vendor_id end as vendor_id,
  x.vendor_invoiced_at,
  x.purchase_type_id, x.rental_from, x.rental_to, x.extends_procurement_id, x.needed_by
from public.procurements x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases())
       or ((select public.actor_bill_job_role()) = 'equipment_officer'
           and exists (select 1 from public.purchase_types t where t.id = x.purchase_type_id and t.org_id = x.org_id and t.is_rental))
       or x.requested_by_id = (select auth.uid()));

-- 2700_hide_prices_db_gate.sql
create or replace view public.procurement_items_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.description,
  x.erp_docstatus,
  case when (select public.actor_may_see_prices_now()) then x.erp_line_amount end as erp_line_amount,
  x.erp_modified,
  x.id,
  x.name,
  x.org_id,
  x.procurement_id,
  x.quantity,
  case when (select public.actor_may_see_prices_now()) then x.rate end as rate,
  x.work_order_id,
  x.discipline_id,
  x.stock_item_id
from public.procurement_items x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases())
       or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and not (select public.order_receiving_line_blind(x.procurement_id));

-- 2701_hide_prices_review_fixes.sql
create or replace view public.purchase_orders_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.created_at,
  x.currency,
  x.date,
  x.discipline_id,
  x.erp_amended_from,
  x.erp_cancelled_at,
  x.erp_docstatus,
  x.erp_modified,
  x.erp_attention,
  x.erp_census_seen_at,
  x.erp_read_at,
  x.erp_state,
  x.external_ref,
  x.id,
  x.import_batch_id,
  case when (select public.actor_may_see_prices_now()) then x.import_identity_facts end as import_identity_facts,
  x.import_identity_version,
  x.import_key,
  x.imported_at,
  x.org_id,
  x.po_number,
  x.procurement_id,
  x.reference_number,
  x.status,
  x.work_order_id
from public.purchase_orders x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())));

-- 2701_hide_prices_review_fixes.sql
create or replace view public.purchase_requests_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.created_at,
  x.currency,
  x.date,
  x.discipline_id,
  x.erp_amended_from,
  x.erp_cancelled_at,
  x.erp_docstatus,
  x.erp_modified,
  x.external_ref,
  x.id,
  x.import_batch_id,
  case when (select public.actor_may_see_prices_now()) then x.import_identity_facts end as import_identity_facts,
  x.import_identity_version,
  x.import_key,
  x.imported_at,
  x.org_id,
  x.pr_number,
  x.procurement_id,
  x.reference_number,
  x.status,
  x.work_order_id
from public.purchase_requests x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())));

-- 2701_hide_prices_review_fixes.sql
create or replace view public.equipment_plan_lines_masked with (security_invoker = false, security_barrier = true) as
select
  x.id,
  x.org_id,
  x.plan_id,
  x.work_order_id,
  x.category_id,
  x.equipment_asset_id,
  x.description,
  x.quantity,
  case when (select public.actor_may_see_prices_now()) then x.rate end as rate,
  case when (select public.actor_may_see_prices_now()) then x.vendor_id end as vendor_id,
  x.date_from,
  x.date_to,
  x.procurement_id,
  x.created_at
from public.equipment_plan_lines x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and exists (select 1 from public.equipment_plans pl
               where pl.id = x.plan_id and pl.org_id = (select public.auth_org_id())
                 and ((select public.auth_role()) in ('Admin', 'Executive', 'Finance', 'Project Manager')
                      or pl.created_by = (select auth.uid())
                      or ((select public.auth_role()) = 'Engineer' and public.equipment_plan_engineer_on_project(pl.project_id))));

-- 0919
create or replace function public.get_management_pack(p_from date default null, p_to date default null)
  returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_org    uuid := public.auth_org_id();
  v_tz     text;
  v_cur    text;
  v_to     date;
  v_from   date;
  v_result jsonb;
begin
  if v_org is null or not public.is_active_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(o.default_timezone, 'UTC'), o.default_currency
    into v_tz, v_cur
    from public.organizations o where o.id = v_org;

  v_to   := coalesce(date_trunc('month', p_to)::date, public.org_current_month(v_tz, now()));
  v_from := coalesce(date_trunc('month', p_from)::date, date_trunc('year', v_to)::date);

  if v_from > v_to or v_from < (v_to - interval '23 months')::date then
    raise exception 'the management pack covers 1 to 24 months: the start month must be on or before the as-at month and at most 23 months before it'
      using errcode = '22023';
  end if;

  with counted as (
    -- ⚑ 0251: billed work from the shared view (was a direct read of sales_invoices with its own net-of-tax CASE).
    select w.project_id, w.currency,
           date_trunc('month', w.invoice_date)::date as month,
           w.net + w.recovery as net
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and w.net is not null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
       and not w.is_down_payment
  ),
  unpriced as (
    -- ⚑ 0908: a dated work invoice with no net (no amount, or no tax basis) is billed work of unknown value.
    select w.currency, date_trunc('month', w.invoice_date)::date as month, count(*)::int as invoice_count
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and w.net is null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
       and not w.is_down_payment
     group by w.currency, date_trunc('month', w.invoice_date)::date
  ),
  in_window as (
    select project_id, currency, month, sum(net) as net, count(*)::int as invoice_count
      from counted where month >= v_from
     group by project_id, currency, month
  ),
  before_window as (
    select project_id, currency, sum(net) as net, count(*)::int as invoice_count
      from counted where month < v_from
     group by project_id, currency
  ),
  proj as (
    select p.id, p.name, p.pmo_project_number, p.code, p.status::text as status, p.currency,
           case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0)
                else p.contract_value end as contract_net,
           p.start_date, p.end_date, p.project_manager_id, c.name as client_name,
           -- ⚑ 0919: the Contract on hand set (on-hand status, not archived); false for a project returned only
           -- because it was billed in the window. Left to bill counts only these.
           (p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out') and p.archived_at is null) as on_hand
      from public.projects p
      left join public.companies c on c.id = p.client_id
     where p.org_id = v_org
       and (   (p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out') and p.archived_at is null)
            or exists (select 1 from in_window w where w.project_id = p.id))
  ),
  earned as (
    -- ⚑ 0810: projects with contract lines recognise per-line earned value (the same function
    -- get_project_billing reads), as at the end of each month from the month before the window.
    select p.id as project_id, m.month::date as month, x.earned_value
      from proj p
     cross join generate_series(v_from - interval '1 month', v_to, interval '1 month') as m(month)
     cross join lateral (select coalesce(sum(e.earned_value), 0) as earned_value
                           from public.project_line_earned(p.id, m.month::date) e) x
     where exists (select 1 from public.boq_items b where b.project_id = p.id)
  ),
  progress as (
    select e.project_id, e.month, e.pct_complete, e.entered_at, pr.full_name as entered_by_name
      from public.project_progress_entries e
      join proj on proj.id = e.project_id
      left join public.profiles pr on pr.id = e.entered_by
     where e.month <= v_to
       and (   e.month >= v_from
            or e.month = (select max(e2.month) from public.project_progress_entries e2
                           where e2.project_id = e.project_id and e2.month < v_from))
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'timezone', v_tz,
    'org_currency', v_cur,
    -- ⚑ 0251: an undated down-payment invoice is not undated WORK.
    'undated_invoice_count', (select count(*)::int from public.sales_invoice_work_billed w
                               where w.org_id = v_org and w.status in ('Submitted', 'Unpaid', 'Paid')
                                 and w.net is not null and w.invoice_date is null and not w.is_down_payment),
    'projects', coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.id) from proj x), '[]'::jsonb),
    'invoiced', coalesce((select jsonb_agg(to_jsonb(w) order by w.month, w.project_id, w.currency)
                            from in_window w
                           where w.project_id is null or w.project_id in (select id from proj)), '[]'::jsonb),
    'invoiced_before', coalesce((select jsonb_agg(to_jsonb(b) order by b.project_id, b.currency)
                                   from before_window b
                                  where b.project_id is null or b.project_id in (select id from proj)), '[]'::jsonb),
    -- ⚑ 0908: billed work before the window on projects the pack does not list (closed or archived, no
    -- billing in the window), per currency, so all-history and opening billed work count every project.
    'invoiced_history', coalesce((select jsonb_agg(jsonb_build_object('currency', h.currency, 'net', h.net, 'invoice_count', h.invoice_count)
                                                   order by h.currency)
                                    from (select b.currency, sum(b.net) as net, sum(b.invoice_count)::int as invoice_count
                                            from before_window b
                                           where b.project_id is not null and b.project_id not in (select id from proj)
                                           group by b.currency) h), '[]'::jsonb),
    -- ⚑ 0908: dated work invoices without a net, by currency and month, through the as-at month.
    'unpriced', coalesce((select jsonb_agg(to_jsonb(u) order by u.currency, u.month) from unpriced u), '[]'::jsonb),
    'progress', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from progress g), '[]'::jsonb),
    'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;
revoke all     on function public.get_management_pack(date, date) from public, anon;
grant  execute on function public.get_management_pack(date, date) to authenticated;

-- 2769
create or replace function public.guard_project_people_fields() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if public.money_read_is_internal() or not public.actor_money_scoped() then return new; end if;  -- mut:people_who
  if tg_op = 'INSERT' then
    if new.deputy_manager_id is not null and new.project_manager_id is distinct from auth.uid() then
      raise exception 'only the project''s manager names its deputy' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.project_manager_id is distinct from old.project_manager_id then                          -- mut:people_manager
    raise exception 'a Project Manager cannot change who manages a project' using errcode = '42501';
  end if;
  if new.deputy_manager_id is distinct from old.deputy_manager_id
     and old.project_manager_id is distinct from auth.uid() then                                  -- mut:people_deputy
    raise exception 'only the project''s manager names its deputy' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.project_money_in_scope(p_project uuid)
  returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select p_project is null or not (select public.actor_money_scoped())
      or p_project in (select public.actor_money_projects())
$$;

drop function public.actor_writes_procurement(uuid);
drop function public.actor_writes_project(uuid, uuid);
drop function public.actor_sees_procurement(uuid);
drop function public.actor_sees_spend(uuid, uuid);

update public.profiles set built_in_role = 'project_manager' where built_in_role = 'operational_manager';
delete from public.org_role_names where role_key = 'operational_manager';
delete from public.built_in_role_capabilities where role_key = 'operational_manager';
delete from public.built_in_roles where key = 'operational_manager';
