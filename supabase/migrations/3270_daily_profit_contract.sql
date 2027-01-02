-- 3270_daily_profit_contract.sql — the contract of the daily profit epic: the row type of a cost, the nine tables and the helpers
-- with their real bodies. 3271 adds every other function of the epic with its final signature.
--
-- Daily profit is the validated revenue of a day minus the project cost of that day. It is a management figure. It posts nothing.
--
-- Tables. Each is locked at creation: row security enabled and forced, every right revoked from the client roles, one restrictive
-- policy against a light account and no permissive policy. Every read goes through a definer function that applies the select rule
-- of the record it reads. Every write goes through a definer function that names its right.
--   equipment_monthly_costs   the monthly cost of a machine the organisation owns, by start date (REQ-05)
--   people_home_projects      the project that carries a person on a day without a field record, by start date (REQ-07, REQ-08)
--   equipment_home_projects   the same for a machine
--   daily_profit_settings     one row per organisation: fuel method, fuel items, ledger accounts shown apart
--   fuel_prices               the price per litre, by start date (REQ-24)
--   daily_cost_groups         an organisation's own name and mark of a cost group (REQ-38). No row means the start value
--   daily_profit_seals        what a past day showed at the last settle run (REQ-27)
--   daily_profit_changes      each detected change of a past day (REQ-27). No person, no rate and no record id
--   dp_bill_covers            the machine and the days that a rent or fuel bill covers (REQ-26)
-- The working calendar has no table here: it stays in org_revenue_plan_settings and org_non_working_dates.
--
-- Refusals of the epic. The message starts with the code and holds no amount and no name.
--   DP_NOT_OWNED 23514      a monthly cost for a machine that is rented
--   DP_VENDOR_WORKER 23514  a home project for a person of kind vendor
--   DP_BAD_AMOUNT 23514     an amount that is not above 0 and below 1e12, or has more than 2 decimals (price per litre: 4)
--   DP_BAD_DATE 23514       a date that is missing or outside 2000-01-01 to 2100-12-31
--   DP_NOT_FOUND P0002      an id or code that does not exist in the organisation of the caller
--   DP_PERIOD 22023         from is after to, or the period has more than 366 days
--   DP_ROLE 42501           the caller has no right
--   DP_STALE 40001          the row changed since the caller read it
--
-- Test: supabase/tests/3270_daily_profit_contract.test.sql. Rollback: rollback/3270_daily_profit_contract_down.sql.

-- ── the row that every cost function returns ────────────────────────────────────────────────────────
-- It never names a person. Each amount has 2 decimals, in the currency of the organisation.
create type public.dp_cost_row as (
  project_id      uuid,
  work_date       date,      -- null only on a row with failed = true: the whole range failed
  group_key       text,      -- people_monthly, machines_monthly, people_day_hour, machines_day_hour, subcontractors, fuel, materials, expenses
  amount          numeric,   -- the counted part only
  unused_amount   numeric,   -- the part of amount without a field record that day. 0 outside the two monthly groups
  estimate_amount numeric,   -- the part of amount that waits for its bill. 0 when none
  pending_amount  numeric,   -- estimated cost of records that wait for approval. Not inside amount
  missing_count   integer,   -- records without a rate or a price that day
  foreign_count   integer,   -- records in another currency, left out of amount
  foreign_amounts jsonb,     -- {"USD": 1200.00}: the amounts left out, by currency
  record_count    integer,
  hours           numeric,
  failed          boolean
);
comment on type public.dp_cost_row is 'One project, day and cost group of the daily cost. Every dp_cost_* function returns it. It names no person.';

