-- 3232_payment_request_security.test.sql. Migration under test: 3232_payment_request_security.sql.
-- Who reads a request and its records (REQ-34, INV-1), no client writes a table, and history only grows (INV-7).
-- MUTATION NOTES (break the line tagged in 3232; the named assertion must go red; restore):
--   mut:read_active / read_org / read_who / read_overhead .... 'the policy and the function give the same answer for every person'
--   mut:priced_requester / priced_holder / price_policy .... 'the price policy and the price function give the same answer for every person'
--   mut:append_only ......... 'an event cannot be changed, also by the database owner'
--   mut:link_only_ends ...... 'a link that ended stays ended'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc

-- r1: a request of a5 on the site. r2: an overhead request of a5. r3: a request of the other organisation. a6 was a holder of r1b.
insert into payment_requests (id, org_id, requester_id, project_id, status) values
  (pg_temp.i('e1'), pg_temp.i('0a'), pg_temp.i('a5'), pg_temp.i('81'), 'draft'), (pg_temp.i('e2'), pg_temp.i('0a'), pg_temp.i('a5'), null, 'draft'),
  (pg_temp.i('e3'), pg_temp.i('0b'), pg_temp.i('b4'), pg_temp.i('82'), 'draft'), (pg_temp.i('e4'), pg_temp.i('0a'), pg_temp.i('a5'), pg_temp.i('81'), 'draft');
insert into payment_required_documents (id, org_id, kind, name) select pg_temp.i('f' || n), pg_temp.i(o), 'goods', 'Invoice' from (values (1, '0a'), (2, '0b')) x(n, o);
insert into payment_request_settings (org_id) values (pg_temp.i('0a')), (pg_temp.i('0b'));
insert into payment_request_documents (id, org_id, request_id, required_document_id, name) select r.id, r.org_id, r.id, case when r.org_id = pg_temp.i('0a') then pg_temp.i('f1') else pg_temp.i('f2') end, 'Invoice'
  from payment_requests r where r.org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
insert into payment_request_files (id, org_id, request_id, path, name, size, mime) select r.id, r.org_id, r.id, 'p/' || r.id, 'scan.pdf', 1, 'application/pdf' from payment_requests r where r.org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
insert into payment_request_document_files (id, org_id, document_id, file_id) select r.id, r.org_id, r.id, r.id from payment_requests r where r.org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
insert into payment_request_steps (id, org_id, request_id, round, step) select r.id, r.org_id, r.id, 1, 'finance' from payment_requests r where r.org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
insert into payment_request_events (id, org_id, request_id, kind) select r.id, r.org_id, r.id, 'created' from payment_requests r where r.org_id in (pg_temp.i('0a'), pg_temp.i('0b'));
insert into payment_request_readers (org_id, request_id, user_id, reason) values
  (pg_temp.i('0a'), pg_temp.i('e4'), pg_temp.i('a6'), 'holder'), (pg_temp.i('0a'), pg_temp.i('e1'), pg_temp.i('a9'), 'project_manager'),
  (pg_temp.i('0a'), pg_temp.i('e4'), pg_temp.i('a7'), 'decider'), (pg_temp.i('0a'), pg_temp.i('e2'), pg_temp.i('ac'), 'holder'), (pg_temp.i('0a'), pg_temp.i('e4'), pg_temp.i('ac'), 'holder');

-- ── who reads ──────────────────────────────────────────────────────────────────────────────────────
create temp table want (k text, ids text);
insert into want values ('a1', 'e1 e2 e4'), ('a2', 'e1 e2 e4'), ('a3', 'e1 e4'), ('a4', 'e1 e2 e4'), ('a5', 'e1 e2 e4'), ('a6', 'e4'), ('a7', ''), ('a8', ''), ('a9', ''), ('ab', ''), ('ac', 'e4'), ('ad', ''), ('b1', 'e3'), ('b4', 'e3');
select is(pg_temp.as(w.k, 'select coalesce(string_agg(right(id::text, 2), '' '' order by id), '''') from payment_requests where id::text like ''32320000%'''), w.ids,
  'requests read by: ' || p.name) from want w join who p using (k) order by w.k;
