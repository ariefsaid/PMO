-- Payment requests: the tables of the first story, the step table the second story uses, and the organisation switch.
-- A payment request asks for money for one supplier invoice. It adds no cost and no owed amount: only the one bill made from it does.
-- Every table is locked here. Row security is on and forced, the client roles hold no right, and the only policy is the restrictive one that
-- refuses a field account. The later migrations of this range open the reads they need. All writes go through definer functions.
-- organizations.payment_requests_enabled is the switch. It is false for every organisation, no client role may update it, and every change
-- writes an audit event. payment_request_release and payment_request_erp_release are global rows that only the service role and migrations write:
-- while they are false the switch cannot be turned on.
-- The free text columns without a fixed list in this file (events.kind, readers.reason) have their names in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3230_payment_request_tables_down.sql.

alter table public.organizations add column payment_requests_enabled boolean not null default false;
revoke update (payment_requests_enabled) on public.organizations from public, anon, authenticated;
create trigger organizations_audit_payment_requests after update on public.organizations
  for each row execute function public.audit_org_setting_change('payment_requests_enabled');

-- ── release rows (no organisation: one answer for the whole database) ──────────────────────────────
create table public.payment_request_release (
  id           boolean primary key default true check (id),
  checks_ready boolean not null default false
);
insert into public.payment_request_release default values;

-- A kind without a row counts as not ready. The rows arrive in 3266.
create table public.payment_request_erp_release (
  kind      text primary key check (kind in ('erpnext', 'odoo')),
  ready     boolean not null default false,
  proved_at timestamptz
);

-- ── settings of one organisation ───────────────────────────────────────────────────────────────────
create table public.payment_request_settings (
  org_id                uuid primary key references public.organizations(id) on delete cascade,
  fast_track_enabled    boolean not null default false,
  skip_project_approval boolean not null default false,
  documents_check_on    boolean not null default true,
  tax_check_on          boolean not null default true,
  number_prefix         text not null default '' check (char_length(number_prefix) <= 20),
  number_width          integer not null default 4 check (number_width between 1 and 8),
  next_number           bigint not null default 1 check (next_number >= 1)
);