-- ── a row and its parents belong to one organisation ────────────────────────────────────────────────
-- people, equipment_assets, projects and procurement_invoices have no unique key on (id, org_id), so a foreign key alone does not bind
-- the organisation. The trigger name sorts after the org_id stamp, so it reads the final org_id.
create function public.dp_assert_same_org() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb := to_jsonb(new);
begin
  if (r ->> 'asset_id' is not null and not exists (select 1 from public.equipment_assets x where x.id = (r ->> 'asset_id')::uuid and x.org_id = new.org_id))
     or (r ->> 'worker_id' is not null and not exists (select 1 from public.people x where x.id = (r ->> 'worker_id')::uuid and x.org_id = new.org_id))
     or (r ->> 'project_id' is not null and not exists (select 1 from public.projects x where x.id = (r ->> 'project_id')::uuid and x.org_id = new.org_id))
     or (r ->> 'invoice_id' is not null and not exists (select 1 from public.procurement_invoices x where x.id = (r ->> 'invoice_id')::uuid and x.org_id = new.org_id)) then  -- mut:dp_same_org
    raise exception 'DP_NOT_FOUND: a record this row names does not exist in the organisation' using errcode = 'P0002';
  end if;
  return new;
end $$;
revoke all on function public.dp_assert_same_org() from public, anon, authenticated;

-- ── the tables ──────────────────────────────────────────────────────────────────────────────────────
create table public.equipment_monthly_costs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade
                default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  asset_id    uuid not null references public.equipment_assets(id) on delete restrict,
  starts_on   date not null check (starts_on between date '2000-01-01' and date '2100-12-31'),
  ends_on     date check (ends_on >= starts_on and ends_on <= date '2100-12-31'),           -- null: open
  amount      numeric(14,2) not null check (amount > 0 and amount < 1e12),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);
create unique index equipment_monthly_costs_one_start on public.equipment_monthly_costs (asset_id, starts_on) where archived_at is null;
create index equipment_monthly_costs_asset_idx on public.equipment_monthly_costs (org_id, asset_id, starts_on);

-- The home project on a day is the row with the latest starts_on at or before that day. A row without a project ends it.
create table public.people_home_projects (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade
               default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  worker_id  uuid not null references public.people(id) on delete restrict,
  project_id uuid references public.projects(id) on delete restrict,
  starts_on  date not null check (starts_on between date '2000-01-01' and date '2100-12-31'),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (worker_id, starts_on)
);
create index people_home_projects_org_idx on public.people_home_projects (org_id, worker_id, starts_on);
create index people_home_projects_project_idx on public.people_home_projects (project_id) where project_id is not null;

create table public.equipment_home_projects (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade
               default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  asset_id   uuid not null references public.equipment_assets(id) on delete restrict,
  project_id uuid references public.projects(id) on delete restrict,
  starts_on  date not null check (starts_on between date '2000-01-01' and date '2100-12-31'),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (asset_id, starts_on)
);
create index equipment_home_projects_org_idx on public.equipment_home_projects (org_id, asset_id, starts_on);
create index equipment_home_projects_project_idx on public.equipment_home_projects (project_id) where project_id is not null;

-- The hours of a record in days stay in organizations.equipment_working_hours (set_equipment_working_hours), so no column repeats them.
create table public.daily_profit_settings (
  org_id            uuid primary key references public.organizations(id) on delete cascade
                      default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  fuel_method       text not null default 'stock' check (fuel_method in ('stock', 'price')),
  fuel_item_ids     uuid[] not null default '{}' check (array_position(fuel_item_ids, null) is null),
  erp_only_accounts text[] not null default '{}' check (array_position(erp_only_accounts, null) is null),
  updated_by        uuid references public.profiles(id),
  updated_at        timestamptz not null default now()
);

-- One price for the organisation. The price on a day is the live row with the latest starts_on at or before it.
create table public.fuel_prices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade
                    default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  starts_on       date not null check (starts_on between date '2000-01-01' and date '2100-12-31'),
  price_per_litre numeric(14,4) not null check (price_per_litre > 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  archived_at     timestamptz
);
create unique index fuel_prices_one_start on public.fuel_prices (org_id, starts_on) where archived_at is null;

