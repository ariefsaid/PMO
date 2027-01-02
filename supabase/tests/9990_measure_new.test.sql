\set pfx 9990
begin; create extension if not exists pgtap; select plan(1);
\ir fixtures/322x_labour_seed.inc
select pg_temp.act_as('a1');
create temp table b as select sum(total_bytes) n from pg_backend_memory_contexts;
create temp table r1 as select count(*) from my_waiting_decisions(); create temp table r2 as select count(*) from my_waiting_decisions();
select is(1, 2, 'new keeps MB ' || round(((select sum(total_bytes) from pg_backend_memory_contexts) - (select n from b)) / 1048576.0, 1)); select * from finish(); rollback;
