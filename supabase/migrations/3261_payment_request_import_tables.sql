-- Payment request history, fifth story: earlier requests from another tool, kept as records that add no bill, cost or payment.
-- The request holds the imported facts that have no native column. A batch is one import, a row is the outcome of one source row, and a link is
-- one document address of the source with the result of its check.
-- The tables are locked at creation, as in 3230. Test: supabase/tests/3230_payment_request_contract.test.sql.
-- Rollback: rollback/3261_payment_request_import_tables_down.sql.

create table public.payment_request_import_batches (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  allowed_hosts text[] not null default '{}'                   -- the hosts the Admin allowed for the link check
);

alter table public.payment_requests
  add column import_key              text check (char_length(btrim(import_key)) between 1 and 200),
  add column import_batch_id         uuid references public.payment_request_import_batches(id),
  add column imported_at             timestamptz,
  add column imported_requester_name text check (char_length(imported_requester_name) <= 200),
  add column imported_supplier_name  text check (char_length(imported_supplier_name) <= 200),
  add column imported_status         text check (imported_status in ('paid', 'rejected', 'cancelled', 'open')),
  add column imported_people         jsonb,                    -- {approver_names: text[], decided_on, paid_on}
  add constraint payment_requests_import_key_uq unique (org_id, import_key),
  add constraint payment_requests_import_facts check (origin = 'imported' or (import_key is null and import_batch_id is null and imported_at is null
    and imported_requester_name is null and imported_supplier_name is null and imported_status is null and imported_people is null));

create table public.payment_request_import_rows (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  batch_id      uuid not null references public.payment_request_import_batches(id) on delete cascade,
  n             integer not null check (n >= 1),               -- the row number in the file
  source_row_id text,
  outcome       text not null check (outcome in ('loaded', 'unchanged', 'refused', 'left_out')),
  reason        text check (char_length(reason) between 1 and 60),
  request_id    uuid references public.payment_requests(id) on delete set null,
  project_code  text,
  currency      text,
  source_amount numeric(14,2),
  constraint payment_request_import_rows_once unique (batch_id, n),
  constraint payment_request_import_rows_reason check (outcome not in ('refused', 'left_out') or reason is not null)
);

create table public.payment_request_import_links (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null references public.payment_requests(id) on delete cascade,
  url        text not null check (char_length(url) between 1 and 2000),
  state      text not null default 'pending' check (state in ('pending', 'reached', 'not_reached')),
  checked_at timestamptz,
  reason     text check (reason in ('host_not_allowed', 'timeout', 'status', 'private_address')),
  constraint payment_request_import_links_once unique (request_id, url),
  constraint payment_request_import_links_reason check ((state = 'not_reached') = (reason is not null))
);

do $lock$
declare t text;
begin
  foreach t in array array['payment_request_import_batches', 'payment_request_import_rows', 'payment_request_import_links'] loop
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
  foreach t in array array['payment_request_import_rows', 'payment_request_import_links'] loop
    execute format('create trigger zz_opm_spend_guard before insert or update or delete on public.%I for each row execute function public.opm_spend_write_guard()', t);
  end loop;
end $guard$;