-- The mark sets only the column in which a cost shows. It changes no amount, no day and no profit.
create table public.daily_cost_groups (
  org_id     uuid not null references public.organizations(id) on delete cascade
               default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  group_key  text not null check (group_key in ('people_monthly', 'machines_monthly', 'people_day_hour', 'machines_day_hour',
                                                'subcontractors', 'fuel', 'materials', 'expenses')),
  name       text check (char_length(btrim(name)) between 1 and 60),                         -- null: the name of the app
  mark       text not null check (mark in ('fixed', 'variable')),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (org_id, group_key)
);

-- Written only by daily_profit_settle, which states org_id. A day that showed no profit is sealed and never logged.
create table public.daily_profit_seals (
  org_id       uuid not null references public.organizations(id) on delete cascade,
  project_id   uuid not null references public.projects(id) on delete cascade,
  work_date    date not null,
  revenue      numeric,
  fixed        numeric,
  variable     numeric,
  profit       numeric,
  profit_shown boolean not null,
  complete     boolean not null,
  groups       jsonb not null default '{}' check (jsonb_typeof(groups) = 'object'),          -- {"<group key>": {"amount": n, "estimate": n}}
  sealed_at    timestamptz not null default now(),
  primary key (project_id, work_date),
  check (profit_shown = (profit is not null))
);
create index daily_profit_seals_org_idx on public.daily_profit_seals (org_id, work_date);

create table public.daily_profit_changes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  work_date  date not null,
  settled_at timestamptz not null default now(),
  old_profit numeric,
  new_profit numeric,
  causes     text[] not null check (cardinality(causes) > 0 and causes <@ array['bill', 'record', 'revenue', 'setup']),
  groups     jsonb not null default '[]' check (jsonb_typeof(groups) = 'array')              -- [{"key": "<group key>", "old": n, "new": n}]
);
create index daily_profit_changes_project_idx on public.daily_profit_changes (org_id, project_id, work_date);

create table public.dp_bill_covers (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade
               default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001'),
  invoice_id uuid not null references public.procurement_invoices(id) on delete cascade,
  group_key  text not null check (group_key in ('machines_monthly', 'machines_day_hour', 'fuel')),
  asset_id   uuid references public.equipment_assets(id) on delete restrict,
  cover_from date not null check (cover_from between date '2000-01-01' and date '2100-12-31'),
  cover_to   date not null check (cover_to <= date '2100-12-31'),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (cover_to >= cover_from),
  check ((group_key = 'fuel') = (asset_id is null))
);
create unique index dp_bill_covers_once on public.dp_bill_covers
  (invoice_id, group_key, coalesce(asset_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index dp_bill_covers_days_idx on public.dp_bill_covers (org_id, group_key, cover_from, cover_to);
create index dp_bill_covers_asset_idx on public.dp_bill_covers (asset_id) where asset_id is not null;
-- a bill belongs to a purchase, so its covers carry the write guard of every table below a purchase (2952)
create trigger zz_opm_spend_guard before insert or update or delete on public.dp_bill_covers for each row execute function public.opm_spend_write_guard();

do $$
declare t text;
begin
  foreach t in array array['equipment_monthly_costs', 'people_home_projects', 'equipment_home_projects', 'daily_profit_settings', 'fuel_prices',
                           'daily_cost_groups', 'daily_profit_seals', 'daily_profit_changes', 'dp_bill_covers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('revoke all on public.%I from service_role', t);
    -- the nightly record alone writes the two history tables, with the rights of its owner (3298)
    execute format('grant %s on public.%I to service_role', case when t in ('daily_profit_seals', 'daily_profit_changes') then 'select' else 'all' end, t);
    execute format('create policy light_account_deny_select on public.%I as restrictive for select to authenticated using ((select public.actor_is_light()) is not true)', t);
    if t not in ('daily_profit_seals', 'daily_profit_changes') then
      execute format('create trigger %I before insert on public.%I for each row execute function public.stamp_org_id()', t || '_stamp_org_id', t);
    end if;
    if t in ('equipment_monthly_costs', 'people_home_projects', 'equipment_home_projects', 'dp_bill_covers') then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.dp_assert_same_org()', t || '_within_org', t);
    end if;
  end loop;
end $$;

-- ── who may ─────────────────────────────────────────────────────────────────────────────────────────
-- Asked inside definer functions. No client calls them: the page answer carries payAccess.

-- The pay right: the same people who read labour_cost_rates (1250).
create function public.daily_profit_sees_pay() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.is_active_member()) and (select public.auth_role()) in ('Admin', 'Finance', 'Executive'), false)  -- mut:dp_pay
$$;
comment on function public.daily_profit_sees_pay() is 'True for a caller who may see pay. Without it a daily profit answer holds people cost only as a total per project and day.';

-- The reader of one project: the daily revenue right, while prices are shown to the caller.
create function public.dp_may_read(p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.dsr_may_see_daily_revenue(p_project) and (select public.actor_shown_prices()), false)  -- mut:dp_read_prices
$$;
comment on function public.dp_may_read(uuid) is 'True for a caller who reads the daily profit of this project. Ask it once for each project, never once for each row.';

-- A home project decides which project carries the cost of a named person, so a Project Manager, who may not see pay, does not set it.
create function public.dp_may_write_people_home() returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.is_active_member()) and ((select public.auth_role()) in ('Admin', 'Finance')   -- mut:dp_home_pm
                  or public.actor_holds_job_role('hr_officer')), false)
