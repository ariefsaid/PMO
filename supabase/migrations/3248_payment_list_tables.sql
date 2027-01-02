-- Payment lists, third story: a list of bills and approved expense claims that one person decides and Finance then pays.
-- One line is one supplier bill or one approved claim. A bill or a claim is active on one list at a time (unique index). A line becomes inactive
-- when it is removed, marked Not now, or paid in full.
-- The tables are locked at creation, as in 3230. Test: supabase/tests/3230_payment_request_contract.test.sql.
-- Rollback: rollback/3248_payment_list_tables_down.sql.

create table public.payment_lists (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  planned_date date,
  status       text not null default 'draft' check (status in ('draft', 'sent', 'ready', 'done', 'recalled')),
  created_by   uuid references public.profiles(id),
  decider_id   uuid references public.profiles(id),
  sender_id    uuid references public.profiles(id),
  sent_at      timestamptz,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint payment_lists_sent check (status not in ('sent', 'ready', 'done') or (decider_id is not null and sender_id is not null and sent_at is not null)),
  constraint payment_lists_other_decider check (decider_id is distinct from sender_id or decider_id is null)
);

-- source_id is procurement_invoices.id for a bill and expense_claims.id for a claim.
create table public.payment_list_lines (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  list_id      uuid not null references public.payment_lists(id) on delete cascade,
  source_kind  text not null check (source_kind in ('bill', 'claim')),
  source_id    uuid not null,
  position     integer not null check (position >= 1),
  planned_date date,
  decision     text check (decision in ('pay', 'not_now')),       -- null: not decided
  decided_amount numeric,                                         -- the open amount at the decision; no payment of the line goes above it
  paid_amount  numeric not null default 0,                        -- what this list paid of the line
  comment      text check (char_length(comment) <= 1000),
  active       boolean not null default true,
  paid_at      timestamptz,
  payment_id   uuid references public.payments(id),
  reference    text check (char_length(reference) <= 200),
  created_at   timestamptz not null default now(),
  constraint payment_list_lines_not_now check (decision is distinct from 'not_now' or not active)
);
create unique index payment_list_lines_active_uq on public.payment_list_lines (org_id, source_kind, source_id) where active;

create table public.payment_list_events (
  id       uuid primary key default gen_random_uuid(),
  org_id   uuid not null references public.organizations(id) on delete cascade,
  list_id  uuid not null references public.payment_lists(id) on delete cascade,
  line_id  uuid references public.payment_list_lines(id) on delete set null,
  kind     text not null check (char_length(kind) between 1 and 60),
  actor_id uuid references public.profiles(id),
  at       timestamptz not null default clock_timestamp(),
  comment  text check (char_length(comment) <= 1000),
  data     jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object')
);

do $lock$
declare t text;
begin
  foreach t in array array['payment_lists', 'payment_list_lines', 'payment_list_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy light_account_deny_select on public.%I as restrictive for select to authenticated using ((select public.actor_is_light()) is not true)', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.stamp_org_id()', t || '_stamp_org_id', t);
  end loop;
end $lock$;

-- The Operational Manager writes nothing that belongs to a purchase they may not read: each table whose keys lead to a purchase
-- carries the write guard of 2952.
do $guard$
declare t text;
begin
  foreach t in array array['payment_list_lines', 'payment_list_events'] loop
    execute format('create trigger zz_opm_spend_guard before insert or update or delete on public.%I for each row execute function public.opm_spend_write_guard()', t);
  end loop;
end $guard$;
