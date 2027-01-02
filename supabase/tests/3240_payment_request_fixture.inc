-- The data that the files 3240 to 3247 share. Each file reads it inside its own transaction, as the owner of the database, so nothing stays.
-- Two functions of the first story are replaced here by a plain answer, and only while they still refuse with PR_NOT_BUILT.
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select md5('payment-request-3240-' || s)::uuid $$;
create function pg_temp.act(u text) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.i(u), 'role', 'authenticated')::text end, true) $$;
-- Runs one statement as this person through the client role. Answers the result, or the SQLSTATE and the code of the refusal. What succeeds stays.
create function pg_temp.ask(u text, q text) returns text language plpgsql as $$
declare v text; v_state text;
begin
  perform pg_temp.act(u);
  set local role authenticated;
  begin
    if q ~* '^\s*(select|with)' then execute q into v; else execute q; end if;
    v := coalesce(nullif(v, ''), 'ok');
  exception when others then
    v := sqlstate || ' ' || case when sqlerrm like 'your account is not an active member%' then 'INACTIVE' when sqlerrm like 'PR\_GATE%' or sqlerrm !~ '^[A-Z_]+:' then sqlerrm else split_part(sqlerrm, ':', 1) end;
  end;
  reset role;
  perform pg_temp.act(null);
  return v;
end $$;
-- The same, and everything is taken back.
create function pg_temp.try(u text, q text) returns text language plpgsql as $$
declare v text;
begin
  begin
    v := pg_temp.ask(u, q);
    raise exception 'undo' using errcode = 'UNDO0';
  exception when sqlstate 'UNDO0' then null; end;
  reset role;
  perform pg_temp.act(null);
  return v;
end $$;

do $standin$
begin
  if (select prosrc from pg_proc where oid = 'public.payment_request_project_holders(uuid)'::regprocedure) like '%PR_NOT_BUILT%' then
    create or replace function public.payment_request_project_holders(p_request_id uuid) returns uuid[]
      language sql stable security definer set search_path = public, pg_temp as $f$
      select coalesce(array_agg(s.profile_id order by s.profile_id), '{}') from public.payment_requests r
        join public.spend_approvers s on s.org_id = r.org_id and s.project_id = r.project_id
       where r.id = p_request_id and public.payment_request_person_may_hold(s.profile_id) $f$;
  end if;
  if (select prosrc from pg_proc where oid = 'public.payment_request_subcontract_capture_required(uuid)'::regprocedure) like '%PR_NOT_BUILT%' then
    create or replace function public.payment_request_subcontract_capture_required(p_procurement_id uuid) returns boolean
      language sql stable security definer set search_path = public, pg_temp as $f$
      select p.is_subcontract from public.procurements p where p.id = p_procurement_id $f$;
  end if;
end $standin$;

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('org'), 'Requests Org', 'IDR', 'UTC', true), (pg_temp.i('other'), 'Requests Other', 'IDR', 'UTC', true);
create temp table person (k text primary key, org text, role text, status text, job text);
insert into person values
  ('ad', 'org', 'Admin', 'active', null),            ('ex', 'org', 'Executive', 'active', null),
  ('pm', 'org', 'Project Manager', 'active', null),  ('pm2', 'org', 'Project Manager', 'active', null),
  ('f1', 'org', 'Finance', 'active', null),          ('f2', 'org', 'Finance', 'active', null),
  ('f3', 'org', 'Finance', 'active', null),          ('fx', 'org', 'Finance', 'disabled', null),
  ('en', 'org', 'Engineer', 'active', null),         ('e2', 'org', 'Engineer', 'active', null),
  ('pa', 'org', 'Engineer', 'active', 'project_administrator'), ('fu', 'org', 'Engineer', 'active', 'field_user'),
  ('oa', 'other', 'Admin', 'active', null),          ('of', 'other', 'Finance', 'active', null),
  ('oe', 'other', 'Executive', 'active', null);
insert into auth.users (id, email) select pg_temp.i(k), 'pr3240-' || k || '@example.com' from person;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
select pg_temp.i(k), pg_temp.i(org), 'Person ' || k, 'pr3240-' || k || '@example.com', role::user_role, status::profile_status, job from person;