$$;
comment on function public.dp_may_write_people_home() is 'Home project of a person: Admin, Finance and the HR Officer. The save and both people import functions ask it.';

-- Who states the days a bill covers: the people who may record that bill, by the rule of create_procurement_invoice (2953).
create function public.dp_may_record_bill(p_procurement uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.is_active_member()) and exists (
    select 1 from public.procurements x
     where x.id = p_procurement and x.org_id = (select public.auth_org_id())
       and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or ((select public.actor_bill_job_role()) = 'equipment_officer' and public.actor_bill_purchase_scope(x.id) and (select public.actor_shown_prices()))
            or ((select public.actor_holds_job_role('project_administrator')) and (select public.actor_shown_prices()) and x.approved_by_id is not null))), false)
$$;
comment on function public.dp_may_record_bill(uuid) is 'True for a caller who may record a bill of this purchase, and so may state the days that the bill covers.';

-- ── the two split helpers ───────────────────────────────────────────────────────────────────────────
-- Splits p_amount over the weights. Each part is round(p_amount * w / sum(w), 2). The remainder goes to the part with the largest weight,
-- and a tie goes to the first of them, so the parts always add up to p_amount. No weight above 0 gives null.
create function public.dp_split_amount(p_amount numeric, p_weights numeric[]) returns numeric[]
  language sql immutable set search_path = public, pg_temp as $$
  with w as (select u.i, coalesce(u.w, 0) as w from unnest(p_weights) with ordinality u(w, i)),
  t as (select sum(w.w) as total, (array_agg(w.i order by w.w desc, w.i))[1] as largest from w),
  parts as (select w.i, round(p_amount * w.w / t.total, 2) as part, w.i = t.largest as takes_rest from w cross join t where t.total > 0)
  select array_agg(p.part + case when p.takes_rest then p_amount - (select sum(q.part) from parts q) else 0 end order by p.i) from parts p  -- mut:dp_split_rest
$$;
comment on function public.dp_split_amount(numeric, numeric[]) is 'Splits an amount over weights. The parts add up to the amount.';

-- The daily part of a monthly amount. p_working_days counts the working days of the whole calendar month. The last working day carries the
-- remainder when one amount covers the whole month, so the parts add up to p_monthly. A month without a working day gives 0.
create function public.dp_month_part(p_monthly numeric, p_working_days integer, p_is_last boolean, p_whole_month boolean) returns numeric
  language sql immutable set search_path = public, pg_temp as $$
  select case when coalesce(p_working_days, 0) <= 0 then 0
              when p_is_last and p_whole_month then p_monthly - round(p_monthly / p_working_days, 2) * (p_working_days - 1)  -- mut:dp_month_rest
              else round(p_monthly / p_working_days, 2) end
