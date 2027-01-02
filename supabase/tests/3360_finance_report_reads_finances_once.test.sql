-- 3360_finance_report_reads_finances_once.test.sql — the Finance report reads the finances of a project once, and no figure moves. Migrations under test: 3360, 3361.
-- The reference is work_order_cost_amounts: it makes its own read of the finances. Every name and amount is made up.
-- MUTATION NOTES (break the rule; the named assertion must go red; restore):
--   3361: put 'money' before 'finances' (mut:finances_first), or pass null (mut:finances_once) ... 'ONCE-1 ...'
--   3360: drop mut:unassigned_labour ............................................................ 'SAME-1 ...' stays, 3223 WLS-004 goes red
--   3360: read the labour of the given figures as null .......................................... 'SAME-1 ...'
--   3360: drop mut:given_currency ............................................................... 'WRONG-3 ...'
--   3360: drop mut:given_reader, mut:given_prices or mut:given_ledger ........................... 'WRONG-4 ...', 'WRONG-5 ...', 'WRONG-6 ...'
--   grant work_order_cost_amounts_from_finances to authenticated ................................ 'RIGHT-1 ...'
\set pfx 3360
begin;
create extension if not exists pgtap;
select plan(20);
\ir fixtures/322x_labour_seed.inc
\ir fixtures/332x_cost_steps.inc
-- a machine with a price for an hour, so that the cost lines also hold what the currency and the categories of the finances decide
update organizations set discipline_profit_enabled = true where id = pg_temp.lid('a');
set local session_replication_role = replica;
insert into equipment_assets (id, org_id, code, name) values (pg_temp.lid('ea'), pg_temp.lid('a'), 'EX-1', 'Excavator');
insert into equipment_costing_settings (org_id, asset_id, setting_key, version, basis, work_rate, rate_unit, charge_category, effective_from)
  values (pg_temp.lid('a'), pg_temp.lid('ea'), pg_temp.lid('eb'), 1, 'hire_rate', 125000.50, 'hours', 'Equipment', '2026-01-01');
insert into equipment_usage_entries (id, org_id, asset_id, project_id, work_order_id, work_date, quantity, unit, kind, status, author_id, approved_at)
  select pg_temp.lid(e), pg_temp.lid('a'), pg_temp.lid('ea'), pg_temp.lid(p), pg_temp.lid(w), '2026-10-12', 6, 'hours', 'work', 'Approved', pg_temp.lid('a4'), now() from (values ('ec', 'c1', 'e1'), ('ed', 'c3', 'e3')) v(e, p, w);
set local session_replication_role = origin;
select pg_temp.count_from('2026-10-01');

-- the cost lines of a project as one text for each line, sorted. p_finances: 'own' = the read makes its own, 'given' = the finances that the same person reads, else this text
create function pg_temp.lines(u text, p text, p_finances text) returns text language plpgsql as $$
declare r text; begin
  perform pg_temp.act_as(u); perform set_config('role', 'authenticated', true);
  begin
    if p_finances = 'own' then select string_agg(x::text, E'\n' order by x::text) into r from public.work_order_cost_amounts(pg_temp.lid(p)) x;
    else select string_agg(x::text, E'\n' order by x::text) into r
      from public.work_order_cost_amounts_read(pg_temp.lid(p), case when p_finances = 'given' then public.get_project_finances(pg_temp.lid(p)) else p_finances::jsonb end) x; end if;
  exception when others then r := sqlstate || ' ' || sqlerrm; end;
  perform set_config('role', 'none', true);
  return r;
end $$;
-- finances that a person made up. Everything is as in the real answer, and the named part is another one.
create function pg_temp.made_up(p text, p_path text[], p_value jsonb) returns text language plpgsql as $$
declare r jsonb; begin perform pg_temp.act_as('a1'); r := jsonb_set(public.get_project_finances(pg_temp.lid(p)), p_path, p_value); return r::text; end $$;
create function pg_temp.without_rest(p_lines text) returns text language sql immutable as $$ select string_agg(l, E'\n' order by l) from regexp_split_to_table(p_lines, E'\n') l where l not like '(project_actuals,%' $$;

