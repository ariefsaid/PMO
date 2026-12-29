-- 3166_cost_attribution_named_checks.test.sql — #2744: check_cost_attribution calls one named function for each rule.
-- The exact refusals and their results are proven in 0950, 1260, 1580, 1880 and 2590.
begin;
create extension if not exists pgtap;
select plan(5);

-- ── Structure: each check is a named function that no app user can call, and its hub calls it. ──────────────────
create temp table t_checks (f text primary key);
insert into t_checks values
  ('public.cost_check_advance(public.expense_kind,uuid,uuid)'),
  ('public.cost_stock_document_project(uuid,text,uuid,uuid,uuid)'),
  ('public.cost_check_work_order(uuid,uuid,uuid,boolean)'),
  ('public.cost_check_discipline(uuid,uuid)');
select is((select string_agg(f, ', ' order by f) from t_checks where to_regprocedure(f) is null), null, 'CNC-1 every named check exists');
select is((select string_agg(c.f || ' ' || r.r, ', ' order by c.f, r.r) from t_checks c
  cross join (values ('anon'), ('authenticated'), ('service_role')) r(r)
  where has_function_privilege(r.r, to_regprocedure(c.f), 'execute')), null, 'CNC-2 no app role can call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)), 4, 'CNC-3 public cannot call a check');
select is((select count(*)::int from t_checks c join pg_proc p on p.oid = to_regprocedure(c.f)
  where 'search_path=public, pg_temp' = any (p.proconfig)), 4, 'CNC-4 each check has a fixed search_path');
select is((select string_agg(n, ', ' order by n) from unnest(array['cost_check_advance', 'cost_stock_document_project', 'cost_check_work_order', 'cost_check_discipline']) n
  where pg_get_functiondef('public.check_cost_attribution()'::regprocedure) !~ ('public\.' || n || '\(')), null, 'CNC-5 check_cost_attribution calls its checks');
select * from finish();
rollback;
