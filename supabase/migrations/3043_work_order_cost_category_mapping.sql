-- 3043_work_order_cost_category_mapping.sql — MP3.12: an Admin maps the organisation's cost types to its cost
-- categories (3039), and a work order's direct actual cost rolls up per category.
-- Owner rulings of 21 Dec 2026: 6 "mapping changes are effective-dated; past costs keep the category they had",
-- 7 "whole work order only", 9 "costs with no category show as Uncategorised with their amount; plan not yet split is
-- Unallocated; never zero, never split by percentage".
--
-- A cost type is what a cost record already says about itself. It is never the source of the record:
--   • a budget category (the fixed budget_category list) on the purchase behind a paid bill or a paid balance, on an
--     expense claim, or on the hire-rate setting of an equipment usage entry;
--   • a labour class (labour_cost_classes) on a priced timesheet line or attendance day.
-- A record that names neither stays Uncategorised. Nothing is inferred from the source, the discipline, the vendor or the
-- reference.
--
-- The map. One row per cost type and start date: from that date the cost type belongs to that category (or to none).
-- The first mapping of a cost type applies from the start ('-infinity'), because no cost had a category before it.
-- Every later change starts today or later, in the organisation's time zone, so a cost already dated keeps its category.
-- A change dated after today may be replaced before it starts. A started row (dated today or earlier) never changes: a
-- later change to it becomes a new row from tomorrow. Only an active Admin
-- writes, through set_work_order_cost_category_map; members read their own organisation's rows.
--
-- The rollup. work_order_cost_category_rollup(work order) returns one work order's direct cost per category in the
-- work order's currency, with its category plan portions (3040), the Uncategorised actual and the Unallocated plan.
-- It reads the costs through work_order_cost_amounts, so the caller's role, project and masking gates are those of
-- the cost read: a caller who may not read the cost is refused by it, and a Project Manager's aggregated labour (no
-- record, no date) stays Uncategorised. Every counted cost is counted once: in one category, or Uncategorised.
-- Rollback: supabase/migrations/rollback/3043_work_order_cost_category_mapping_down.sql
-- Proven by supabase/tests/3043_work_order_cost_category_mapping.test.sql.

create table public.work_order_cost_category_maps (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001')
                     references public.organizations(id) on delete cascade,
  budget_category  public.budget_category,
  labour_class_id  uuid references public.labour_cost_classes(id),
  category_id      uuid references public.work_order_cost_categories(id),
  effective_from   date not null,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint work_order_cost_category_maps_one_cost_type check (num_nonnulls(budget_category, labour_class_id) = 1)
);

-- One row per cost type and start date.
create unique index work_order_cost_category_maps_budget_from
  on public.work_order_cost_category_maps (org_id, budget_category, effective_from) where budget_category is not null;
create unique index work_order_cost_category_maps_class_from
  on public.work_order_cost_category_maps (org_id, labour_class_id, effective_from) where labour_class_id is not null;

create trigger work_order_cost_category_maps_stamp_org_id before insert on public.work_order_cost_category_maps
  for each row execute function public.stamp_org_id();

alter table public.work_order_cost_category_maps enable row level security;
alter table public.work_order_cost_category_maps force row level security;

create policy work_order_cost_category_maps_select on public.work_order_cost_category_maps for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
create policy light_account_deny_select on public.work_order_cost_category_maps as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);

revoke all on public.work_order_cost_category_maps from public, anon, authenticated;
grant select on public.work_order_cost_category_maps to authenticated;
grant all on public.work_order_cost_category_maps to service_role;