set local session_replication_role = replica;
insert into companies (id, org_id, name, type, erp_tax_id, default_pph_type, default_pph_rate) values
  (pg_temp.i('sup'), pg_temp.i('org'), 'Supplier One', 'Vendor', '01.234', 'pph23', 2),
  (pg_temp.i('sup2'), pg_temp.i('org'), 'Supplier Two', 'Vendor', null, null, null);
set local session_replication_role = origin;
insert into projects (id, org_id, name, code, status, project_manager_id) values
  (pg_temp.i('prj'), pg_temp.i('org'), 'Project One', 'PR3240-1', 'Ongoing Project', pg_temp.i('pm')),
  (pg_temp.i('prj2'), pg_temp.i('org'), 'Project Two', 'PR3240-2', 'Ongoing Project', pg_temp.i('pm2'));
-- The approvers of project one: its manager and the Executive. Finance may not approve a purchase there.
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i('pm')), (pg_temp.i('org'), pg_temp.i('prj'), pg_temp.i('ex'));
insert into payment_request_settings (org_id, fast_track_enabled, skip_project_approval) values (pg_temp.i('org'), true, false), (pg_temp.i('other'), true, false);
insert into payment_required_documents (id, org_id, kind, name, tax_document, sort) values
  (pg_temp.i('rd1'), pg_temp.i('org'), 'goods', 'Invoice', false, 1), (pg_temp.i('rd2'), pg_temp.i('org'), 'goods', 'Tax invoice', true, 2);
update organizations set payment_requests_enabled = true where id in (pg_temp.i('org'), pg_temp.i('other'));

-- A purchase from defaults and the given changes: approved by the project manager for 1,000, with the supplier and the project.
create function pg_temp.purchase(k text, c jsonb default '{}') returns uuid language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into procurements (id, org_id, title, requested_by_id, status, total_value, approved_total_value, currency, approved_by_id, pr_number, project_id, vendor_id, budget_category)
  select pg_temp.i(k), pg_temp.i(coalesce(c ->> 'org', 'org')), 'Purchase ' || k, pg_temp.i(coalesce(c ->> 'by', 'en')), (coalesce(c ->> 'status', 'Approved'))::procurement_status,
         coalesce((c ->> 'total')::numeric, 1000), case when c ? 'approver' and c ->> 'approver' is null then null else coalesce((c ->> 'total')::numeric, 1000) end,
         coalesce(c ->> 'currency', 'IDR'), case when c ? 'approver' then pg_temp.i(c ->> 'approver') else pg_temp.i('pm') end, 'PR-' || k,
         case when c ? 'project' then pg_temp.i(c ->> 'project') else pg_temp.i('prj') end, case when c ? 'supplier' then pg_temp.i(c ->> 'supplier') else pg_temp.i('sup') end, 'Materials';
  set local session_replication_role = origin;
  return pg_temp.i(k);
end $$;
-- A direct bill on a purchase.
create function pg_temp.bill(k text, p text, a numeric, c jsonb default '{}') returns uuid language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount, vi_number, reference_number, invoice_date)
  select pg_temp.i(k), x.org_id, x.id, 'Received', a, x.currency, coalesce(c ->> 'treatment', 'inclusive'), coalesce((c ->> 'tax')::numeric, 0), 'VI-' || k, c ->> 'ref', (c ->> 'date')::date
    from procurements x where x.id = pg_temp.i(p);
  set local session_replication_role = origin;
  return pg_temp.i(k);
end $$;
-- A sent request by en on a purchase, with its two documents and a file for each. {"open": false} leaves the first step closed.
create function pg_temp.request(k text, p text, c jsonb default '{}') returns uuid language plpgsql as $$
declare v_id uuid := pg_temp.i(k); v_handling text := coalesce(c ->> 'handling', 'normal');
begin
  insert into payment_requests (id, org_id, number, status, requester_id, project_id, procurement_id, purchase_made_by_request, supplier_id, new_supplier_name, doc_kind, invoice_number,
      invoice_date, amount, tax_treatment, tax_amount, currency, description, handling, round, sent_at)
  values (v_id, pg_temp.i(coalesce(c ->> 'org', 'org')), 'N-' || k, 'waiting', pg_temp.i(coalesce(c ->> 'by', 'en')), (select x.project_id from procurements x where x.id = pg_temp.i(p)), pg_temp.i(p),
      coalesce((c ->> 'made')::boolean, false), case when c ? 'supplier' then pg_temp.i(c ->> 'supplier') else pg_temp.i('sup') end, c ->> 'new_supplier', 'goods', 'INV-' || k,
      date '2027-01-01', coalesce((c ->> 'amount')::numeric, 100), coalesce(c ->> 'treatment', 'inclusive'), coalesce((c ->> 'tax')::numeric, 0), coalesce(c ->> 'currency', 'IDR'),
      'Request ' || k, v_handling, 1, now());
  insert into payment_request_documents (id, org_id, request_id, required_document_id, name, tax_document, sort)
  select pg_temp.i(k || '-d' || n), pg_temp.i('org'), v_id, pg_temp.i('rd' || n), case n when 1 then 'Invoice' else 'Tax invoice' end, n = 2, n from generate_series(1, 2) n;
  perform pg_temp.file(k, 'd1', 'f1'), pg_temp.file(k, 'd2', 'f2');
  if coalesce((c ->> 'open')::boolean, true) then perform pg_temp.open(k); end if;
  return v_id;
