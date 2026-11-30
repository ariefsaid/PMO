-- New built-in job role: Operational Manager (owner ruling 2026-10-27, stopgap ahead of ADR-0103 per the ruling of 2026-11-29, #1407).
-- Project Manager access level, project function, manager tier, listed between Executive and Project Manager.
-- What it reads and does, and where each comes from:
--   * every project's money position (gross margin included): actor_money_scoped (2751) limits only the project_manager and
--     deputy_project_manager job roles, so this role reads every project's money as the other manager roles do.
--   * every project's procurement: the procurement read policies admit the Project Manager level.
--   * activates a Draft budget version someone else drafted: activate_budget_version (0579) refuses the drafter and every
--     recorded editor (separation of duties). The screen offers activation to this role (policy.ts).
--   * no finance module: the finance reads admit Admin, Executive and Finance only. The management pack refuses this role (below).
--   * no overheads (below): a procurement or expense claim tied to no project, and every row recorded against one, is not read by
--     this role unless they raised it, through the tables, the price-masking views or project_money_in_scope.
--   * read-only on projects it does not manage (below): no write to the project, its budget lines, its procurements or what is
--     recorded against them, and never who manages a project.
-- Other roles read and write exactly as before.
-- drops: guard_project_people_fields() | "if public.money_read_is_internal() or not public.actor_money_scoped() then return new; end if;" | The guard now also covers the Operational Manager (same test, one more role).
-- drops: project_money_in_scope(uuid) | "select p_project is null or not (select public.actor_money_scoped())" | A record tied to no project follows the spending rule (actor_sees_spend); the project arm is unchanged.
-- drops: project_money_in_scope(uuid) | "or p_project in (select public.actor_money_projects())" | Same arm, rewritten as one condition with the line above.
-- Rollback: rollback/2911_operational_manager_role_down.sql

-- mut:opm_role — delete the next row and supabase/tests/2911_operational_manager_role.test.sql AC-OPM-001 goes red.
insert into public.built_in_roles (key, base_level, tier, function_key, sort_order, name_en, name_id) values
('operational_manager','Project Manager','manager','project',25,'Operational Manager','Manajer Operasional');

insert into public.built_in_role_capabilities (role_key, capability) values
('operational_manager','sees_prices'),
('operational_manager','billing_steps_view');

-- The spending rule, in one place: a procurement or expense claim tied to no project (an overhead) is read by the Operational
-- Manager only when they raised it. Every other person reads exactly as before. Used by the table policies, the price-masking
-- views, project_money_in_scope and therefore the definer reads gated by it.
create function public.actor_sees_spend(p_project uuid, p_raised_by uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select public.actor_built_in_role() is distinct from 'operational_manager'
      or p_project is not null or coalesce(p_raised_by = auth.uid(), false)
$$;
-- One procurement by id under the same rule (no procurement: nothing to hide).
create function public.actor_sees_procurement(p_procurement uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select p_procurement is null or public.actor_built_in_role() is distinct from 'operational_manager'
      or exists (select 1 from public.procurements p where p.id = p_procurement and public.actor_sees_spend(p.project_id, p.requested_by_id))
$$;
-- Writes: the Operational Manager changes only projects they manage (manager or named deputy) and their own overhead requests.
create function public.actor_writes_project(p_project uuid, p_raised_by uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select public.actor_built_in_role() is distinct from 'operational_manager'
      or case when p_project is null then coalesce(p_raised_by = auth.uid(), false)
              else exists (select 1 from public.projects p where p.id = p_project
                             and (p.project_manager_id = auth.uid() or p.deputy_manager_id = auth.uid())) end
$$;
create function public.actor_writes_procurement(p_procurement uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select p_procurement is null or public.actor_built_in_role() is distinct from 'operational_manager'
      or exists (select 1 from public.procurements p where p.id = p_procurement and public.actor_writes_project(p.project_id, p.requested_by_id))
$$;
revoke all on function public.actor_sees_spend(uuid, uuid), public.actor_sees_procurement(uuid),
  public.actor_writes_project(uuid, uuid), public.actor_writes_procurement(uuid) from public, anon;
grant execute on function public.actor_sees_spend(uuid, uuid), public.actor_sees_procurement(uuid),
  public.actor_writes_project(uuid, uuid), public.actor_writes_procurement(uuid) to authenticated;

-- mut:opm_overhead — reads. Each policy asks the person's own job role once per query (never a view-as role), so other
-- people pay one cached lookup. The two record kinds first, then every readable table that points at one of them, then every
-- readable table that points at those, until none is left. A table is keyed only to tables of an earlier layer, so no rule
-- refers back to itself. supabase/tests/2911_operational_manager_role.test.sql sweeps the catalogue for a table left out.
create policy opm_no_overhead on public.procurements as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or public.actor_sees_spend(procurements.project_id, procurements.requested_by_id));
create policy opm_no_overhead on public.expense_claims as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or public.actor_sees_spend(expense_claims.project_id, expense_claims.claimant_id));
do $$
declare
  v_done text[] := array['procurements', 'expense_claims'];
  v_layer text[];
  r record;
begin
  loop
    v_layer := array[]::text[];
    for r in
      select c.relname as tbl,
             string_agg(format('(%1$I.%2$I is null or exists (select 1 from public.%3$I z where z.%4$I = %1$I.%2$I))',
                               c.relname, a.attname, p.relname, pa.attname), ' and ' order by p.relname, a.attname) as pred
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid and c.relnamespace = 'public'::regnamespace
        join pg_class p on p.oid = k.confrelid and p.relnamespace = 'public'::regnamespace
        -- a key is one column, or the org plus one column (tenant-bound keys); the non-org column carries the link
        join lateral (select u.ck, u.fk from unnest(k.conkey, k.confkey) u(ck, fk)
                       join pg_attribute o on o.attrelid = k.conrelid and o.attnum = u.ck
                      where cardinality(k.conkey) = 1 or o.attname <> 'org_id') fk_col on true
        join pg_attribute a on a.attrelid = k.conrelid and a.attnum = fk_col.ck
        join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = fk_col.fk
       where k.contype = 'f' and (cardinality(k.conkey) = 1 or (cardinality(k.conkey) = 2 and exists (select 1 from pg_attribute o where o.attrelid = k.conrelid
                and o.attnum = any (k.conkey) and o.attname = 'org_id')))
         and p.relname = any (v_done) and c.relname <> all (v_done)
         and c.relkind in ('r', 'p') and c.relrowsecurity
         and has_table_privilege('authenticated', c.oid, 'SELECT')
       group by c.relname
    loop
      execute format('create policy opm_no_overhead on public.%I as restrictive for select to authenticated using '
                     '((select public.actor_built_in_role()) is distinct from %L or (%s))', r.tbl, 'operational_manager', r.pred);
      v_layer := v_layer || r.tbl::text;
    end loop;
    exit when cardinality(v_layer) = 0;
    v_done := v_done || v_layer;
  end loop;
end $$;

-- mut:opm_writes — writes on projects the Operational Manager does not manage: none (read-only), whatever the access level allows.
create policy opm_writes_managed_update on public.projects as restrictive for update to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_project(projects.id, null));
create policy opm_writes_managed_delete on public.projects as restrictive for delete to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_project(projects.id, null));
create policy opm_writes_managed_insert on public.budget_versions as restrictive for insert to authenticated
  with check ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_project(budget_versions.project_id, null));
