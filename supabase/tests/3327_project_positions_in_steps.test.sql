-- 3327_project_positions_in_steps.test.sql — the positions of many projects equal the positions of each project. Migration under test: 3327.
-- MUTATION NOTES: swap x_spent and nulls ... 'PPO-001 ...'; drop mut:claims_positions or mut:labour_positions ... 'PPO-001 ...'; drop mut:positions_no_row ... 'PPO-003 ...'
\set pfx 3327
begin;
create extension if not exists pgtap;
select plan(9);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
create function pg_temp.many(u text, p_list text) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select concat_ws(' ', right(project_id::text, 2), coalesce(spent::text, 'unknown'), spent_complete, committed, committed_complete) from project_pmo_positions(%s) $q$, p_list)) $$;
create function pg_temp.each_one(u text, p_ids text[]) returns setof text language sql as $$
  select pg_temp.as_user(u, format($q$ select concat_ws(' ', right(p::text, 2), coalesce(s.amount::text, 'unknown'), s.complete, c.amount, c.complete)
    from unnest(%L::uuid[]) p cross join lateral project_pmo_spent_position(p) s cross join lateral project_pmo_commitment_position(p) c $q$, array(select pg_temp.lid(x) from unnest(p_ids) x))) $$;
select bag_eq($q$ select pg_temp.many('a1', pg_temp.all_ids()) $q$, $q$ select pg_temp.each_one('a1', array['c1','c2','c3','c4','c5']) $q$, 'PPO-001 labour not counted');
select pg_temp.count_from('2026-10-01');
select bag_eq(format('select pg_temp.many(%L, pg_temp.all_ids())', u), format('select pg_temp.each_one(%L, %L)', u, v), 'PPO-001 labour counted, as ' || u)
  from (values ('a2', '{c1,c2,c3,c4,c5}'), ('a3', '{c1,c2,c3,c4,c5}'), ('a4', '{c1,c2,c3,c4}')) x(u, v);
select bag_eq($q$ select pg_temp.many('a3', 'null') $q$, $q$ select pg_temp.many('a3', pg_temp.all_ids()) $q$, 'PPO-002 without a list: every project');
select ok((select count(*) >= 3 from pg_temp.many('a1', pg_temp.all_ids()) r where r !~ '^.. 0(\.00)? '), 'PPO-001 there are figures to compare');
select results_eq($q$ select u || ' ' || count(r) from unnest(array['a6', 'a7', 'a8', 'b1']) u left join lateral pg_temp.many(u, pg_temp.all_ids()) r on true group by u order by u $q$, array['a6 0', 'a7 0', 'a8 0', 'b1 0'], 'PPO-003 no row for who may not read them');
set local session_replication_role = replica;
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status) values (pg_temp.lid('a'), 'erpnext', 'https://ledger.example.invalid', 'none', 'active');
set local session_replication_role = origin;
select is_empty($q$ select pg_temp.many('a1', pg_temp.all_ids()) $q$, 'PPO-004 with a connected ledger this read gives no row');
select is_empty($q$ select pg_temp.many('a1', 'null') $q$, 'PPO-004 and also without a list');
select * from finish();
rollback;
