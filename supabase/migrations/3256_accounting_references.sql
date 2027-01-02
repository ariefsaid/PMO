-- Accounting references, fourth story: the number that the accounting system gave a request, a bill or a payment.
-- The reference has its own table because the ERP connection rewrites the columns of bills and payments with the service role.
-- accounting_reference_events keeps each change. The tables are locked at creation, as in 3230.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3256_accounting_references_down.sql.

create table public.accounting_references (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  entity_type text not null check (entity_type in ('request', 'bill', 'payment')),
  entity_id   uuid not null,
  reference   text not null check (char_length(btrim(reference)) between 1 and 60),
  set_by      uuid references public.profiles(id),
  set_at      timestamptz not null default now(),
  constraint accounting_references_entity_uq unique (org_id, entity_type, entity_id)
);

create table public.accounting_reference_events (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  entity_type   text not null check (entity_type in ('request', 'bill', 'payment')),
  entity_id     uuid not null,
  old_reference text,
  new_reference text,                                          -- null: the reference was removed
  actor_id      uuid references public.profiles(id),
  at            timestamptz not null default clock_timestamp()
);

do $lock$
declare t text;
begin
  foreach t in array array['accounting_references', 'accounting_reference_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy light_account_deny_select on public.%I as restrictive for select to authenticated using ((select public.actor_is_light()) is not true)', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.stamp_org_id()', t || '_stamp_org_id', t);
  end loop;
end $lock$;