create policy opm_writes_managed_delete on public.budget_versions as restrictive for delete to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_project(budget_versions.project_id, null));
do $$
declare
  v_line text := '(select public.actor_built_in_role()) is distinct from ''operational_manager'' or exists (select 1 from public.budget_versions v '
                 'where v.id = budget_line_items.budget_version_id and public.actor_writes_project(v.project_id, null))';
  v_buy text := '(select public.actor_built_in_role()) is distinct from ''operational_manager'' or public.actor_writes_project(procurements.project_id, procurements.requested_by_id)';
  r record;
begin
  execute format('create policy opm_writes_managed_insert on public.budget_line_items as restrictive for insert to authenticated with check (%s)', v_line);
  execute format('create policy opm_writes_managed_update on public.budget_line_items as restrictive for update to authenticated using (%1$s) with check (%1$s)', v_line);
  execute format('create policy opm_writes_managed_delete on public.budget_line_items as restrictive for delete to authenticated using (%s)', v_line);
  execute format('create policy opm_writes_managed_insert on public.procurements as restrictive for insert to authenticated with check (%s)', v_buy);
  execute format('create policy opm_writes_managed_update on public.procurements as restrictive for update to authenticated using (%1$s) with check (%1$s)', v_buy);
  execute format('create policy opm_writes_managed_delete on public.procurements as restrictive for delete to authenticated using (%s)', v_buy);
  -- every table that records against one procurement and that a signed-in person may write
  for r in
    select c.relname as tbl, a.attname as col,
           has_table_privilege('authenticated', c.oid, 'INSERT') as ins, has_table_privilege('authenticated', c.oid, 'UPDATE') as upd,
           has_table_privilege('authenticated', c.oid, 'DELETE') as del
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid and c.relnamespace = 'public'::regnamespace
      join lateral (select u.ck, u.fk from unnest(k.conkey, k.confkey) u(ck, fk)
                       join pg_attribute o on o.attrelid = k.conrelid and o.attnum = u.ck
                      where cardinality(k.conkey) = 1 or o.attname <> 'org_id') fk_col on true
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = fk_col.ck
     where k.contype = 'f' and (cardinality(k.conkey) = 1 or (cardinality(k.conkey) = 2 and exists (select 1 from pg_attribute o where o.attrelid = k.conrelid
                and o.attnum = any (k.conkey) and o.attname = 'org_id'))) and k.confrelid = 'public.procurements'::regclass
       and c.oid <> 'public.procurements'::regclass and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    if r.ins then execute format('create policy opm_writes_managed_insert on public.%1$I as restrictive for insert to authenticated with check '
      '((select public.actor_built_in_role()) is distinct from %2$L or public.actor_writes_procurement(%1$I.%3$I))', r.tbl, 'operational_manager', r.col); end if;
    if r.upd then execute format('create policy opm_writes_managed_update on public.%1$I as restrictive for update to authenticated using '
      '((select public.actor_built_in_role()) is distinct from %2$L or public.actor_writes_procurement(%1$I.%3$I))', r.tbl, 'operational_manager', r.col); end if;
    if r.del then execute format('create policy opm_writes_managed_delete on public.%1$I as restrictive for delete to authenticated using '
      '((select public.actor_built_in_role()) is distinct from %2$L or public.actor_writes_procurement(%1$I.%3$I))', r.tbl, 'operational_manager', r.col); end if;
  end loop;