create function pg_temp.fn(u text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(pg_temp.i(u));
  select coalesce(string_agg(right(x::text, 2), ' ' order by x), '') into v from payment_request_readable() x where x::text like '32320000%';
  perform pg_temp.act(null);
  return v;
end $$;
select is((select string_agg(w.k || ': ' || pg_temp.fn(w.k), ', ' order by w.k) from want w), (select string_agg(w.k || ': ' || w.ids, ', ' order by w.k) from want w),
  'the policy and the function give the same answer for every person');
select is(pg_temp.as(w.k, format('select coalesce(string_agg(right(id::text, 2), '' '' order by id), '''') from %I where id::text like ''32320000%%''', t)), w.ids, t || ' follows the request for: ' || p.name)
  from want w join who p using (k) cross join unnest(array['payment_request_documents', 'payment_request_files', 'payment_request_document_files', 'payment_request_steps', 'payment_request_events']) t order by t, w.k;
-- ── who reads the amounts when prices are hidden ───────────────────────────────────────────────────
-- a6 is an Engineer: a holder of e4, a reader of e1 as the manager of its project. ab was a decider of e1.
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('0a');
update projects set project_manager_id = pg_temp.i('a6') where id = pg_temp.i('81');
insert into payment_request_readers (org_id, request_id, user_id, reason) values (pg_temp.i('0a'), pg_temp.i('e1'), pg_temp.i('ab'), 'decider'), (pg_temp.i('0a'), pg_temp.i('e1'), pg_temp.i('a6'), 'project_manager');
delete from built_in_role_capabilities where role_key = 'project_administrator' and capability = 'sees_prices';
create temp table priced (k text, ids text);
insert into priced values ('a1', 'e1 e2 e4'), ('a2', 'e1 e2 e4'), ('a3', ''), ('a4', 'e1 e2 e4'), ('a5', 'e1 e2 e4'), ('a6', 'e4'), ('ab', 'e1'), ('b4', 'e3');
create function pg_temp.fn_priced(u text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(pg_temp.i(u));
  select coalesce(string_agg(right(x::text, 2), ' ' order by x), '') into v from payment_request_readable() x where x::text like '32320000%' and x in (select payment_request_priced());
  perform pg_temp.act(null);
  return v;
end $$;
select is((select string_agg(k || ': ' || pg_temp.as(k, 'select coalesce(string_agg(right(id::text, 2), '' '' order by id), '''') from payment_requests where id::text like ''32320000%''') || ' / ' || pg_temp.fn_priced(k), ', ' order by k) from priced),
  (select string_agg(k || ': ' || ids || ' / ' || ids, ', ' order by k) from priced), 'the price policy and the price function give the same answer for every person');
select is(pg_temp.as(k, format('select coalesce(string_agg(right(id::text, 2), '' '' order by id), '''') from %I where id::text like ''32320000%%''', t)), ids, t || ' follows the price rule of the request for: ' || k)
  from priced cross join unnest(array['payment_request_documents', 'payment_request_files', 'payment_request_document_files', 'payment_request_steps', 'payment_request_events']) t where k in ('a5', 'a6', 'ab') order by t, k;
insert into storage.objects (bucket_id, name) select 'payment-request-files', org_id || '/' || id || '/f/scan.pdf' from payment_requests where id in (pg_temp.i('e1'), pg_temp.i('e4'));
select is(pg_temp.as(k, 'select coalesce(string_agg(right(split_part(name, ''/'', 2), 2), '' '' order by name), '''') from storage.objects where bucket_id = ''payment-request-files'' and name like ''32320000%'''), w, 'the files in the bucket follow the price rule of the request for: ' || k)
  from (values ('a4', 'e1 e4'), ('a5', 'e1 e4'), ('a6', 'e4'), ('ab', 'e1')) x(k, w);
delete from payment_request_readers where request_id = pg_temp.i('e1') and user_id in (pg_temp.i('ab'), pg_temp.i('a6'));
update organizations set hide_prices_from_requesters = false where id = pg_temp.i('0a');

update projects set project_manager_id = pg_temp.i('a9') where id = pg_temp.i('81');
select is(pg_temp.as('a3', 'select count(*)::text from payment_requests where id::text like ''32320000%'''), '0', 'a manager who left the project reads its requests no longer');
select is(pg_temp.as('a9', 'select count(*)::text from payment_requests where id::text like ''32320000%'''), '2', 'the new manager reads them');
update organizations set payment_requests_enabled = false where id = pg_temp.i('0a');
select is(pg_temp.as('a5', 'select count(*)::text from payment_requests where id::text like ''32320000%'''), '3', 'history stays readable while the switch is off');

-- ── the other tables ───────────────────────────────────────────────────────────────────────────────
select is(pg_temp.as(p.k, 'select count(*)::text from payment_request_settings where org_id::text like ''32320000%'''), case when p.role = 'Admin' then '1' else '0' end, 'the settings row, read by: ' || p.name) from who p order by p.k;
select is(pg_temp.as(p.k, 'select coalesce(string_agg(right(id::text, 2), '' ''), '''') from payment_required_documents where id::text like ''32320000%'''),
  case when p.status <> 'active' or p.job = 'field_user' then '' when p.org = '0b' then 'f2' else 'f1' end, 'the required documents, read by: ' || p.name) from who p order by p.k;
select is(pg_temp.as(p.k, 'select count(*)::text from payment_request_readers where request_id::text like ''32320000%'''), case p.k when 'a6' then '1' when 'a9' then '1' when 'ac' then '2' else '0' end,
  'a person reads only the own reader rows: ' || p.name) from who p order by p.k;

-- ── no client writes ───────────────────────────────────────────────────────────────────────────────
select is(pg_temp.as(p.k, q), '42501 permission', format('%s by %s', q, p.name))
  from (values ('a1'), ('a4'), ('a5')) w(k) join who p using (k)
 cross join unnest(array['payment_requests', 'payment_request_documents', 'payment_request_files', 'payment_request_document_files', 'payment_request_steps', 'payment_request_events']) t
 cross join lateral unnest(array[format('delete from %I', t), format('update %I set id = id', t), format('insert into %I (org_id) values (%L)', t, pg_temp.i('0a'))]) q order by q, p.k;
select is(pg_temp.as('a1', q), '42501 permission', q) from unnest(array['update payment_request_settings set next_number = 1', 'update payment_request_release set checks_ready = true',
  'insert into payment_required_documents (org_id, kind, name) values (null, ''goods'', ''x'')', 'delete from payment_request_readers', 'select * from payment_request_release', 'select * from payment_request_erp_release']) q;

-- ── history only grows ─────────────────────────────────────────────────────────────────────────────
select throws_ok(q, '42501', 'payment request history is append-only', why) from (values
  (format('update payment_request_events set comment = ''x'' where id = %L', pg_temp.i('e1')), 'an event cannot be changed, also by the database owner'),
  (format('delete from payment_request_events where id = %L', pg_temp.i('e1')), 'an event cannot be deleted'),
  (format('update payment_request_files set name = ''x'' where id = %L', pg_temp.i('e1')), 'a file record cannot be changed'),
  (format('delete from payment_request_files where id = %L', pg_temp.i('e1')), 'a file record cannot be deleted'),
  (format('delete from payment_request_steps where id = %L', pg_temp.i('e1')), 'a step cannot be deleted')) x(q, why);
select lives_ok(format('update payment_request_document_files set unlinked_at = now() where id = %L', pg_temp.i('e1')), 'a link can end');
select throws_ok(format('update payment_request_document_files set unlinked_at = null where id = %L', pg_temp.i('e1')), '42501', null, 'a link that ended stays ended');
select throws_ok(format('update payment_request_document_files set file_id = %L where id = %L', pg_temp.i('e2'), pg_temp.i('e4')), '42501', null, 'a link keeps its file');
select lives_ok(format('delete from payment_requests where id = %L', pg_temp.i('e2')), 'the records go together with their request');

select * from finish();
rollback;
