begin;
select plan(18);
insert into public.organizations (id, name) values ('30350000-0000-0000-0000-000000000001','Map A'), ('30350000-0000-0000-0000-000000000002','Map B');
insert into auth.users (id, email) values ('30350000-0000-0000-0000-0000000000a1','3035a@example.test'), ('30350000-0000-0000-0000-0000000000a2','3035b@example.test'), ('30350000-0000-0000-0000-0000000000a3','3035d@example.test');
insert into public.profiles (id, org_id, full_name, email, role, status) values
 ('30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000001','A','3035a@example.test','Admin','active'),
 ('30350000-0000-0000-0000-0000000000a2','30350000-0000-0000-0000-000000000002','B','3035b@example.test','Admin','active'),
 ('30350000-0000-0000-0000-0000000000a3','30350000-0000-0000-0000-000000000001','D','3035d@example.test','Admin','disabled');
select is(has_function_privilege('anon','public.write_expense_account_map(uuid,uuid,uuid,text,text,text)','execute'),false,'anon cannot write');
select is(has_function_privilege('authenticated','public.resolve_expense_account_map_operation(uuid,uuid,uuid,text,text,text)','execute'),false,'authenticated cannot resolve');
set local role service_role;
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a2','30350000-0000-0000-0000-000000000011','Travel',null,'A')$$,'42501',null,'other org denied');
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a3','30350000-0000-0000-0000-000000000011','Travel',null,'A')$$,'42501',null,'disabled denied');
select is(public.resolve_expense_account_map_operation('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000011','Travel',null,'A'),'unknown','unknown receipt');
select is(public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000011','Travel',null,'A'),'committed','create');
select is(public.resolve_expense_account_map_operation('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000011','Travel',null,'A'),'committed','resolve receipt');
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000012','Travel',null,'B')$$,'40001',null,'stale create');
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000011','Travel',null,'B')$$,'22023',null,'reused ID denied');
select is(public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000012','Travel','A','B'),'committed','update');
select is(public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000011','Travel',null,'A'),'committed','replay after update');
select is((select erp_account from public.expense_account_map where org_id='30350000-0000-0000-0000-000000000001' and account_key='Travel'),'B','replay does not undo update');
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000013','Travel','A',null)$$,'40001',null,'stale removal');
select is(public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000013','Travel','B',null),'committed','remove');
reset role;
select is((select count(*)::integer from public.audit_events where org_id='30350000-0000-0000-0000-000000000001' and action='integration.expense_account_map.atomic'),3,'one receipt per successful operation');
select throws_ok($$select public.resolve_expense_account_map_operation('30350000-0000-0000-0000-000000000002','30350000-0000-0000-0000-0000000000a2','30350000-0000-0000-0000-000000000011','Travel',null,'A')$$,'22023',null,'receipt cannot cross organisations');
create function pg_temp.reject_3035_audit() returns trigger language plpgsql as $$ begin
  if new.action = 'integration.expense_account_map.atomic' then raise exception 'forced audit failure'; end if;
  return new;
end $$;
create trigger reject_3035_audit before insert on public.audit_events for each row execute function pg_temp.reject_3035_audit();
select throws_ok($$select public.write_expense_account_map('30350000-0000-0000-0000-000000000001','30350000-0000-0000-0000-0000000000a1','30350000-0000-0000-0000-000000000014','Travel',null,'C')$$,'P0001','forced audit failure','audit failure aborts write');
select is((select count(*)::integer from public.expense_account_map where org_id='30350000-0000-0000-0000-000000000001'),0,'audit failure rolled back map');
select * from finish();
rollback;
