-- 3374: spend_route_stand_ins stops before its query when the route has no stand-ins. 2951 proves who stands in.
-- MUTATION NOTES (break the line in 3374; the named assertion must go red; restore):
--   the early return removed ............................. 'no connection memory for a route without stand-ins'
--   "p_reason is distinct from 'within_budget'" removed .. 'no connection memory for a route without stand-ins'
--   the early return on every route ...................... 'the project route within the budget still searches'
begin;
create extension if not exists pgtap;
select plan(4);
create function pg_temp.asks(p_route text, p_reason text) returns jsonb language sql as $$
  select public.spend_route_stand_ins(gen_random_uuid(), gen_random_uuid(), p_route, p_reason, '{}', gen_random_uuid(), null) $$;
create function pg_temp.prepared() returns bigint language sql as $$
  select count(*) from pg_backend_memory_contexts m where m.name = 'CachedPlanSource' and m.ident ~ 'for.*s\.delegator_id\) order by s\.stand_in_id' $$;

select is((select string_agg(distinct pg_temp.asks(r, w)::text, ',') from unnest(array['flat', 'org', 'admin', null]) r, unnest(array['within_budget', 'exceeds_line', null]) w), '[]',
  'a route of another kind has no stand-ins, and neither has an unknown route');
select is(pg_temp.asks('project', 'exceeds_line') || pg_temp.asks('project', null), '[]'::jsonb, 'nor has the project route above the budget');
select is(pg_temp.prepared(), 0::bigint, 'no connection memory for a route without stand-ins: the query was never prepared');
select pg_temp.asks('project', 'within_budget') \g /dev/null
select is(pg_temp.prepared(), 1::bigint, 'the project route within the budget still searches');
select * from finish();
rollback;
