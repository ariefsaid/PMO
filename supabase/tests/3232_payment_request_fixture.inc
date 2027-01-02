-- The organisation, people, purchases and helpers that the pgTAP files 3232 to 3237 share. Everything is made by the database owner and rolled back.
-- ids: pg_temp.i('a5') is 32320000-0000-0000-0000-0000000000a5.
create function pg_temp.i(s text) returns uuid language sql immutable as $$ select ('32320000-0000-0000-0000-' || lpad(s, 12, '0'))::uuid $$;
create function pg_temp.act(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated')::text end, true) $$;
-- The first value of a statement run by one person as a client, or 'SQLSTATE first-word-of-the-message'. What it wrote stays.
create function pg_temp.as(u text, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(pg_temp.i(u));
  perform set_config('role', 'authenticated', true);
  execute q into v;
  perform set_config('role', 'postgres', true);
  perform pg_temp.act(null);
  return v;
exception when others then
  perform set_config('role', 'postgres', true);
  perform pg_temp.act(null);
  return sqlstate || ' ' || split_part(sqlerrm, ' ', 1) || case when sqlerrm like 'PR\_GATE%' then ' ' || split_part(sqlerrm, ' ', 2) else '' end;
end $$;
-- The details of the refusal of a statement.
create function pg_temp.detail(u text, q text) returns jsonb language plpgsql as $$
declare d text;
begin
  perform pg_temp.act(pg_temp.i(u));
  execute q;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform pg_temp.act(null);
  return nullif(d, '')::jsonb;
end $$;

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  (pg_temp.i('0a'), 'PRQ Org', 'IDR', 'UTC', true), (pg_temp.i('0b'), 'PRQ Other', 'IDR', 'UTC', true);
create temp table who (k text primary key, role user_role, status text, job text, org text, name text);
insert into who values
  ('a1', 'Admin', 'active', null, '0a', 'Admin'), ('a2', 'Executive', 'active', null, '0a', 'Executive'), ('a3', 'Project Manager', 'active', null, '0a', 'Manager of the project'),
  ('a4', 'Finance', 'active', null, '0a', 'Finance'), ('a5', 'Engineer', 'active', null, '0a', 'Requester'), ('a6', 'Engineer', 'active', null, '0a', 'Not linked'),
  ('a7', 'Finance', 'disabled', null, '0a', 'Finance who left'), ('a8', 'Engineer', 'active', 'field_user', '0a', 'Field account'),
  ('a9', 'Project Manager', 'active', null, '0a', 'Another manager'), ('aa', 'Finance', 'active', null, '0a', 'Second Finance'),
  ('ab', 'Engineer', 'active', 'project_administrator', '0a', 'Project administrator'), ('ac', 'Project Manager', 'active', 'operational_manager', '0a', 'Operational manager'),
  ('ad', 'Engineer', 'disabled', null, '0a', 'Engineer who left'), ('ae', 'Engineer', 'active', 'equipment_officer', '0a', 'Equipment officer'), ('b1', 'Admin', 'active', null, '0b', 'Other Admin'), ('b4', 'Finance', 'active', null, '0b', 'Other Finance');
insert into auth.users (id, email) select pg_temp.i(k), 'prq-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) select pg_temp.i(k), pg_temp.i(org), name, 'prq-' || k || '@example.com', role, status::profile_status, job from who;
insert into projects (id, org_id, name, status, project_manager_id) values
  (pg_temp.i('81'), pg_temp.i('0a'), 'Site', 'Ongoing Project', pg_temp.i('a3')), (pg_temp.i('82'), pg_temp.i('0b'), 'Other site', 'Ongoing Project', null);
insert into companies (id, org_id, name, type) values
  (pg_temp.i('d1'), pg_temp.i('0a'), 'Supplier Alpha', 'Vendor'), (pg_temp.i('d2'), pg_temp.i('0a'), 'Supplier Beta', 'Vendor'), (pg_temp.i('d3'), pg_temp.i('0b'), 'Other supplier', 'Vendor');
set local session_replication_role = replica;
-- c1 approved for 1,000. c2 waits for approval. c3 is the received purchase of another person. c4 is of the other organisation. c5 has no project.
-- c6 is a subcontract. c7 is in dollars. c8 was ordered without an approval. c9 is rejected. ca is the approved purchase of a6, without a project.
insert into procurements (id, org_id, project_id, title, requested_by_id, status, vendor_id, total_value, approved_total_value, currency, approved_by_id, pr_number, budget_category, is_subcontract)
select pg_temp.i(k), pg_temp.i(org), pg_temp.i(project), 'Purchase ' || k, pg_temp.i(req), st::procurement_status, pg_temp.i(vendor), 1000, case when appr is not null then 1000 end, cur, pg_temp.i(appr),
       case when st <> 'Draft' then 'PR-' || k end, (enum_range(null::budget_category))[1], sub
  from (values ('c1', '0a', '81', 'a5', 'Approved', 'd1', 'IDR', 'a3', false), ('c2', '0a', '81', 'a5', 'Requested', 'd1', 'IDR', null, false), ('c3', '0a', '81', 'a9', 'Received', 'd2', 'IDR', 'a3', false),
               ('c4', '0b', '82', 'b4', 'Approved', 'd3', 'IDR', 'b1', false), ('c5', '0a', null, 'a5', 'Approved', 'd1', 'IDR', 'a2', false), ('c6', '0a', '81', 'a5', 'Ordered', 'd1', 'IDR', 'a3', true),
               ('c7', '0a', '81', 'a5', 'Approved', 'd1', 'USD', 'a3', false), ('c8', '0a', '81', 'a5', 'Ordered', 'd1', 'IDR', null, false), ('c9', '0a', '81', 'a5', 'Rejected', 'd1', 'IDR', null, false),
               ('ca', '0a', null, 'a6', 'Approved', 'd1', 'IDR', 'a2', false))
       x(k, org, project, req, st, vendor, cur, appr, sub);
set local session_replication_role = origin;
update payment_request_release set checks_ready = true;
update organizations set payment_requests_enabled = true where id in (pg_temp.i('0a'), pg_temp.i('0b'));

-- A file in the bucket, as an upload leaves it.
create function pg_temp.upload(p_request uuid, p_file text, p_size bigint default 1000) returns text language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  select 'payment-request-files', org_id || '/' || id || '/' || p_file || '/scan.pdf', jsonb_build_object('size', p_size) from payment_requests where id = p_request returning name $$;
-- A complete draft of a person, with changes. Returns the id of the request.
create function pg_temp.draft(u text, changes jsonb default '{}') returns uuid language plpgsql as $$
declare v text;
begin
  v := pg_temp.as(u, format('select payment_request_save_draft(%L)->>''id''', jsonb_build_object('doc_kind', 'goods', 'amount', 100, 'tax_treatment', 'inclusive', 'tax_amount', 0,
    'description', 'A pump', 'invoice_number', 'INV-' || gen_random_uuid(), 'invoice_date', '2027-01-02', 'supplier_id', pg_temp.i('d1'), 'project_id', pg_temp.i('81')) || changes));
  return v::uuid;
end $$;
create function pg_temp.send(u text, r uuid) returns text language sql as $$ select pg_temp.as(u, format('select payment_request_send(%L)->>''number''', r)) $$;
-- Who got a notice about a record, by the last two characters of the person.
create function pg_temp.told(p_title text, p_about uuid) returns text language sql as $$
  select coalesce(string_agg(right(n.owner_id::text, 2), ' ' order by n.owner_id), '') from notifications n where n.title = p_title and n.metadata::text like '%' || p_about || '%' $$;
-- One fact of a request.
create function pg_temp.fact(r uuid, k text) returns text language sql as $$ select to_jsonb(x) ->> k from payment_requests x where x.id = r $$;
-- The first holder of the first waiting step returns the request.
create function pg_temp.returned(r uuid) returns void language plpgsql as $$
declare s record; v text;
begin
  select x.id, payment_request_step_seen(r, x.step) as seen, right(x.holder_ids[1]::text, 2) as u into s from payment_request_steps x where x.request_id = r and x.status = 'waiting' order by array_position(array['project', 'documents', 'tax', 'finance', 'fast_track'], x.step) limit 1;
  v := pg_temp.as(s.u, format('select payment_request_decide(%L, ''return'', %L, ''Look again'')->>''status''', s.id, s.seen));
  if v is distinct from 'returned' then raise exception 'the return was refused: %', v; end if;
end $$;
