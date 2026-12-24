-- 3054: the shared checks and money reads keep a plan for the connection, and a kept plan never carries one person's answer to the next.
begin;
create extension if not exists pgtap;
select plan(7);

select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_language l on l.oid = p.prolang
   where p.pronamespace = 'public'::regnamespace and l.lanname = 'sql' and p.proname = any (array['actor_built_in_role', 'actor_holds_job_role', 'actor_is_light', 'actor_may_see_prices_now', 'actor_money_scoped', 'actor_sees_prices', 'actor_shown_prices', 'auth_org_id', 'auth_role', 'built_in_role_base', 'built_in_role_sees_prices', 'equipment_charge_org_actuals', 'equipment_hire_charges', 'get_expense_claim_approval_routes', 'get_procurement_approval_routes', 'holds_job_role', 'holds_spend_approval_authority', 'is_active_member', 'is_light_role_key', 'labour_class_for', 'labour_class_rate_for', 'labour_cost_enabled', 'money_read_is_internal', 'order_receiving_blind', 'org_hide_prices_enabled', 'org_reads_erp_ledger', 'procurement_paid_pre_tax', 'project_budget_positions', 'project_mapped_actuals', 'project_money_in_scope', 'project_pmo_positions', 'purchase_costs_as_stock', 'record_history_table', 'role_rank', 'spend_approval_line_figures', 'spend_approval_project_figures', 'spend_approvers_for_amount', 'spend_route_project_figures_core', 'spend_route_stand_ins', 'stock_issue_cost_lines_scoped'])$$,
  'no shared check or money read went back to being planned in every statement');

insert into organizations (id, name, default_currency) values
  ('30540000-0000-0000-0000-00000000000a', '3054 A', 'IDR'), ('30540000-0000-0000-0000-00000000000b', '3054 B', 'IDR');
insert into auth.users (id, email) values
  ('30540000-0000-0000-0000-0000000000a1', '3054-a@example.test'), ('30540000-0000-0000-0000-0000000000b1', '3054-b@example.test'),
  ('30540000-0000-0000-0000-0000000000a2', '3054-off@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30540000-0000-0000-0000-0000000000a1', '30540000-0000-0000-0000-00000000000a', 'A Admin', '3054-a@example.test', 'Admin', 'active'),
  ('30540000-0000-0000-0000-0000000000b1', '30540000-0000-0000-0000-00000000000b', 'B Engineer', '3054-b@example.test', 'Engineer', 'active'),
  ('30540000-0000-0000-0000-0000000000a2', '30540000-0000-0000-0000-00000000000a', 'A Off', '3054-off@example.test', 'Admin', 'disabled');
insert into projects (id, org_id, name, status, currency) values
  ('30540000-0000-0000-0000-0000000000d1', '30540000-0000-0000-0000-00000000000a', 'A project', 'Ongoing Project', 'IDR'),
  ('30540000-0000-0000-0000-0000000000d2', '30540000-0000-0000-0000-00000000000b', 'B project', 'Ongoing Project', 'IDR');

-- Eight rounds, so every plan is a kept one (the database plans the first five calls for their own values), changing person each time.
create temp table seen (who text, org uuid, role text, active boolean, projects text, positions bigint);
grant all on seen to authenticated;
do $do$
declare v record;
begin
  for i in 1..8 loop
    for v in select * from (values ('A', '30540000-0000-0000-0000-0000000000a1'), ('B', '30540000-0000-0000-0000-0000000000b1'),
                                   ('off', '30540000-0000-0000-0000-0000000000a2'), ('nobody', null)) x(who, id) loop
      perform set_config('request.jwt.claims', coalesce(json_build_object('sub', v.id, 'role', 'authenticated')::text, '{}'), true);
      perform set_config('role', 'authenticated', true);
      insert into seen select v.who, public.auth_org_id(), public.auth_role()::text, public.is_active_member(),
        (select string_agg(name, ',') from public.projects), (select count(*) from public.project_budget_positions(null));
      perform set_config('role', 'postgres', true);
    end loop;
  end loop;
end $do$;

select results_eq($$select distinct org, role, active from seen where who = 'A'$$,
  $$values ('30540000-0000-0000-0000-00000000000a'::uuid, 'Admin', true)$$, 'one person always gets their own organisation and role');
select results_eq($$select distinct org, role, active from seen where who = 'B'$$,
  $$values ('30540000-0000-0000-0000-00000000000b'::uuid, 'Engineer', true)$$, 'the next person on the connection gets theirs');
select results_eq($$select distinct projects, positions from seen where who = 'A'$$, $$values ('A project', 1::bigint)$$,
  'an Admin reads only their organisation''s projects and money');
select results_eq($$select distinct projects, positions from seen where who = 'B'$$, $$values ('B project', 0::bigint)$$,
  'an Engineer of another organisation reads their projects and no money');
select results_eq($$select distinct active, projects, positions from seen where who = 'off'$$, $$values (false, null::text, 0::bigint)$$,
  'a disabled account reads nothing');
select results_eq($$select distinct org, role, active, projects, positions from seen where who = 'nobody'$$,
  $$values (null::uuid, null::text, false, null::text, 0::bigint)$$, 'a caller with no account reads nothing');
select * from finish();
rollback;