end $$;
-- Puts a new file on a document in place of the old one.
create function pg_temp.file(k text, d text, f text) returns void language sql as $$
  update payment_request_document_files set unlinked_at = clock_timestamp() where document_id = pg_temp.i(k || '-' || d) and unlinked_at is null;
  insert into payment_request_files (id, org_id, request_id, path, name, size, mime) values (pg_temp.i(k || '-' || f), pg_temp.i('org'), pg_temp.i(k), k || '/' || f, f || '.pdf', 10, 'application/pdf');
  insert into payment_request_document_files (org_id, document_id, file_id) values (pg_temp.i('org'), pg_temp.i(k || '-' || d), pg_temp.i(k || '-' || f)) $$;
-- What a send does with the steps: a new round, then the steps that are due.
create function pg_temp.open(k text) returns void language plpgsql as $$
begin
  if (select handling from payment_requests where id = pg_temp.i(k)) = 'fast_track' then perform payment_request_open_step(pg_temp.i(k), 'fast_track');
  else perform payment_request_open_next(pg_temp.i(k)); end if;
  perform payment_request_refresh_readers(pg_temp.i(k));
end $$;
create function pg_temp.resend(k text) returns void language plpgsql as $$
begin
  update payment_requests set status = 'waiting', round = round + 1 where id = pg_temp.i(k);
  perform pg_temp.open(k);
end $$;
-- The newest row of each step as "step status", in the order of the work.
create function pg_temp.steps(k text) returns text language sql as $$
  select coalesce(string_agg(x.step || ' ' || x.status, ', ' order by array_position(array['project', 'documents', 'tax', 'finance', 'fast_track'], x.step)), '') from (
    select distinct on (s.step) s.step, s.status from payment_request_steps s where s.request_id = pg_temp.i(k) order by s.step, s.round desc, s.opened_at desc) x $$;
-- The statement that decides the waiting step of a request.
create function pg_temp.decide(k text, s text, d text default 'approve', c text default null, t text default null, a numeric default null) returns text language sql as $$
  select format('select payment_request_decide(%L, %L, %L, %L, %L) ->> ''status''', coalesce((select x.id from payment_request_steps x where x.request_id = pg_temp.i(k) and x.step = s
    order by (x.status = 'waiting') desc, x.opened_at desc limit 1), pg_temp.i('none')), d, c, t, a) $$;
-- Takes a request of the normal route up to its Finance approval: pm, f1 for the documents, f2 for the tax.
create function pg_temp.to_finance(k text, t text default null, a numeric default null) returns text language sql as $$
  select concat_ws(', ', case when exists (select 1 from payment_request_steps x where x.request_id = pg_temp.i(k) and x.step = 'project' and x.status = 'waiting')
      then pg_temp.ask('pm', pg_temp.decide(k, 'project')) end,
    pg_temp.ask('f1', pg_temp.decide(k, 'documents')), pg_temp.ask('f2', pg_temp.decide(k, 'tax', 'approve', null, t, a))) $$;
create function pg_temp.req(k text) returns payment_requests language sql as $$ select * from payment_requests where id = pg_temp.i(k) $$;
create function pg_temp.notices(u text, k text) returns text language sql as $$
  select coalesce(string_agg(n.title, ', ' order by n.created_at, n.title), '') from notifications n where n.owner_id = pg_temp.i(u) and n.metadata #>> '{entity,id}' = pg_temp.i(k)::text $$;
