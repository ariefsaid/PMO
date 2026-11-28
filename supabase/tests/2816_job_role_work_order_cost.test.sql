begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id, name, default_currency, built_in_roles_enabled) values ('28160000-0000-0000-0000-0000000000c1', 'Cost read', 'IDR', true);
insert into auth.users (id, email) values ('28160000-0000-0000-0000-0000000000c2', 'cost-eng@example.com'), ('28160000-0000-0000-0000-0000000000c3', 'cost-store@example.com'), ('28160000-0000-0000-0000-0000000000c4', 'cost-site@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
 ('28160000-0000-0000-0000-0000000000c2', '28160000-0000-0000-0000-0000000000c1', 'Engineer', 'cost-eng@example.com', 'Engineer', 'active', 'engineer'),
 ('28160000-0000-0000-0000-0000000000c3', '28160000-0000-0000-0000-0000000000c1', 'Store', 'cost-store@example.com', 'Engineer', 'active', 'storekeeper'),
 ('28160000-0000-0000-0000-0000000000c4', '28160000-0000-0000-0000-0000000000c1', 'Site', 'cost-site@example.com', 'Engineer', 'active', 'site_supervisor');
insert into projects (id, org_id, name, status) values ('28160000-0000-0000-0000-0000000000c5', '28160000-0000-0000-0000-0000000000c1', 'Site', 'Ongoing Project');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select lives_ok($$select * from work_order_cost_amounts('28160000-0000-0000-0000-0000000000c5')$$, 'AC-RR-004 engineer reads the work order cost amounts');
select throws_ok($$select get_project_finances('28160000-0000-0000-0000-0000000000c5')$$, '42501', 'not authorized', 'engineer cannot read the project finances directly');
select throws_ok($$select * from project_finance_actuals('28160000-0000-0000-0000-0000000000c5')$$, '42501', 'not authorized', 'engineer cannot read the project actuals directly');
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-0000000000c3","role":"authenticated"}', true);
select throws_ok($$select * from work_order_cost_amounts('28160000-0000-0000-0000-0000000000c5')$$, '42501', 'not authorized', 'storekeeper still refused');
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-0000000000c4","role":"authenticated"}', true);
select throws_ok($$select * from work_order_cost_amounts('28160000-0000-0000-0000-0000000000c5')$$, '42501', 'not authorized', 'site supervisor still refused');
reset role;
update organizations set hide_prices_from_requesters = true where id = '28160000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select throws_ok($$select * from work_order_cost_amounts('28160000-0000-0000-0000-0000000000c5')$$, '42501', 'not authorized', 'with prices hidden the engineer is refused again');
select ok(not wo_cost_engineer_read(), 'the price-hiding rule decides for the engineer');
reset role;
update organizations set hide_prices_from_requesters = false where id = '28160000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"28160000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select ok(wo_cost_engineer_read(), 'with prices shown the engineer holds the read');
select throws_ok($$select * from work_order_cost_amounts('28160000-0000-0000-0000-0000000000c6')$$, 'P0002', 'project not found', 'an unknown project reads as not found');
select * from finish();
rollback;
