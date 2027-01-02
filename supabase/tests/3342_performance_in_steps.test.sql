-- 3342: the work order performance read works in steps. The labour step runs for a Project Manager only, because the cost read hides dated labour
-- from that role. A step that is lost or that runs for everybody gives a wrong cost, so each figure is compared with the other reader of the same rule.
\set pfx 3342
begin;
create extension if not exists pgtap;
select plan(7);
\ir fixtures/322x_labour_seed.inc
update organizations set performance_indices_enabled = true where id = pg_temp.lid('a');
create function pg_temp.cost(p_as_of date) returns jsonb language sql stable as $$
  select jsonb_object_agg(r->>'work_order_id', r->'ac') from jsonb_array_elements(get_work_order_performance(pg_temp.lid('c1'), p_as_of)->'rows') r $$;
create temp table answers (who text, as_of date, own jsonb, from_input jsonb);
create function pg_temp.take(u text, d date) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(u);
  insert into answers values (u, d, get_work_order_performance(pg_temp.lid('c1'), d), work_order_cost_tab_bundle(pg_temp.lid('c1'), true, true, d) #> '{performance,data}');
end $$;
select pg_temp.take(u, d) from unnest(array['a1', 'a4']) u, unnest(array['2026-10-01', '2027-06-30']::date[]) d;
select is((select count(*) from answers where jsonb_array_length(own->'rows') > 0), 4::bigint, 'an Admin and a Project Manager get rows for both days');
select is((select count(*) from answers where own is distinct from from_input), 0::bigint, 'each answer equals the answer of the cost tab, which has its own copy of the rule');
select is((select count(distinct own) from answers where as_of = '2027-06-30'), 1::bigint, 'a Project Manager and an Admin read the same cost: labour is counted once for both');
select isnt((select jsonb_path_query_array(own, '$.rows[*].ac') from answers where who = 'a4' and as_of = '2026-10-01'), (select jsonb_path_query_array(own, '$.rows[*].ac') from answers where who = 'a4' and as_of = '2027-06-30'), 'the labour of a Project Manager still follows the day that is asked for');
select pg_temp.act_as('a4');
select cmp_ok((select sum((value #>> '{}')::numeric) from jsonb_each(pg_temp.cost('2027-06-30'))), '>', 0::numeric, 'the cost of a Project Manager holds labour money');
select pg_temp.act_as('a1');
insert into projects (id, org_id, name, status, currency, pmo_project_number) values (pg_temp.lid('c99'), pg_temp.lid('a'), 'No rows', 'Ongoing Project', 'IDR', '3342-99');
select is(get_work_order_performance(pg_temp.lid('c99'))->'rows', '[]', 'a project without cost and work orders answers with no rows');
select throws_ok($$select get_work_order_performance('33420000-0000-0000-0000-0000000fffff')$$, 'P0002', 'project not found', 'an unknown project is refused as before');
select * from finish();
rollback;
