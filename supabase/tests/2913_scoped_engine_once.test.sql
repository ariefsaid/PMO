-- 2913: cost_attribution_project_actuals_scoped runs the attribution engine once per call (S26d).
-- After 351fb1056 the planner rescanned cost_attribution_allocations once per account-map row, so one project ran the
-- engine six times (2789 test 23; it shows on a freshly reset database, before statistics exist). The 2894 body is kept
-- below as _s26d_old_scoped for row parity; the 2913 body runs the engine once under any plan (its rows are materialized).
-- Also: a light account is still refused first (2711), and an unconfigured organisation never runs the engine (0794).
-- Mutation check (1 Dec 2026, freshly reset database): restate 2913's body in the 2894 join shape and the "once" row fails.
begin;
create extension if not exists pgtap;
select plan(7);

create function public._s26d_old_scoped(p_project_id uuid, p_fiscal_year text) returns TABLE(category budget_category, n bigint, amount numeric, source_sum numeric, as_of timestamp with time zone)
  language sql stable security definer set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role() as role,
           public.is_active_member() as active,
           public.project_money_in_scope(p_project_id) as in_scope
  )
  select m.category, count(*),
         case when count(*) filter (where a.amount is null or a.amount::text in ('NaN','Infinity','-Infinity')) > 0
              then null else sum(a.amount) end,
         sum(a.amount), max(a.as_of)
    from caller ctx cross join lateral public.cost_attribution_allocations(ctx.org_id, null, null, p_project_id) a
    join public.budget_category_account_map m on m.org_id = ctx.org_id and m.erp_account = a.account
   where public.assert_not_light()   -- light refusal first, in the form the 2711 sweep requires
     and ctx.active and ctx.in_scope
     and (exists (select 1 from public.cost_attribution_rules r where r.org_id = ctx.org_id and r.is_current)   -- 0721
          or exists (select 1 from public.equipment_costing_settings s where s.org_id = ctx.org_id and s.basis = 'actual_cost')
          or exists (select 1 from public.erp_capture_invoice_assignments x where x.org_id = ctx.org_id and x.undone_at is null and x.decision = 'project'))   -- 0882
     and (p_fiscal_year is null or a.fiscal_year = p_fiscal_year)
     and (a.party_type is distinct from 'Employee' or coalesce(public.holds_spend_approval_authority(ctx.role), false))
     and exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = ctx.org_id)
   group by m.category
$$;

revoke all on function public._s26d_old_scoped(uuid, text) from public, anon;
grant execute on function public._s26d_old_scoped(uuid, text) to authenticated;

insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('29130000-0000-0000-0000-00000000000a', '2913 ledger org', 'IDR', 'UTC', true),
  ('29130000-0000-0000-0000-00000000000b', '2913 unconfigured org', 'IDR', 'UTC', true);
insert into auth.users (id, email) values
  ('29130000-0000-0000-0000-0000000000a2', '2913-a2@example.test'),
  ('29130000-0000-0000-0000-0000000000a9', '2913-a9@example.test'),
  ('29130000-0000-0000-0000-0000000000b2', '2913-b2@example.test');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('29130000-0000-0000-0000-0000000000a2', '29130000-0000-0000-0000-00000000000a', 'Z Finance', '2913-a2@example.test', 'Finance', 'active', null),
  ('29130000-0000-0000-0000-0000000000a9', '29130000-0000-0000-0000-00000000000a', 'Z Field', '2913-a9@example.test', 'Engineer', 'active', 'field_user'),
  ('29130000-0000-0000-0000-0000000000b2', '29130000-0000-0000-0000-00000000000b', 'Y Finance', '2913-b2@example.test', 'Finance', 'active', null);
insert into projects (id, org_id, name, status, currency) values
  ('29130000-0000-0000-0000-0000000000c1', '29130000-0000-0000-0000-00000000000a', '2913 Z1', 'Ongoing Project', 'IDR'),
  ('29130000-0000-0000-0000-0000000000c2', '29130000-0000-0000-0000-00000000000a', '2913 Z2', 'Ongoing Project', 'IDR'),
  ('29130000-0000-0000-0000-0000000bb0c1', '29130000-0000-0000-0000-00000000000b', '2913 Y1', 'Ongoing Project', 'IDR');
insert into external_org_bindings (id, org_id, external_tier, site_url, secret_ref, config, activated_at, status) values
  ('29130000-0000-0000-0000-0000000000f5', '29130000-0000-0000-0000-00000000000a', 'erpnext', 'https://example.test', 'test',
   '{"company":"ZC"}', now(), 'active');
insert into erp_account_mirror (org_id, company, erp_name, account_name, root_type, report_type, parent_account, is_group, account_currency, lft, rgt, refresh_id)
select '29130000-0000-0000-0000-00000000000a', 'ZC', a || ' - ZC', a, 'Expense', 'Profit and Loss', null, false, 'IDR', 2 * i - 1, 2 * i,
       '29130000-0000-0000-0000-0000000000f0'
  from unnest(array['Salary','Bonus','Rent','Utilities','Fuel','Cost']) with ordinality u(a, i);
