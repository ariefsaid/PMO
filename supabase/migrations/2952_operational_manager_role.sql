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
--     this role unless they raised it, through the tables (those granted per column too), the price-masking views,
--     project_money_in_scope, withholding slips and the goods-receiving reads; nor written through any path, the definer
--     step functions included (a trigger on the procurement and every table keyed to it).
--   * no direct edit on projects it does not manage (below): no table write to the project, its budget versions and lines,
--     its procurements or what is recorded against them, and never who manages a project. Workflow steps (approval, payment,
--     order) on a project procurement follow their own route and level rules, as for any Project Manager-level role.
-- Other roles read and write exactly as before.
-- drops: guard_project_people_fields() | "if public.money_read_is_internal() or not public.actor_money_scoped() then return new; end if;" | The guard now also covers the Operational Manager (same test, one more role).
-- drops: project_money_in_scope(uuid) | "select p_project is null or not (select public.actor_money_scoped())" | A record tied to no project follows the spending rule (actor_sees_spend); the project arm is unchanged.
-- drops: project_money_in_scope(uuid) | "or p_project in (select public.actor_money_projects())" | Same arm, rewritten as one condition with the line above.
-- drops: list_receiving_orders() | "and exists(select 1 from public.order_receiving_settings s where s.org_id=po.org_id and s.enabled));" | The same condition, its closing parentheses moved after the added spending rule.
-- Rollback: rollback/2952_operational_manager_role_down.sql

-- mut:opm_role — delete the next row and supabase/tests/2952_operational_manager_role.test.sql AC-OPM-001 goes red.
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
-- refers back to itself. supabase/tests/2952_operational_manager_role.test.sql sweeps the catalogue for a table left out.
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
      -- one condition per key: a null link reads (MATCH SIMPLE), otherwise the parent row it names must read;
      -- every key column takes part except the org, which the parent's own rules already bind
      select x.tbl, string_agg(x.pred, ' and ' order by x.pred) as pred
        from (select c.relname as tbl,
                     format('(%s or exists (select 1 from public.%I z where %s))',
                            string_agg(format('%I.%I is null', c.relname, a.attname), ' or ' order by a.attnum),
                            p.relname,
                            string_agg(format('z.%I = %I.%I', pa.attname, c.relname, a.attname), ' and ' order by a.attnum)) as pred
                from pg_constraint k
                join pg_class c on c.oid = k.conrelid and c.relnamespace = 'public'::regnamespace
                join pg_class p on p.oid = k.confrelid and p.relnamespace = 'public'::regnamespace
                cross join lateral unnest(k.conkey, k.confkey) u(ck, fk)
                join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.ck
                join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = u.fk
               where k.contype = 'f' and (cardinality(k.conkey) = 1 or a.attname <> 'org_id')
                 and p.relname = any (v_done) and c.relname <> all (v_done)
                 and c.relkind in ('r', 'p') and c.relrowsecurity
                 and has_any_column_privilege('authenticated', c.oid, 'SELECT')  -- a table granted per column counts too
               group by c.relname, k.oid, p.relname) x
       group by x.tbl
    loop
      execute format('create policy opm_no_overhead on public.%I as restrictive for select to authenticated using '
                     '((select public.actor_built_in_role()) is distinct from %L or (%s))', r.tbl, 'operational_manager', r.pred);
      v_layer := v_layer || r.tbl::text;
    end loop;
    exit when cardinality(v_layer) = 0;
    v_done := v_done || v_layer;
  end loop;
end $$;
-- A withholding slip is the parent of the bills it covers, so the sweep does not reach it: it reads only when every bill under it
-- reads (its totals include each bill's share). invoice_count is the slip's bill count, held by its integrity trigger.
create policy opm_no_overhead on public.vendor_withholding_slips as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'                -- mut:opm_slip
         or vendor_withholding_slips.invoice_count = (select count(*) from public.vendor_withholding_slip_bills b
                                                       where b.slip_id = vendor_withholding_slips.id));

-- mut:opm_writes — writes on projects the Operational Manager does not manage: none (read-only), whatever the access level allows.
create policy opm_writes_managed_update on public.projects as restrictive for update to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_project(projects.id, null));
-- No rule for deleting a project (Admin only already) or adding a budget version (no signed-in insert grant).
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
           has_any_column_privilege('authenticated', c.oid, 'INSERT') as ins, has_any_column_privilege('authenticated', c.oid, 'UPDATE') as upd,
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

