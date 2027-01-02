-- 3233_payment_request_files_bucket.test.sql. Migration under test: 3233_payment_request_files_bucket.sql.
-- The bucket is private. The requester uploads while the request is open to changes, the readers of the request read, and nobody changes an object.
-- MUTATION NOTES (break the line tagged in 3233; the named assertion must go red; restore):
--   mut:path_segments .... 'a path of another shape is refused'
--   mut:upload_own ....... 'an upload by: Finance' and 'an upload to a request that waits is refused'
--   mut:read_file ........ 'the file is read by: Not linked'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
insert into payment_requests (id, org_id, requester_id, project_id, status) values
  (pg_temp.i('e1'), pg_temp.i('0a'), pg_temp.i('a5'), pg_temp.i('81'), 'draft'), (pg_temp.i('e2'), pg_temp.i('0a'), pg_temp.i('a5'), pg_temp.i('81'), 'draft'),
  (pg_temp.i('e3'), pg_temp.i('0a'), pg_temp.i('a5'), pg_temp.i('81'), 'cancelled'), (pg_temp.i('e4'), pg_temp.i('0a'), pg_temp.i('a8'), pg_temp.i('81'), 'draft'), (pg_temp.i('e5'), pg_temp.i('0a'), pg_temp.i('ad'), pg_temp.i('81'), 'draft'),
  -- A member who reads another request, and not this one.
  (pg_temp.i('e6'), pg_temp.i('0a'), pg_temp.i('a6'), pg_temp.i('81'), 'draft');
set local session_replication_role = replica;
alter table payment_requests drop constraint payment_requests_sent_complete;
update payment_requests set status = 'returned' where id = pg_temp.i('e2');
set local session_replication_role = origin;
create function pg_temp.put(u text, p_path text) returns text language sql as $$
  select pg_temp.as(u, format('insert into storage.objects (bucket_id, name) values (''payment-request-files'', %L) returning ''ok''', p_path)) $$;
create function pg_temp.p(o text, r text, f text) returns text language sql as $$ select pg_temp.i(o) || '/' || pg_temp.i(r) || '/' || f || '/scan.pdf' $$;

select is((select public::text || ' ' || file_size_limit from storage.buckets where id = 'payment-request-files'), 'false 10485760', 'the bucket is private and takes 10 MB');
select is((select allowed_mime_types from storage.buckets where id = 'payment-request-files'), (select allowed_mime_types from storage.buckets where id = 'procurement-files'), 'the bucket takes the file types of procurement-files');

select is(pg_temp.put(p.k, pg_temp.p('0a', 'e1', 'f' || p.k)), case p.k when 'a5' then 'ok' else '42501 new' end, 'an upload by: ' || p.name) from who p order by p.k;
select is(pg_temp.put('a5', pg_temp.p('0a', 'e2', 'f1')), 'ok', 'an upload to a returned request is accepted');
update payment_requests set status = 'waiting' where id = pg_temp.i('e2');
select is(pg_temp.put('a5', pg_temp.p('0a', 'e2', 'f2')), '42501 new', 'an upload to a request that waits is refused');
select is(pg_temp.put('a5', pg_temp.p('0a', 'e3', 'f1')), '42501 new', 'an upload to a cancelled request is refused');
select is(pg_temp.put('a8', pg_temp.p('0a', 'e4', 'f1')), '42501 new', 'a field account uploads nothing, also to a request in its name');
select is(pg_temp.put('ad', pg_temp.p('0a', 'e5', 'f1')), '42501 new', 'a person who left uploads nothing');
select is(pg_temp.put('a5', x), '42501 new', 'a path of another shape is refused: ' || x) from unnest(array[pg_temp.p('0b', 'e1', 'f9'), pg_temp.i('0a') || '/' || pg_temp.i('e1') || '/scan.pdf',
  pg_temp.p('0a', 'e1', 'f9') || '/more', pg_temp.i('0a') || '/not-a-request/f9/scan.pdf', pg_temp.i('0a') || '/' || pg_temp.i('e1') || '//scan.pdf']) x;

select is(pg_temp.as(p.k, format('select count(*)::text from storage.objects where bucket_id = ''payment-request-files'' and name = %L', pg_temp.p('0a', 'e1', 'fa5'))),
  case when p.k in ('a1', 'a2', 'a3', 'a4', 'a5', 'aa') then '1' else '0' end, 'the file is read by: ' || p.name) from who p order by p.k;
select is(pg_temp.as('a5', 'with x as (update storage.objects set name = name || ''x'' where bucket_id = ''payment-request-files'' returning 1) select count(*)::text from x'), '0', 'nobody changes an object');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL') and coalesce(qual, '') like '%payment-request-files%'), 0, 'no policy changes or deletes an object of the bucket');

select * from finish();
rollback;