-- ── one read ────────────────────────────────────────────────────────────────────────────────────────
set local track_functions = 'all';
create function pg_temp.reads_in(u text, p_sql text) returns bigint language plpgsql as $$
declare b bigint; n bigint; begin
  select coalesce(sum(calls), 0) into b from pg_stat_xact_user_functions where funcname = 'get_project_finances';
  perform pg_temp.act_as(u); perform set_config('role', 'authenticated', true); execute p_sql; perform set_config('role', 'none', true);
  select coalesce(sum(calls), 0) - b into n from pg_stat_xact_user_functions where funcname = 'get_project_finances'; return n;
end $$;
select is(pg_temp.reads_in(u, 'select management_pack_earned_billed()'), 4::bigint, 'ONCE-1 the report reads the finances once for each of its four projects, as ' || u) from unnest(array['a1', 'a2', 'a3', 'a4']) u;
select is(pg_temp.reads_in('a1', format('select count(*) from project_plan_actual_sources(array[%L]::uuid[])', pg_temp.lid('c1'))), 1::bigint, 'ONCE-2 and the page of a project reads them once');

-- ── the same lines ──────────────────────────────────────────────────────────────────────────────────
create temp table same (state text, u text, p text, own text, given text);
insert into same select 'counted', u, p, pg_temp.lines(u, p, 'own'), pg_temp.lines(u, p, 'given') from unnest(array['a1','a2','a3','a4','a5','b1']) u, unnest(array['c1','c2','c3','c4','c5']) p;
insert into labour_cost_days_stale (org_id, first_date, last_date) values (pg_temp.lid('a'), '-infinity', 'infinity');
insert into same select 'waits for the job', u, p, pg_temp.lines(u, p, 'own'), pg_temp.lines(u, p, 'given') from unnest(array['a1','a4']) u, unnest(array['c1','c2','c3','c4']) p;
select pg_temp.count_from(null);
insert into same select 'not counted', u, p, pg_temp.lines(u, p, 'own'), pg_temp.lines(u, p, 'given') from unnest(array['a1','a4']) u, unnest(array['c1','c2','c3','c4']) p;
select pg_temp.count_from('2026-10-01');
-- A person who is refused the finances has none to give. WRONG-4 and RIGHT-2 cover them.
select is_empty($$select state, u, p from same where own is distinct from given$$, 'SAME-1 the finances of the person give the same cost lines, refusals and masks as the own read');
select ok((select count(*) > 15 from same where own like '%(%'), 'SAME-2 there are lines to compare');
select is((select string_agg(p || ' ' || (own like '%(equipment_usage,%750003.00,counted%'), ', ' order by p) from same where u = 'a4' and state = 'counted' and p in ('c1', 'c3')), 'c1 true, c3 false', 'SAME-3 a machine has its price in the currency of the organisation, and none in the project in dollars');

-- ── a wrong figure ──────────────────────────────────────────────────────────────────────────────────
create temp table wrong as select u, pg_temp.lines(u, 'c1', 'own') as own, pg_temp.lines(u, 'c1', pg_temp.made_up('c1', '{actuals,total}', '"999999999.00"')) as got from unnest(array['a1', 'a2', 'a3', 'a4', 'a6']) u;
select is_empty($$select u from wrong where pg_temp.without_rest(own) is distinct from pg_temp.without_rest(got)$$, 'WRONG-1 a wrong total moves no line of a record');
select pg_temp.act_as('a1');
select is((select sum(x.amount::numeric) from work_order_cost_amounts_read(pg_temp.lid('c1'), pg_temp.made_up('c1', '{actuals,total}', '"999999999.00"')::jsonb) x where x.reason in ('counted', 'unassigned') and not x.before_start),
  999999999.00, 'WRONG-2 the one other line closes the sum to the figure that the person wrote, so it tells them nothing');