-- mut:opm_write_guard — every write path, the definer step functions included (payment, order, bill, bill and receipt match,
-- supplier, approval, receiving, subcontract lines and acceptances): an Operational Manager changes no procurement they cannot
-- read, nor any row that reaches one through any chain of keys. Table rules do not bind a definer function, so the rule is a
-- trigger on the procurement and on every table below it. The chain is followed at write time, as the table's owner reads it.
-- True when the row, through any key to a guarded table, reaches a procurement the Operational Manager may not read.
-- Each table is visited once per walk (two tables key to each other: bill and certificate, task and tool report, stock document
-- and transfer); a walk deeper than any chain in the catalogue (6 keys today) refuses rather than allows.
create function public.opm_row_reaches_hidden(p_rel regclass, p_row jsonb, p_seen regclass[] default '{}') returns boolean
  language plpgsql stable set search_path = public, pg_temp as $$
declare k record; v_parent jsonb;
begin
  if p_row is null then return false; end if;
  if cardinality(p_seen) >= 8 then return true; end if;                                          -- mut:opm_depth_closed
  if p_rel = 'public.procurements'::regclass then
    return not public.actor_sees_spend((p_row ->> 'project_id')::uuid, (p_row ->> 'requested_by_id')::uuid);
  end if;
  for k in
    select c.confrelid::regclass as parent, bool_or(p_row ->> a.attname is null) as has_null,
           string_agg(format('z.%I = ($1 ->> %L)::%s', pa.attname, a.attname, format_type(pa.atttypid, pa.atttypmod)), ' and ') as pred
      from pg_constraint c
      cross join lateral unnest(c.conkey, c.confkey) u(ck, fk)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = u.ck
      join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = u.fk
     where c.conrelid = p_rel and c.contype = 'f' and c.confrelid <> p_rel::oid
       and c.confrelid::regclass <> all (p_seen)
       and exists (select 1 from pg_trigger t where t.tgrelid = c.confrelid and t.tgfoid = 'public.opm_spend_write_guard()'::regprocedure)
     group by c.oid, c.confrelid
  loop
    continue when k.has_null;
    execute format('select to_jsonb(z) from %s z where %s', k.parent, k.pred) into v_parent using p_row;
    if public.opm_row_reaches_hidden(k.parent, v_parent, p_seen || p_rel) then return true; end if;
  end loop;
  return false;
end $$;
create function public.opm_spend_write_guard() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
-- The person's job role is read once per transaction and kept in a transaction-local setting keyed by their id (the id changes
-- when a transaction acts for several people), so a bulk write by anyone else pays no profile read per row.
declare v_uid text := auth.uid()::text; v_seen text := current_setting('pmo.opm_actor', true);
begin
  if v_uid is null or v_seen = v_uid || 'f' then return coalesce(new, old); end if;            -- mut:opm_fast_path
  if v_seen is distinct from v_uid || 't' then
    v_seen := v_uid || case when public.actor_built_in_role() = 'operational_manager' then 't' else 'f' end;
    perform set_config('pmo.opm_actor', v_seen, true);
    if v_seen = v_uid || 'f' then return coalesce(new, old); end if;
  end if;
  if (tg_op <> 'INSERT' and public.opm_row_reaches_hidden(tg_relid::regclass, to_jsonb(old)))
     or (tg_op <> 'DELETE' and public.opm_row_reaches_hidden(tg_relid::regclass, to_jsonb(new))) then
    raise exception 'OPM_OVERHEAD: this purchase is not tied to a project' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.opm_spend_write_guard(), public.opm_row_reaches_hidden(regclass, jsonb, regclass[]) from public, anon, authenticated;
-- every table that reaches a procurement through a chain of keys, the procurement included
do $$
declare r record;
begin
  for r in
    with recursive below(oid) as (
      select 'public.procurements'::regclass::oid
      union
      select k.conrelid from pg_constraint k join below b on k.confrelid = b.oid
       where k.contype = 'f' and k.conrelid <> b.oid)
    select c.relname from below b join pg_class c on c.oid = b.oid
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  loop
    execute format('create trigger zz_opm_spend_guard before insert or update or delete on public.%I for each row execute function public.opm_spend_write_guard()', r.relname);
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

