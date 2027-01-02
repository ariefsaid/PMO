-- The memory that one connection keeps after the page reads of payment requests. PostgREST keeps its connections, and each connection keeps the
-- plans of every function that it ran. So a figure runs only when the page shows it, and a closed branch is never planned.
-- The limit is the growth of this connection over two calls: about a tenth above the measured figure for Home, and a twentieth for one request. When
-- a read goes over it, look for a query that runs without an answer, before you raise the limit. The order counts: a later read finds the tables
-- that an earlier one opened.
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3240_payment_request_fixture.inc
do $$ begin perform pg_temp.purchase('p1'), pg_temp.request('r1', 'p1'); end $$;

-- The bytes that this connection keeps more after the person ran the read two times.
create function pg_temp.kept(u text, q text) returns bigint language plpgsql as $$
declare v_before bigint; v_after bigint;
begin
  select sum(used_bytes) into v_before from pg_backend_memory_contexts;
  for i in 1..2 loop
    if pg_temp.ask(u, q) ~ '^[0-9A-Z]{5} ' then raise exception 'the read failed: %', pg_temp.ask(u, q); end if;
  end loop;
  reset role;
  select sum(used_bytes) into v_after from pg_backend_memory_contexts;
  return v_after - v_before;
end $$;
select pg_temp.ask('f1', 'select 1') as warm;
-- The requester decides nothing, so the request is read without the figures of a decision.
select cmp_ok(pg_temp.kept('en', format('select payment_request_detail(%L)::text', pg_temp.i('r1'))), '<', 2700000::bigint, 'one request: the page of the requester keeps less than 2.7 million bytes');
-- Home is the most expensive page read: it holds the waiting decisions with the requests and the lists.
select cmp_ok(pg_temp.kept('ex', 'select count(*)::text from my_home_needs()'), '<', 17000000::bigint, 'home: the page of an Executive keeps less than 17 million bytes');
select * from finish();
rollback;
