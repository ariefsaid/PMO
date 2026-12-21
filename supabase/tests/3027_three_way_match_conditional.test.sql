begin;
create extension if not exists pgtap;
select plan(15);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
 ('30270000-0000-0000-0000-000000000001', 'Conditional A', 'IDR', true),
 ('30270000-0000-0000-0000-000000000002', 'Conditional B', 'IDR', true);
insert into auth.users (id, email) values
 ('30270000-0000-0000-0000-000000000011', 'conditional-admin@example.com'),
 ('30270000-0000-0000-0000-000000000012', 'conditional-finance@example.com'),
 ('30270000-0000-0000-0000-000000000021', 'conditional-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
 ('30270000-0000-0000-0000-000000000011', '30270000-0000-0000-0000-000000000001', 'Admin', 'conditional-admin@example.com', 'Admin', 'active'),
 ('30270000-0000-0000-0000-000000000012', '30270000-0000-0000-0000-000000000001', 'Finance', 'conditional-finance@example.com', 'Finance', 'active'),
 ('30270000-0000-0000-0000-000000000021', '30270000-0000-0000-0000-000000000002', 'Admin B', 'conditional-other@example.com', 'Admin', 'active');
insert into auth.users (id, email) values ('30270000-0000-0000-0000-000000000013', 'conditional-field@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('30270000-0000-0000-0000-000000000013', '30270000-0000-0000-0000-000000000001', 'Field', 'conditional-field@example.com', 'Engineer', 'active', 'field_user');
create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
set local role authenticated;
select pg_temp.act_as('30270000-0000-0000-0000-000000000013');
select throws_ilike($$select set_three_way_match_settings(true, 1, 2)$$, 'LIGHT_ACCOUNT%', 'field account refused by original writer');
select throws_ilike($$select set_three_way_match_settings_guarded(true, 1, 2, null)$$, 'LIGHT_ACCOUNT%', 'field account refused by guarded writer');
select pg_temp.act_as('30270000-0000-0000-0000-000000000012');
select throws_ok($$select set_three_way_match_settings_guarded(true, 1, 2, null)$$, '42501', 'only an Admin sets the three-way match', 'non-admin refused');
select pg_temp.act_as('30270000-0000-0000-0000-000000000011');
select throws_ok($$select set_three_way_match_settings_guarded(true, 1, 2, '{"enabled":false,"quantity_tolerance_pct":"0","amount_tolerance_pct":"0"}')$$, '40001', 'three-way match settings changed', 'snapshot of missing row refused');
select throws_ok($$select set_three_way_match_settings_guarded(true, 1, 2, '{}')$$, '22023', 'invalid expected settings snapshot', 'malformed snapshot refused');
select lives_ok($$select set_three_way_match_settings_guarded(true, 1, 2, null)$$, 'first save succeeds with explicit null');
select throws_ok($$select set_three_way_match_settings_guarded(false, 3, 4, null)$$, '40001', 'three-way match settings changed', 'first save snapshot becomes stale');
select throws_ok($$select set_three_way_match_settings_guarded(false, 3, 4, '{"enabled":true,"quantity_tolerance_pct":"0","amount_tolerance_pct":"2"}')$$, '40001', 'three-way match settings changed', 'stale values refused');
select lives_ok($$select set_three_way_match_settings_guarded(false, 3, 4, '{"enabled":true,"quantity_tolerance_pct":"1.00","amount_tolerance_pct":"2.00"}')$$, 'matching snapshot writes');
select is((select quantity_tolerance_pct from org_three_way_match_settings), 3::numeric, 'successful values persisted');
select throws_ok($$select set_three_way_match_settings_guarded(true, 101, 2, '{"enabled":false,"quantity_tolerance_pct":"3","amount_tolerance_pct":"4"}')$$, '22023', 'the three-way match needs on or off and tolerances from 0 to 100 percent', 'existing input validation retained');
select lives_ok($$select set_three_way_match_settings(true, 5, 6)$$, 'legacy writer remains usable');
select throws_ok($$select set_three_way_match_settings_guarded(false, 3, 4, '{"enabled":false,"quantity_tolerance_pct":"3","amount_tolerance_pct":"4"}')$$, '40001', 'three-way match settings changed', 'legacy write invalidates snapshot');
select pg_temp.act_as('30270000-0000-0000-0000-000000000021');
select lives_ok($$select set_three_way_match_settings_guarded(false, 7, 8, null)$$, 'other tenant has independent first save');
reset role;
select is((select count(*)::int from audit_events where action = 'three_way_match.settings' and org_id = '30270000-0000-0000-0000-000000000001'), 3, 'only successful writes are audited');
select * from finish();
rollback;
