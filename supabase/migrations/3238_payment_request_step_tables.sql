-- Payment requests, second story: the people of each step, the match lines kept on a request, and the link from a bill to its request.
-- procurement_invoices.payment_request_id is the one link that every payer rule reads. One request has at most one bill (unique index).
-- The ERP mirror guard of procurement_invoices is not changed: it lists native money fields, and this column is not one.
-- The record history leaves the column out: the history of the request tells how its bill was made.
-- Both tables are locked at creation, as in 3230. Test: supabase/tests/3230_payment_request_contract.test.sql.
-- Rollback: rollback/3238_payment_request_step_tables_down.sql.

-- No row for a step means its default people: the active Finance members.
create table public.payment_request_step_people (
  org_id  uuid not null references public.organizations(id) on delete cascade,
  step    text not null check (step in ('documents', 'tax', 'finance')),
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (org_id, step, user_id)
);

create table public.payment_request_match_lines (
  org_id      uuid not null references public.organizations(id) on delete cascade,
  request_id  uuid not null references public.payment_requests(id) on delete cascade,
  item_id     uuid not null references public.procurement_items(id) on delete cascade,
  quantity    numeric not null check (quantity >= 0 and quantity < 'Infinity'::numeric),
  rate        numeric not null check (rate >= 0 and rate < 'Infinity'::numeric),
  recorded_by uuid references public.profiles(id),
  recorded_at timestamptz not null default now(),
  primary key (request_id, item_id)
);

alter table public.procurement_invoices add column payment_request_id uuid references public.payment_requests(id);
create unique index procurement_invoices_payment_request_uq on public.procurement_invoices (payment_request_id) where payment_request_id is not null;
update public.record_history_config set omit_cols = omit_cols || array['payment_request_id'] where table_name = 'procurement_invoices';

do $lock$
declare t text;
begin
  foreach t in array array['payment_request_step_people', 'payment_request_match_lines'] loop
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
  foreach t in array array['payment_request_match_lines'] loop
    execute format('create trigger zz_opm_spend_guard before insert or update or delete on public.%I for each row execute function public.opm_spend_write_guard()', t);
  end loop;
end $guard$;
