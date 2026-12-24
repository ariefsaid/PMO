-- 3056: the work order performance reads ask the role once, and both one-organisation reads have an index to use.
begin;
create extension if not exists pgtap;
select plan(4);
select is((select count(*) from regexp_matches(pg_get_functiondef('public.get_work_order_performance(uuid,date)'::regprocedure), 'auth_role\(\)', 'g')), 1::bigint, 'the performance read asks the role once');
select is((select count(*) from regexp_matches(pg_get_functiondef('public.work_order_performance_from_input(uuid,date,jsonb,jsonb)'::regprocedure), 'auth_role\(\)', 'g')), 1::bigint, 'the shared performance read asks the role once');
set local enable_seqscan = off;
create function pg_temp.plan_of(q text) returns text language plpgsql as $$
declare l text; r text := ''; begin for l in execute 'explain ' || q loop r := r || l || E'\n'; end loop; return r; end $$;
select matches(pg_temp.plan_of($$select published_at from erp_financial_statement_snapshot where org_id = gen_random_uuid() and published_at is not null order by published_at desc limit 1$$), 'published_idx', 'the newest published statement comes from its index');
select matches(pg_temp.plan_of($$select id from notifications where org_id = '30560000-0000-0000-0000-00000000000a' and read_at is null and metadata @> '{"a":1}' limit 1$$), 'org_unread_idx', 'the unread alerts of one organisation come from their index');
select * from finish();
rollback;