-- Map one cost type to a category (or to none, p_category_id null) from a start date. Admin only; the organisation
-- always comes from the caller. p_effective_from null means: from the start for the first mapping, else today.
create function public.set_work_order_cost_category_map(
  p_budget_category text, p_labour_class_id uuid, p_category_id uuid, p_effective_from date default null
)
returns public.work_order_cost_category_maps
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_type public.budget_category;
  v_today date;
  v_from date;
  v_mapped boolean;
  v_row public.work_order_cost_category_maps%rowtype;
  v_in_force uuid;
  v_in_force_found boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or v_uid is null or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin can map cost types to cost categories' using errcode = '42501';
  end if;
  if (nullif(btrim(coalesce(p_budget_category, '')), '') is null) = (p_labour_class_id is null) then
    raise exception 'name one cost type: a budget category or a labour class' using errcode = '22023';
  end if;
  if p_labour_class_id is null then
    if btrim(p_budget_category) not in (select unnest(enum_range(null::public.budget_category))::text) then
      raise exception 'unknown budget category' using errcode = '22023';
    end if;
    v_type := btrim(p_budget_category)::public.budget_category;
  elsif not exists (select 1 from public.labour_cost_classes c where c.id = p_labour_class_id and c.org_id = v_org) then
    raise exception 'labour class not found' using errcode = 'P0002';
  end if;
  if p_category_id is not null and not exists (
       select 1 from public.work_order_cost_categories c
        where c.id = p_category_id and c.org_id = v_org and c.archived_at is null) then
    raise exception 'WOCC_MAP_CATEGORY: choose a live cost category of your organisation' using errcode = '23514';
  end if;

  -- One writer per cost type at a time.
  perform pg_advisory_xact_lock(hashtextextended(
    'work_order_cost_category_map:' || v_org::text || ':' || coalesce(v_type::text, p_labour_class_id::text), 0));
  v_today := public.org_today(v_org);
  select exists (select 1 from public.work_order_cost_category_maps m
                  where m.org_id = v_org and m.budget_category is not distinct from v_type
                    and m.labour_class_id is not distinct from p_labour_class_id)
    into v_mapped;
  v_from := coalesce(p_effective_from, case when v_mapped then v_today else '-infinity'::date end);
  -- Ruling 6: a change never reaches a cost already dated before today. Only the first mapping reaches back.
  if v_from < v_today and not (v_from = '-infinity'::date and not v_mapped) then
    raise exception 'WOCC_MAP_PAST: a mapping change starts today or later; past costs keep their category' using errcode = '22023';
  end if;

  select * into v_row from public.work_order_cost_category_maps m
   where m.org_id = v_org and m.budget_category is not distinct from v_type
     and m.labour_class_id is not distinct from p_labour_class_id and m.effective_from = v_from
   for update;
  -- A row that has started (dated today or earlier) never changes: costs dated today keep the category it gave them.
  -- The change becomes a new row from tomorrow, which may itself be replaced until it starts.
  if found and v_row.effective_from <= v_today then
    v_from := v_today + 1;
    select * into v_row from public.work_order_cost_category_maps m
     where m.org_id = v_org and m.budget_category is not distinct from v_type
       and m.labour_class_id is not distinct from p_labour_class_id and m.effective_from = v_from
     for update;
  end if;
  if found then
    if v_row.category_id is not distinct from p_category_id then
      return v_row;
    end if;
    update public.work_order_cost_category_maps
       set category_id = p_category_id, created_by = v_uid, updated_at = now()
     where id = v_row.id
     returning * into v_row;
  else
    select m.category_id, true into v_in_force, v_in_force_found from public.work_order_cost_category_maps m
     where m.org_id = v_org and m.budget_category is not distinct from v_type
       and m.labour_class_id is not distinct from p_labour_class_id and m.effective_from < v_from
     order by m.effective_from desc limit 1;
    if coalesce(v_in_force_found, false) and v_in_force is not distinct from p_category_id then
      -- Already in force from an earlier date: nothing changes.
      select * into v_row from public.work_order_cost_category_maps m
       where m.org_id = v_org and m.budget_category is not distinct from v_type
         and m.labour_class_id is not distinct from p_labour_class_id and m.effective_from < v_from
       order by m.effective_from desc limit 1;
      return v_row;
    end if;
    insert into public.work_order_cost_category_maps (org_id, budget_category, labour_class_id, category_id, effective_from, created_by)
      values (v_org, v_type, p_labour_class_id, p_category_id, v_from, v_uid)
      returning * into v_row;
  end if;
  perform public.log_audit('work_order_cost_category_map.set', v_org, v_uid, v_row.id,
    jsonb_build_object('budget_category', v_row.budget_category, 'labour_class_id', v_row.labour_class_id,
                       'category_id', v_row.category_id, 'effective_from', v_row.effective_from));
  return v_row;
end $$;
revoke all on function public.set_work_order_cost_category_map(text, uuid, uuid, date) from public, anon;
grant execute on function public.set_work_order_cost_category_map(text, uuid, uuid, date) to authenticated;