end $$;

-- 2769 body, one change: the Operational Manager never changes who manages a project or names a deputy on one they do not manage.
create or replace function public.guard_project_people_fields() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if public.money_read_is_internal()
     or not (public.actor_money_scoped() or coalesce(public.actor_built_in_role() = 'operational_manager', false)) then return new; end if;  -- mut:people_who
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

-- 2769 body, one change: a record tied to no project is in the Operational Manager's money scope only when they raised it, so a
-- definer read gated by this function (bill match, purchase money) refuses an overhead to them.
create or replace function public.project_money_in_scope(p_project uuid)
  returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select (p_project is null and public.actor_sees_spend(null, null))                                -- mut:opm_scope_null
      or (p_project is not null and (not (select public.actor_money_scoped())
          or p_project in (select public.actor_money_projects())))
$$;

-- The price-masking views read as their owner, so table rules do not reach them: each carries the spending rule itself.
-- Bodies as at their last migration (named per view), one added condition each; the order-line and variation-line views read
-- through purchase_orders_masked and follow it.
-- 2823_vendor_bill_job_roles.sql, plus the spending rule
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
       or x.requested_by_id = (select auth.uid()))
  and public.actor_sees_spend(x.project_id, x.requested_by_id);

-- 2700_hide_prices_db_gate.sql, plus the spending rule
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
  and not (select public.order_receiving_line_blind(x.procurement_id))
  and public.actor_sees_procurement(x.procurement_id);

-- 2701_hide_prices_review_fixes.sql, plus the spending rule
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
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and public.actor_sees_procurement(x.procurement_id);

-- 2701_hide_prices_review_fixes.sql, plus the spending rule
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
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and public.actor_sees_procurement(x.procurement_id);

-- 2701_hide_prices_review_fixes.sql, plus the spending rule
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
                      or ((select public.auth_role()) = 'Engineer' and public.equipment_plan_engineer_on_project(pl.project_id))))
  and public.actor_sees_procurement(x.procurement_id);

-- 0919 body, one change: the Operational Manager is refused (company-wide figures).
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
  -- 2911: company-wide figures stay with Finance, Executive and Admin; the Operational Manager reads per-project money only.
  if public.actor_built_in_role() = 'operational_manager' then                                     -- mut:opm_pack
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