select is(pg_temp.lines(u, 'c3', pg_temp.made_up('c3', '{actuals,currency}', '"IDR"')), pg_temp.lines(u, 'c3', 'own'), 'WRONG-3 finances in another currency than the project do not count, as ' || u) from unnest(array['a1', 'a4']) u;
select is(pg_temp.lines('a6', 'c1', pg_temp.made_up('c1', '{actuals,categories}', '[]')), (select own from wrong where u = 'a6'), 'WRONG-4 an engineer gets the lines of the own work orders, whatever they give');
create temp table made_up as select pg_temp.made_up('c1', '{actuals,total}', '"999999999.00"') as j;
update organizations set hide_prices_from_requesters = true where id = pg_temp.lid('a');
update profiles set built_in_role = 'project_manager' where id = pg_temp.lid('a5');
delete from built_in_role_capabilities where role_key = 'project_manager' and capability = 'sees_prices';
select pg_temp.act_as('a5');
select is(actor_shown_prices() || ' ' || auth_role(), 'false Project Manager', 'WRONG-5 a5 is not shown prices, and reads the cost lines');
update projects set project_manager_id = pg_temp.lid('a5') where id = pg_temp.lid('c1');
select is(pg_temp.lines('a5', 'c1', (select j from made_up)), (select pg_temp.lines('a5', 'c1', 'own') where pg_temp.lines('a5', 'c1', 'own') like '(%'), 'WRONG-5 and the figures that they give do not count');
update organizations set hide_prices_from_requesters = false where id = pg_temp.lid('a');
set local session_replication_role = replica;
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, activated_at) values (pg_temp.lid('a'), 'erpnext', 'https://erp.example.invalid', 'none', 'active', now());
set local session_replication_role = origin;
select is(pg_temp.lines('a1', 'c1', (select j from made_up)), pg_temp.lines('a1', 'c1', 'own'), 'WRONG-6 with a connected ledger no given figure counts');
set local session_replication_role = replica;
delete from external_org_bindings where org_id = pg_temp.lid('a');
set local session_replication_role = origin;

-- ── the rights ──────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(f || ':' || coalesce((select string_agg(r, ' ') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.' || f, 'execute')), '-'), ', ' order by f collate "C")
    from unnest(array['work_order_cost_amounts(uuid)', 'work_order_cost_amounts_read(uuid,jsonb)', 'work_order_cost_amounts_from_finances(uuid,text,numeric,numeric,jsonb)', 'work_order_cost_amounts_unrounded(uuid)', 'work_order_cost_amounts_pre_labour(uuid)', 'cost_amount_text(text)']) f
   where f !~ 'from_finances|unrounded|pre_labour|cost_amount_text' or has_function_privilege('anon', 'public.' || f, 'execute') or has_function_privilege('authenticated', 'public.' || f, 'execute')),
  'work_order_cost_amounts(uuid):authenticated service_role, work_order_cost_amounts_read(uuid,jsonb):authenticated service_role', 'RIGHT-1 signed-in people call the two reads, and nobody calls the parts behind them');
select results_eq($$select u || ' ' || left(pg_temp.lines(u, 'c1', (select j from made_up)), 5) from unnest(array['a7', 'a8', 'a9', 'b1']) u order by 1$$, array['a7 42501', 'a8 42501', 'a9 42501', 'b1 P0002'],
  'RIGHT-2 an Engineer without a work order, a light account, a person who left and another organisation are refused with any figure');

-- ── the error of one source ─────────────────────────────────────────────────────────────────────────
update projects set project_manager_id = pg_temp.lid('a4') where id = pg_temp.lid('c1');
alter function get_project_finances(uuid) rename to real_project_finances;
-- the finances fail for the person, and answer for the server
create function get_project_finances(p_project_id uuid) returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
begin if current_user = 'authenticated' then raise exception 'finances are out' using errcode = '22000'; end if; return public.real_project_finances(p_project_id); end $$;
create function pg_temp.sources(u text) returns jsonb language plpgsql as $$
declare r jsonb; begin perform pg_temp.act_as(u); perform set_config('role', 'authenticated', true);
  select s.sources into r from public.project_plan_actual_sources(array[pg_temp.lid('c1')]) s; perform set_config('role', 'none', true); return r; end $$;
select is(pg_temp.sources('a1') -> 'finances', '{"error": {"code": "22000", "message": "finances are out"}}', 'ERROR-1 the error of the finances stays with the finances');
select is((select jsonb_agg(l order by l::text) from jsonb_array_elements(pg_temp.sources('a1') #> '{money,data}') l), (select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text) from work_order_cost_amounts(pg_temp.lid('c1')) x),
  'ERROR-2 and the cost lines answer with their own read');
select * from finish();
rollback;