create table public.payment_required_documents (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  kind         text not null check (kind in ('goods', 'service', 'rental')),
  name         text not null check (char_length(btrim(name)) between 1 and 120),
  min_amount   numeric(14,2) check (min_amount >= 0),          -- null: the document is required for every amount
  note         text not null default '' check (char_length(note) <= 200),
  tax_document boolean not null default false,                 -- a changed file of a tax document repeats the tax check
  sort         integer not null default 0,
  archived_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index payment_required_documents_org on public.payment_required_documents (org_id, kind) where archived_at is null;

-- ── the request ────────────────────────────────────────────────────────────────────────────────────
-- A draft may be incomplete. A request that was sent holds every fact below (payment_requests_sent_complete).
create table public.payment_requests (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references public.organizations(id) on delete cascade,
  number                   text check (char_length(btrim(number)) between 1 and 60),   -- null until the first send
  status                   text not null default 'draft'
                             check (status in ('draft', 'waiting', 'returned', 'approved', 'rejected', 'cancelled', 'imported')),
  origin                   text not null default 'native' check (origin in ('native', 'imported')),
  requester_id             uuid references public.profiles(id),
  project_id               uuid references public.projects(id),                        -- null: overhead
  procurement_id           uuid references public.procurements(id),
  purchase_made_by_request boolean not null default false,
  supplier_id              uuid references public.companies(id),
  new_supplier_name        text check (char_length(btrim(new_supplier_name)) between 1 and 200),
  doc_kind                 text check (doc_kind in ('goods', 'service', 'rental')),
  invoice_number           text check (char_length(btrim(invoice_number)) between 1 and 100),
  no_number_kind           text check (char_length(btrim(no_number_kind)) between 1 and 40),   -- what the supplier gave in place of a number
  invoice_date             date,
  amount                   numeric(14,2) check (amount > 0 and amount < 'Infinity'::numeric),
  tax_treatment            text check (tax_treatment in ('inclusive', 'exclusive')),
  tax_amount               numeric(14,2) not null default 0 check (tax_amount >= 0 and tax_amount < 'Infinity'::numeric),
  currency                 text check (currency ~ '^[A-Z]{3}$' and currency <> 'XXX'),
  budget_category          public.budget_category,
  payment_channel_id       uuid references public.org_payment_channels(id),
  description              text check (char_length(btrim(description)) between 1 and 200),
  wanted_payment_date      date,
  handling                 text not null default 'normal' check (handling in ('normal', 'urgent', 'fast_track')),
  handling_reason          text check (char_length(handling_reason) <= 1000),
  round                    integer not null default 0 check (round >= 0),               -- 0: never sent. Each send adds 1.
  bill_id                  uuid references public.procurement_invoices(id),
  bill_state               text check (bill_state in ('to_push', 'done')),
  fast_track_checker_id    uuid references public.profiles(id),
  finance_approver_id      uuid references public.profiles(id),
  tax_confirmed_at         timestamptz,                                                 -- fast track: when a payer chose the withheld tax
  client_request_id        uuid,
  sent_at                  timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint payment_requests_number_uq unique (org_id, number),
  constraint payment_requests_client_request_uq unique (org_id, client_request_id),
  constraint payment_requests_requester check (requester_id is not null or origin = 'imported'),
  constraint payment_requests_imported_origin check (status <> 'imported' or origin = 'imported'),
  constraint payment_requests_sent_complete check (
    status in ('draft', 'cancelled', 'imported')
    or (number is not null and sent_at is not null and round >= 1 and doc_kind is not null and amount is not null
        and tax_treatment is not null and currency is not null and description is not null)),
  constraint payment_requests_approved_bill check (status <> 'approved' or bill_id is not null or bill_state is not distinct from 'to_push')
);
-- What one supplier invoice is: a supplier and its number, in any letter case. The supplier is the record, or the typed name while no record exists.
-- The unique index here and payment_request_assert_no_duplicate_invoice (3236) ask this one rule. The service role may run it, because a write to the
-- table runs it for the index.
create function public.payment_request_invoice_key(p_supplier_id uuid, p_new_supplier_name text, p_invoice_number text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_supplier_id::text, 'new:' || lower(btrim(p_new_supplier_name))) || ':' || lower(btrim(p_invoice_number))
$$;
revoke all on function public.payment_request_invoice_key(uuid, text, text) from public, anon, authenticated;
grant execute on function public.payment_request_invoice_key(uuid, text, text) to service_role;
-- One open request for each supplier invoice.
create unique index payment_requests_open_invoice_uq on public.payment_requests
  (org_id, (public.payment_request_invoice_key(supplier_id, new_supplier_name, invoice_number)))
  where status in ('waiting', 'returned') and invoice_number is not null;

-- The required documents of one request: they follow the settings while it is a draft and are fixed at the first send.
create table public.payment_request_documents (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  request_id           uuid not null references public.payment_requests(id) on delete cascade,
  required_document_id uuid not null references public.payment_required_documents(id),
  name                 text not null check (char_length(btrim(name)) between 1 and 120),
  note                 text not null default '' check (char_length(note) <= 200),
  tax_document         boolean not null default false,
  sort                 integer not null default 0,
  constraint payment_request_documents_once unique (request_id, required_document_id)
);

-- A replaced file stays. The new row names the old one.
create table public.payment_request_files (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  request_id       uuid not null references public.payment_requests(id) on delete cascade,
  path             text not null check (char_length(path) between 1 and 1000),
  name             text not null check (char_length(btrim(name)) between 1 and 255),
  size             bigint not null check (size > 0),
  mime             text not null check (char_length(mime) between 1 and 200),
  uploaded_by      uuid references public.profiles(id),
  uploaded_at      timestamptz not null default now(),
  replaces_file_id uuid references public.payment_request_files(id),
  constraint payment_request_files_path_uq unique (org_id, path)
);

-- A live link has no unlinked_at. One file may serve several documents.
create table public.payment_request_document_files (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  document_id uuid not null references public.payment_request_documents(id) on delete cascade,
  file_id     uuid not null references public.payment_request_files(id) on delete cascade,
  linked_at   timestamptz not null default now(),
  unlinked_at timestamptz
);
create unique index payment_request_document_files_live_uq on public.payment_request_document_files (document_id, file_id) where unlinked_at is null;

-- One waiting row for each step and round. facts_hash holds what the person decided on, so a new send repeats only a step whose facts changed.
create table public.payment_request_steps (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null references public.payment_requests(id) on delete cascade,
  round      integer not null check (round >= 1),
  step       text not null check (step in ('project', 'documents', 'tax', 'finance', 'fast_track')),
  status     text not null default 'waiting' check (status in ('waiting', 'done', 'skipped', 'returned', 'cancelled', 'not_used')),
  holder_ids uuid[] not null default '{}',
  opened_at  timestamptz not null default now(),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  comment    text check (char_length(comment) <= 1000),
  facts_hash text,
  tax_type   text check (tax_type in ('pph23', 'pph4_2')),
  tax_amount numeric(14,2) check (tax_amount >= 0 and tax_amount < 'Infinity'::numeric)
);
create unique index payment_request_steps_open_uq on public.payment_request_steps (request_id, round, step) where status = 'waiting';

create table public.payment_request_events (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null references public.payment_requests(id) on delete cascade,
  kind       text not null check (char_length(kind) between 1 and 60),
  actor_id   uuid references public.profiles(id),
  at         timestamptz not null default clock_timestamp(),
  comment    text check (char_length(comment) <= 1000),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object')
);

-- Who reads a request besides Finance, Executive and Admin: the requester, the holders, the past deciders and the project manager.
create table public.payment_request_readers (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null references public.payment_requests(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  reason     text not null check (reason in ('requester', 'holder', 'decider', 'project_manager')),
  primary key (request_id, user_id, reason)
);

-- ── locked at creation ─────────────────────────────────────────────────────────────────────────────
do $lock$
declare t text;
begin
  foreach t in array array['payment_request_release', 'payment_request_erp_release', 'payment_request_settings', 'payment_required_documents',
    'payment_requests', 'payment_request_documents', 'payment_request_files', 'payment_request_document_files', 'payment_request_steps',
    'payment_request_events', 'payment_request_readers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy light_account_deny_select on public.%I as restrictive for select to authenticated using ((select public.actor_is_light()) is not true)', t);
    if t not in ('payment_request_release', 'payment_request_erp_release') then
      execute format('create trigger %I before insert on public.%I for each row execute function public.stamp_org_id()', t || '_stamp_org_id', t);
    end if;
  end loop;
end $lock$;

-- The Operational Manager writes nothing that belongs to a purchase they may not read: each table whose keys lead to a purchase
-- carries the write guard of 2952.
do $guard$
declare t text;
begin
  foreach t in array array['payment_requests', 'payment_request_documents', 'payment_request_files', 'payment_request_document_files', 'payment_request_steps', 'payment_request_events', 'payment_request_readers'] loop
    execute format('create trigger zz_opm_spend_guard before insert or update or delete on public.%I for each row execute function public.opm_spend_write_guard()', t);
  end loop;
end $guard$;