-- The goods-receiving reads run as their owner, so table rules do not reach them: each carries the spending rule itself.
-- 2220_order_receiving.sql body, one added condition.
create or replace function public.list_receiving_orders() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light(); perform public.assert_is_active_member();
  if not public.order_receiving_purchaser() and not public.actor_holds_job_role('storekeeper') and not exists
    (select 1 from public.stock_warehouse_keepers k where k.org_id=public.auth_org_id() and k.user_id=auth.uid()) then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',po.id,'number',coalesce(po.po_number,p.po_number,p.title)) order by po.created_at desc),'[]')
    from public.purchase_orders po join public.procurements p on p.id=po.procurement_id
    where po.org_id=public.auth_org_id() and po.status in ('Issued','Acknowledged') and po.erp_docstatus is null
      and p.status::text in ('Ordered','Received','Vendor Invoiced','Paid') and not p.is_subcontract and not p.record_only
      and exists(select 1 from public.order_receiving_settings s where s.org_id=po.org_id and s.enabled)
      and public.actor_sees_spend(p.project_id, p.requested_by_id));                                   -- mut:opm_recv_list
end $$;

-- 2678_order_receiving_read_quality.sql body, one added refusal.
create or replace function public.read_order_receiving(p_po uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_po public.purchase_orders; v_purchaser boolean; v_lines jsonb; v_requests jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into v_po from public.purchase_orders where id = p_po and org_id = v_org;
  if not found then raise exception 'RGO_ORDER_MISSING: Order not found.' using errcode = 'P0002'; end if;
  if not public.actor_sees_procurement(v_po.procurement_id) then                                     -- mut:opm_recv_read
    raise exception 'RGO_ORDER_MISSING: Order not found.' using errcode = 'P0002';
  end if;
  if not exists(select 1 from public.order_receiving_settings where org_id=v_org and enabled) then return null; end if;
  v_purchaser := public.order_receiving_purchaser();
  if not v_purchaser and not public.actor_holds_job_role('storekeeper') and not exists
    (select 1 from public.stock_warehouse_keepers k where k.org_id=v_org and k.user_id=auth.uid()) then
    raise exception 'RGO_READ_ROLE: Receiving is for warehouse keepers and purchasing users.' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'stock_item_id',m.stock_item_id,'stock_name',s.name,'unit',u.code,'needs_quality_check',coalesce(s.needs_quality_check,false))
    || case when v_purchaser then jsonb_build_object('ordered',i.quantity::text,'received',coalesce(rc.q,0)::text,
       'outstanding',greatest(i.quantity-coalesce(rc.q,0),0)::text,
       'status',case when coalesce(rc.q,0)=0 then 'not_received' when rc.q<i.quantity then 'partly_received' else 'fully_received' end) else '{}'::jsonb end order by i.id),'[]') into v_lines
    from public.procurement_items i left join public.order_stock_mappings m on m.item_id=i.id
    left join public.stock_items s on s.id=m.stock_item_id left join public.stock_units u on u.id=s.unit_id
    left join lateral (select sum(rl.quantity) q from public.procurement_receipt_lines rl join public.procurement_receipts r on r.id=rl.receipt_id
      left join public.order_receiving_requests req on req.receipt_id=r.id left join public.order_receiving_reversals rev on rev.request_id=req.id
      where rl.item_id=i.id and coalesce(r.erp_docstatus,1)<>2 and r.erp_cancelled_at is null and rev.request_id is null) rc on true
    where i.procurement_id=v_po.procurement_id and i.org_id=v_org;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'receiver_id',r.receiver_id,'warehouse_id',r.warehouse_id,'date',r.receipt_date,
    'lines',r.counted_lines,'approved',public.order_receiving_approval_current(r.id),'document_id',r.stock_document_id,'reversed',rev.request_id is not null)
    order by r.created_at),'[]') into v_requests from public.order_receiving_requests r
    left join public.order_receiving_reversals rev on rev.request_id=r.id
    where r.po_id=p_po and r.org_id=v_org and (v_purchaser or r.receiver_id=auth.uid());
  return jsonb_build_object('purchaser',v_purchaser,'lines',v_lines,'requests',v_requests);
end $$;

-- 2795_waiting_decisions_set_based.sql body, one added condition each on the certificate and order receiving rows.
create or replace function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo)
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at
    from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and public.actor_sees_spend(p.project_id, p.requested_by_id)                                       -- mut:opm_recv_wait
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as waiting(kind, record_id, project_id, title, created_at)
   order by waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;
end; $$;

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
