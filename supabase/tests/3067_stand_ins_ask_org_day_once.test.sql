-- 3067_stand_ins_ask_org_day_once.test.sql: the stand-ins a route names are the same as before, and the organisation's day is asked once per call.
-- Which stand-ins are named is proven by 2910_spend_route_stand_ins.
begin;
create extension if not exists pgtap;
select plan(5);
select ok(pg_get_functiondef('public.spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid)'::regprocedure) ~ '\(select public\.org_today\(p_org\)\) between s\.starts_on and s\.ends_on', 'the day is asked once per call');
select ok(pg_get_functiondef('public.spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid)'::regprocedure) ~ 'mut:standin_window', 'the window marker is kept');
select ok(not (select prosecdef from pg_proc where oid = 'public.spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid)'::regprocedure), 'it still reads under the caller''s own row access');
select ok(not has_function_privilege('anon', 'public.spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid)', 'execute'), 'it is closed to visitors');
select ok(has_function_privilege('authenticated', 'public.spend_route_stand_ins(uuid,uuid,text,text,uuid[],uuid,uuid)', 'execute'), 'signed-in accounts keep it');
select * from finish();
rollback;