-- six account-map rows in each organisation: the old shape ran the engine once per row
insert into budget_category_account_map (org_id, category, erp_account, is_push_target)
select o, c::budget_category, a || ' - ZC', a not in ('Bonus', 'Utilities')
  from unnest(array['29130000-0000-0000-0000-00000000000a','29130000-0000-0000-0000-00000000000b']::uuid[]) o,
       unnest(array['Labor','Labor','Overheads','Overheads','Equipment','Materials'], array['Salary','Bonus','Rent','Utilities','Fuel','Cost']) m(c, a);
insert into erp_gl_entry_mirror (org_id, erp_name, company, account, cost_center, fiscal_year, project, party_type, party,
                                 voucher_type, voucher_no, posting_date, debit, credit, is_cancelled, erp_modified)
select '29130000-0000-0000-0000-00000000000a', 'GL-Z-' || i, 'ZC',
       (array['Salary','Bonus','Rent','Fuel','Cost','Utilities'])[i % 6 + 1] || ' - ZC', null, '2025', null,
       case when i % 11 = 0 then 'Employee' end, case when i % 11 = 0 then 'EMP-1' end,
       'Journal Entry', 'JV-' || i, date '2025-01-01' + (i % 300), round((i * 37 % 997)::numeric * 1.13, 2), 0, false, '1'
  from generate_series(1, 300) i;
insert into cost_attribution_rules (id, org_id, rule_key, version, name, match_account, match_account_group, match_cost_center,
                                    match_party_type, match_party, effective_from, effective_to, specificity, is_current)
select ('29130000-0000-0000-0000-0000000001d' || i)::uuid, '29130000-0000-0000-0000-00000000000a',
       ('29130000-0000-0000-0000-0000000002d' || i)::uuid, 1, 'Rule ' || a, a || ' - ZC', null, null, null, null, '2025-01-01', null, 2, true
  from unnest(array['Salary','Bonus','Rent','Fuel','Cost','Utilities']) with ordinality u(a, i);
insert into cost_attribution_rule_targets (rule_id, org_id, position, project_id, percent)
select r.id, r.org_id, t.pos, t.project_id, 50
  from cost_attribution_rules r
  cross join (values (0, '29130000-0000-0000-0000-0000000000c1'::uuid), (1, '29130000-0000-0000-0000-0000000000c2'::uuid)) t(pos, project_id)
 where r.org_id = '29130000-0000-0000-0000-00000000000a';

set local track_functions = 'all';
create function pg_temp.calls(p text) returns bigint language sql as $$
  select coalesce(sum(calls), 0)::bigint from pg_stat_xact_user_functions where schemaname = 'public' and funcname = p $$;
-- runs one read as a signed-in client; returns how often the attribution engine ran during it
create function pg_temp.engine_runs(p_sub uuid, p_sql text) returns bigint language plpgsql as $$
declare before bigint := pg_temp.calls('cost_attribution_engine');
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute p_sql;
    execute 'reset role';
  exception when insufficient_privilege then null;   -- a refused read still reports how often the engine ran first
  end;
  return pg_temp.calls('cost_attribution_engine') - before;
end $$;

-- the 2894 shape's count depends on the planner's statistics (six on a freshly reset database), so it is reported, not asserted
select diag('before (2894 shape): the attribution engine ran ' || pg_temp.engine_runs('29130000-0000-0000-0000-0000000000a2',
         $$select count(*) from public._s26d_old_scoped('29130000-0000-0000-0000-0000000000c1', null)$$) || ' time(s) for one project');
select is(pg_temp.engine_runs('29130000-0000-0000-0000-0000000000a2',
         $$select count(*) from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c1', null)$$), 1::bigint,
       'AC-S26D-ONCE one project: the attribution engine runs once');

select set_config('request.jwt.claims', json_build_object('sub', '29130000-0000-0000-0000-0000000000a2', 'role', 'authenticated')::text, true);
set local role authenticated;
select ok((select count(*) from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c1', null)) >= 3,
       'the fixture attributes amounts to several categories');
select is(array(select row(x.*)::text from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c1', null) x order by 1),
          array(select row(x.*)::text from public._s26d_old_scoped('29130000-0000-0000-0000-0000000000c1', null) x order by 1),
          'parity: same rows as the 2894 body, no fiscal year');
select is(array(select row(x.*)::text from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c2', '2025') x order by 1),
          array(select row(x.*)::text from public._s26d_old_scoped('29130000-0000-0000-0000-0000000000c2', '2025') x order by 1),
          'parity: same rows as the 2894 body, fiscal year 2025');
reset role;

select is(pg_temp.engine_runs('29130000-0000-0000-0000-0000000000b2',
         $$select count(*) from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000bb0c1', null)$$), 0::bigint,
       '0794: an organisation with no attribution configuration never runs the engine');

select set_config('request.jwt.claims', json_build_object('sub', '29130000-0000-0000-0000-0000000000a9', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$select * from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c1', null)$$, '42501',
       'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this', '2711: a field account is refused');
reset role;
select is(pg_temp.engine_runs('29130000-0000-0000-0000-0000000000a9',
         $$select count(*) from public.cost_attribution_project_actuals_scoped('29130000-0000-0000-0000-0000000000c1', null)$$), 0::bigint,
       '2711: the light refusal runs before the engine');

select * from finish();
rollback;