$$;
comment on function public.dp_month_part(numeric, integer, boolean, boolean) is 'The daily part of a monthly amount. The parts of a whole month add up to the amount.';

-- ── the calendar as a set ───────────────────────────────────────────────────────────────────────────
-- One row per day from p_from to p_to, with the rule of org_is_working_day (1280), whether or not the revenue plan is on.
-- working_days_in_month counts the whole calendar month, also when the period cuts it. label is the label of a listed non-working date.
create function public.org_working_days(p_org uuid, p_from date, p_to date)
  returns table (day date, is_working boolean, working_days_in_month integer, is_last_working_day boolean, label text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with week as materialized (
    select coalesce((select s.working_weekdays from public.org_revenue_plan_settings s where s.org_id = p_org), '{1,2,3,4,5}'::smallint[]) as weekdays
  ),
  cal as (
    select g.d::date as day, extract(isodow from g.d)::smallint = any (week.weekdays) and n.work_date is null as is_working, n.label
      from week
      cross join generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp) + interval '1 month - 1 day', interval '1 day') g(d)  -- mut:dp_cal_whole_month
      left join public.org_non_working_dates n on n.org_id = p_org and n.work_date = g.d::date
  ),
  months as (
    select c.*, count(*) filter (where c.is_working) over m as days_in_month, max(c.day) filter (where c.is_working) over m as last_day
      from cal c window m as (partition by date_trunc('month', c.day::timestamp))
  )
  select m.day, m.is_working, m.days_in_month::integer, m.day is not distinct from m.last_day, m.label
    from months m where m.day between p_from and p_to order by m.day
$$;
comment on function public.org_working_days(uuid, date, date) is 'The working calendar of an organisation as a set: one row per day, with the working days of its month.';

-- ── the cost groups with their start values ─────────────────────────────────────────────────────────
-- All eight, in the order of the screen. name is null when the organisation gave none: the app then shows its own word.
create function public.dp_cost_groups(p_org uuid) returns table (group_key text, name text, mark text, sort integer)
  language sql stable security definer set search_path = public, pg_temp as $$
  select d.key, g.name, coalesce(g.mark, d.mark), d.sort
    from (values ('people_monthly', 'fixed', 1), ('machines_monthly', 'fixed', 2), ('people_day_hour', 'variable', 3), ('machines_day_hour', 'variable', 4),
                 ('subcontractors', 'variable', 5), ('fuel', 'variable', 6), ('materials', 'variable', 7), ('expenses', 'variable', 8)) d(key, mark, sort)
    left join public.daily_cost_groups g on g.org_id = p_org and g.group_key = d.key
   order by d.sort
$$;
comment on function public.dp_cost_groups(uuid) is 'The eight cost groups of an organisation with their names and marks. The setup, the page and the day figures read it.';

revoke all on function public.daily_profit_sees_pay() from public, anon, authenticated;
revoke all on function public.dp_may_read(uuid) from public, anon, authenticated;
revoke all on function public.dp_may_write_people_home() from public, anon, authenticated;
revoke all on function public.dp_may_record_bill(uuid) from public, anon, authenticated;
revoke all on function public.dp_split_amount(numeric, numeric[]) from public, anon, authenticated;
revoke all on function public.dp_month_part(numeric, integer, boolean, boolean) from public, anon, authenticated;
revoke all on function public.org_working_days(uuid, date, date) from public, anon, authenticated;
revoke all on function public.dp_cost_groups(uuid) from public, anon, authenticated;
grant execute on function public.daily_profit_sees_pay() to service_role;
grant execute on function public.dp_may_read(uuid) to service_role;
grant execute on function public.dp_may_write_people_home() to service_role;
grant execute on function public.dp_may_record_bill(uuid) to service_role;
grant execute on function public.dp_split_amount(numeric, numeric[]) to service_role;
grant execute on function public.dp_month_part(numeric, integer, boolean, boolean) to service_role;
grant execute on function public.org_working_days(uuid, date, date) to service_role;
grant execute on function public.dp_cost_groups(uuid) to service_role;