-- One work order's direct cost per cost category (ruling 7: the whole work order, no section).
--   categories     every category with a plan portion or a cost: plan (portion or null) and actual (null when a cost
--                  in it has no readable amount; 0.00 when a planned category has no cost yet)
--   uncategorised  {actual} when a counted cost has no category, else null: never a zero row (ruling 9)
--   unallocated    {plan} the whole-order direct budget less its portions when that is not zero, else null (ruling 9)
--   lines          the category of each costed record, for the drill-down: {source, record_id, category_id}
create function public.work_order_cost_category_rollup(p_work_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_project uuid;
  v_currency text;
  v_result jsonb;
begin
  perform public.assert_not_light();
  select w.project_id, w.currency into v_project, v_currency
    from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if v_project is null then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  -- The readers of work-order money: Admin, Executive, Finance and Project Manager, and an Engineer with the job role
  -- only on a work order they work on (2822). The plan figures below are read for this work order alone.
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager')
         and not public.actor_engineer_works_on(p_work_order_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- The cost read is the gate: it refuses every caller who may not read this project's work-order money, and returns
  -- only the rows (and the masking) this caller may see. The same rows as the work order's direct cost: counted or
  -- unresolved, in the work order's currency.
  with costs as materialized (
    select c.source, c.record_id, c.occurred_on, c.amount, c.labour_class_id
      from public.work_order_cost_amounts(v_project) c
     where c.work_order_id = p_work_order_id and c.reason in ('counted', 'unresolved-direct')
       and c.currency is not distinct from v_currency
  ), hire as materialized (
    select s.asset_id, s.rate_unit, s.window_from, s.window_to, s.charge_category
      from public.equipment_settings_effective(v_org, null) s
     where s.basis = 'hire_rate'
  ), typed as (
    select c.*,
      case c.source
        when 'vendor_bill' then (select p.budget_category from public.procurement_invoices i
                                   join public.procurements p on p.id = i.procurement_id and p.org_id = v_org
                                  where i.id = c.record_id and i.org_id = v_org)
        when 'purchase_balance' then (select p.budget_category from public.procurements p
                                       where p.id = c.record_id and p.org_id = v_org)
        when 'expense_claim' then (select x.budget_category from public.expense_claims x
                                    where x.id = c.record_id and x.org_id = v_org)
        when 'equipment_usage' then (select case when count(*) > 0 and count(*) = count(h.charge_category)
                                                   and count(distinct h.charge_category) = 1
                                                 then min(h.charge_category::text)::public.budget_category end
                                       from public.equipment_usage_entries e
                                       join hire h on h.asset_id = e.asset_id and e.unit = h.rate_unit
                                                  and e.work_date between h.window_from and h.window_to
                                      where e.id = c.record_id and e.org_id = v_org)
      end as budget_category,
      case when c.source in ('timesheet_entry', 'attendance_day', 'headcount_day') and c.record_id is not null
           then c.labour_class_id end as class_id,
      -- A paid balance carries no date of its own: the purchase's date in the organisation's time zone.
      coalesce(c.occurred_on, case when c.source = 'purchase_balance' then
        (select public.org_date(v_org, p.created_at) from public.procurements p where p.id = c.record_id and p.org_id = v_org) end) as on_date
      from costs c
  ), classified as (
    select t.source, t.record_id, t.amount,
      case when t.on_date is null or (t.budget_category is null and t.class_id is null) then null else (
        select m.category_id from public.work_order_cost_category_maps m
         where m.org_id = v_org and m.effective_from <= t.on_date
           and m.budget_category is not distinct from t.budget_category
           and m.labour_class_id is not distinct from t.class_id
         order by m.effective_from desc limit 1) end as category_id
      from typed t
  ), plan_rows as (
    select l.category_id, l.value from public.work_order_plan_lines l
     where l.org_id = v_org and l.work_order_id = p_work_order_id and l.kind = 'direct_budget'
       and l.section_id is null and l.discipline_id is null
  ), figures as (
    select (select p.value from plan_rows p where p.category_id is null) as total,
           (select sum(p.value) from plan_rows p where p.category_id is not null) as portions
  ), cats as (
    select category_id from classified where category_id is not null
    union
    select category_id from plan_rows where category_id is not null
  )
  select jsonb_build_object(
    'work_order_id', p_work_order_id,
    'currency', v_currency,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'code', k.code, 'name', k.name, 'archived', k.archived_at is not null,
        'plan', (select round(p.value, 2)::text from plan_rows p where p.category_id = k.id),
        'actual', case when exists (select 1 from classified x where x.category_id = k.id and x.amount is null) then null
                       else round(coalesce((select sum(x.amount::numeric) from classified x where x.category_id = k.id), 0), 2)::text end
      ) order by lower(k.name), k.code, k.id)
        from cats join public.work_order_cost_categories k on k.id = cats.category_id and k.org_id = v_org), '[]'::jsonb),
    'uncategorised', case when exists (select 1 from classified x where x.category_id is null) then jsonb_build_object(
        'actual', case when exists (select 1 from classified x where x.category_id is null and x.amount is null) then null
                       else round((select sum(x.amount::numeric) from classified x where x.category_id is null), 2)::text end) end,
    'unallocated', (select case when f.total is not null and f.total - coalesce(f.portions, 0) <> 0
                                then jsonb_build_object('plan', round(f.total - coalesce(f.portions, 0), 2)::text) end from figures f),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'record_id', x.record_id, 'category_id', x.category_id)
                                        order by x.source, x.record_id)
                         from classified x where x.record_id is not null and x.category_id is not null), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
revoke all on function public.work_order_cost_category_rollup(uuid) from public, anon;
grant execute on function public.work_order_cost_category_rollup(uuid) to authenticated;
