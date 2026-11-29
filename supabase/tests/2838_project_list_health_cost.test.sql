-- 2838: the cheaper project_list_health returns exactly what the 2837 body returned, per role and per ledger basis.
-- The previous body is copied into pg_temp below and compared on the same fixture.
begin;
select plan(34);

insert into organizations (id, name, default_currency) values ('28380000-0000-0000-0000-000000000001', 'Other org', 'USD');
insert into auth.users (id, email) values ('28380000-0000-0000-0000-000000000002', 'cost-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28380000-0000-0000-0000-000000000002', '28380000-0000-0000-0000-000000000001', 'Other admin', 'cost-other@example.test', 'Admin', 'active');
update external_org_bindings set status = 'disconnected' where org_id = '00000000-0000-0000-0000-000000000001';
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('28380000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'Cost own over', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a2', 'IDR'),
  ('28380000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 'Cost other under', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a5', 'IDR'),
  ('28380000-0000-0000-0000-000000000016', '00000000-0000-0000-0000-000000000001', 'Cost own near risk', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a2', 'IDR'),
  ('28380000-0000-0000-0000-000000000017', '00000000-0000-0000-0000-000000000001', 'Cost no budget', 'Internal Project', '00000000-0000-0000-0000-0000000000a2', 'IDR'),
  ('28380000-0000-0000-0000-000000000018', '00000000-0000-0000-0000-000000000001', 'Cost foreign budget', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a2', 'IDR');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('28380000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000011', 1, 'v1', 'Draft', 'IDR'),
  ('28380000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000011', 2, 'v2', 'Draft', 'IDR'),
  ('28380000-0000-0000-0000-000000000023', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000012', 1, 'v1', 'Draft', 'IDR'),
  ('28380000-0000-0000-0000-000000000024', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000016', 1, 'v1', 'Draft', 'IDR'),
  ('28380000-0000-0000-0000-000000000025', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 1, 'v1', 'Draft', 'USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000021', 'Labor', 40),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000022', 'Labor', 100.25),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000022', 'Materials', 0),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000023', 'Labor', 5000),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000024', 'Labor', 100),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000025', 'Labor', 100);
update budget_versions set status = 'Active' where id in ('28380000-0000-0000-0000-000000000022',
  '28380000-0000-0000-0000-000000000023','28380000-0000-0000-0000-000000000024','28380000-0000-0000-0000-000000000025');
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  ('28380000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000001', 'Over purchase', 'Ordered', 120.50, '28380000-0000-0000-0000-000000000011', 'IDR', 'Labor', '00000000-0000-0000-0000-0000000000a2'),
  ('28380000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-000000000001', 'Near purchase', 'Ordered', 95, '28380000-0000-0000-0000-000000000016', 'IDR', 'Labor', '00000000-0000-0000-0000-0000000000a2'),
  ('28380000-0000-0000-0000-000000000033', '00000000-0000-0000-0000-000000000001', 'Other purchase', 'Ordered', 10, '28380000-0000-0000-0000-000000000012', 'IDR', 'Labor', '00000000-0000-0000-0000-0000000000a5');
insert into payments (org_id, procurement_id, status, date, amount, currency) values
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000031', 'Paid', '2026-10-10', 120.50, 'IDR'),
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000033', 'Paid', '2026-10-10', 10, 'IDR');
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  ('28380000-0000-0000-0000-000000000034', '00000000-0000-0000-0000-000000000001', 'Mixed currency purchase', 'Ordered', 10, '28380000-0000-0000-0000-000000000017', 'IDR', 'Labor', '00000000-0000-0000-0000-0000000000a2');
insert into payments (org_id, procurement_id, status, date, amount, currency) values
  ('00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000034', 'Paid', '2026-10-10', 10, 'USD');
-- milestones: input percentage, direct leaf task, task through a live group, only an archived task, only a parent
-- whose child is live, zero weight, and a group that is archived
insert into project_milestones (id, org_id, project_id, name, weight, sort_order, input_pct) values
  ('28380000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000011', 'Input', 1, 1, 50),
  ('28380000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000012', 'Direct task', 1, 1, null),
  ('28380000-0000-0000-0000-000000000043', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000016', 'Group task', 1, 1, null),
  ('28380000-0000-0000-0000-000000000044', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000017', 'Archived only', 1, 1, null),
  ('28380000-0000-0000-0000-000000000045', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Parent only', 1, 1, null),
  ('28380000-0000-0000-0000-000000000046', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Archived group', 1, 2, null);
insert into task_groups (id, org_id, project_id, name, milestone_id, archived_at) values
  ('28380000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000016', 'Live group', '28380000-0000-0000-0000-000000000043', null),
  ('28380000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Dead group', '28380000-0000-0000-0000-000000000046', now());
insert into tasks (id, org_id, project_id, name, milestone_id, task_group_id, archived_at, parent_task_id) values
  ('28380000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000012', 'Direct', '28380000-0000-0000-0000-000000000042', null, null, null),
  ('28380000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000016', 'Grouped', null, '28380000-0000-0000-0000-000000000051', null, null),
  ('28380000-0000-0000-0000-000000000063', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000017', 'Archived', '28380000-0000-0000-0000-000000000044', null, now(), null),
  ('28380000-0000-0000-0000-000000000064', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Parent', '28380000-0000-0000-0000-000000000045', null, null, null),
  ('28380000-0000-0000-0000-000000000066', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Grouped dead', null, '28380000-0000-0000-0000-000000000052', null, null);
insert into tasks (id, org_id, project_id, name, parent_task_id) values
  ('28380000-0000-0000-0000-000000000065', '00000000-0000-0000-0000-000000000001', '28380000-0000-0000-0000-000000000018', 'Child', '28380000-0000-0000-0000-000000000064');

create function pg_temp.prev_health()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
           public.is_active_member() active, public.actor_money_scoped() money_scoped
  ), money_projects as materialized (
    select public.actor_money_projects() id where (select money_scoped from caller)
  ), visible as materialized (
    select p.id, p.currency
    from public.projects p cross join caller c
    where c.active and p.org_id = c.org_id and p.archived_at is null
      and (p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project')
  ), scoped as materialized (
    select p.* from visible p cross join caller c
    where c.role in ('Admin','Executive','Project Manager','Finance')
      and (not c.money_scoped or p.id in (select id from money_projects))
      and (select public.actor_is_light()) is not true
  ), availability as materialized (
    select * from public.project_list_money_availability((select coalesce(array_agg(id), '{}'::uuid[]) from scoped))
  ), milestone_signal as (
    select m.id, m.project_id, m.weight,
      (m.input_pct is not null or count(t.id) > 0) has_signal
    from public.project_milestones m join visible p on p.id = m.project_id
    left join public.tasks t on (t.milestone_id = m.id or exists (
      select 1 from public.task_groups g where g.id = t.task_group_id and g.milestone_id = m.id and g.archived_at is null))
      and t.archived_at is null and not exists (
        select 1 from public.tasks child where child.parent_task_id = t.id and child.archived_at is null and child.tombstoned_at is null)
    group by m.id
  ), delivery as (
    select project_id, bool_or(has_signal) and sum(weight) <> 0 has_delivery
    from milestone_signal group by project_id
  ), positions as materialized (
    select x.* from public.project_budget_positions((select coalesce(array_agg(id), '{}'::uuid[]) from scoped)) x
  ), active_budget as (
    select v.project_id,
           count(li.id) filter (where li.budgeted_amount is null or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) = 0 readable,
           sum(li.budgeted_amount) amount
    from public.budget_versions v
    join scoped p on p.id = v.project_id
    left join public.budget_line_items li on li.budget_version_id = v.id and li.org_id = v.org_id
    where v.status = 'Active'
    group by v.project_id
  ), facts as (
  select p.id, x.currency, x.budget_currency,
         coalesce(x.currency = p.currency and x.budget_currency = p.currency and x.at_risk, false) at_risk,
         coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
             then round(x.spent::numeric / x.active_budget_amount::numeric * 100) > 100
                  and abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
             else false end else false end, false) over_budget
         ,coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
               then abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
               else false end else false end, false) has_budget_used
  from scoped p join positions x on x.project_id = p.id
  left join active_budget b on b.project_id = p.id
  )
  select coalesce(jsonb_object_agg(v.id, jsonb_build_object('currency', f.currency, 'budget_currency', f.budget_currency,
    'at_risk', coalesce(f.at_risk, false), 'over_budget', coalesce(f.over_budget, false),
    'has_budget', coalesce(a.has_budget, false), 'has_budget_used', coalesce(f.has_budget_used, false), 'has_actual', coalesce(a.has_actual, false),
    'restricted', coalesce(a.restricted, false), 'has_delivery', coalesce(d.has_delivery, false))), '{}'::jsonb)
  from visible v left join facts f on f.id = v.id
  left join availability a on a.project_id = v.id left join delivery d on d.project_id = v.id
$$;
grant execute on function pg_temp.prev_health() to authenticated;

-- Document basis (the fixture disconnected the ledger binding)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Executive reads the list health');
select is(public.project_list_health(), pg_temp.prev_health(), 'Executive document basis: old body = new body');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000011'->>'over_budget')::boolean, true, 'Spending above the latest Active budget is over budget');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000016'->>'at_risk')::boolean, true, 'Spending at 95 percent of budget is at risk');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000016'->>'has_delivery')::boolean, true, 'A live group task is a delivery signal');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000017'->>'has_delivery')::boolean, false, 'An archived task gives no signal');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Manager document basis: old body = new body');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000012'->>'has_budget')::boolean, false, 'Manager sees no budget of another manager project');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000012'->>'has_actual')::boolean, false, 'Manager sees no spending of another manager project');
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000011'->>'has_actual')::boolean, true, 'Manager sees spending of an own project');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Finance document basis: old body = new body');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Admin document basis: old body = new body');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Engineer document basis: old body = new body');
select ok(not exists (select 1 from jsonb_each(public.project_list_health()) e where (e.value->>'has_budget')::boolean or (e.value->>'has_actual')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean), 'Engineer receives no money health facts');
set local request.jwt.claims = '{"sub":"28380000-0000-0000-0000-000000000002","role":"authenticated"}';
select is(public.project_list_health(), '{}'::jsonb, 'Other organisation sees none of these projects');
reset role;
-- Accounting-ledger basis keeps the engines. (A caller with hidden prices is never in the four money roles:
-- the profile role follows the built-in role, so that fallback to the definer helper is defensive only.)
update external_org_bindings set status = 'active' where org_id = '00000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Executive ledger basis: old body = new body');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Manager ledger basis: old body = new body');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Finance ledger basis: old body = new body');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.project_list_health(), pg_temp.prev_health(), 'Admin ledger basis: old body = new body');
reset role;
-- A Finance account whose prices are hidden: the profile role stays Finance while its built-in role is one that
-- does not see prices (written with triggers off, since the role normally follows the built-in role).
update organizations set hide_prices_from_requesters = true where id = '00000000-0000-0000-0000-000000000001';
set local session_replication_role = replica;
update profiles set built_in_role = 'quantity_surveyor' where id = '00000000-0000-0000-0000-0000000000a3';
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000011'->>'has_budget')::boolean, true, 'Hidden-price ledger basis: an Executive who sees prices still reads the budget fact');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.actor_shown_prices(), false, 'Hidden-price ledger basis: the Finance caller is a money role whose prices are hidden');
select ok(public.project_list_health() <> '{}'::jsonb and not exists (
  select 1 from jsonb_each(public.project_list_health()) e
   where (e.value->>'has_budget')::boolean or (e.value->>'has_budget_used')::boolean or (e.value->>'has_actual')::boolean
      or (e.value->>'restricted')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean
      or e.value->>'currency' is not null), 'Hidden-price ledger basis: the list read gives no money availability or figures');
select is((select count(*)::integer from public.project_list_money_availability(array['28380000-0000-0000-0000-000000000011'::uuid, '28380000-0000-0000-0000-000000000016'::uuid])), 0, 'Hidden-price ledger basis: the availability helper returns nothing');
reset role;
update external_org_bindings set status = 'disconnected' where org_id = '00000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((public.project_list_health()->'28380000-0000-0000-0000-000000000011'->>'has_budget')::boolean, true, 'Hidden-price document basis: an Executive who sees prices still reads the budget fact');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.actor_shown_prices(), false, 'Hidden-price document basis: the Finance caller is a money role whose prices are hidden');
select ok(public.project_list_health() <> '{}'::jsonb and not exists (
  select 1 from jsonb_each(public.project_list_health()) e
   where (e.value->>'has_budget')::boolean or (e.value->>'has_budget_used')::boolean or (e.value->>'has_actual')::boolean
      or (e.value->>'restricted')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean
      or e.value->>'currency' is not null), 'Hidden-price document basis: the list read gives no money availability or figures');
select is((select count(*)::integer from public.project_list_money_availability(array['28380000-0000-0000-0000-000000000011'::uuid, '28380000-0000-0000-0000-000000000016'::uuid])), 0, 'Hidden-price document basis: the availability helper returns nothing');
reset role;
-- A field (light) account in a money role: the profile role stays Admin, the built-in role is the light foreman.
reset role;
set local session_replication_role = replica;
update profiles set built_in_role = 'foreman' where id = '00000000-0000-0000-0000-0000000000a5';
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.actor_is_light(), true, 'Light: the Admin-role caller is a field account');
select ok(not exists (
  select 1 from jsonb_each(public.project_list_health()) e
   where (e.value->>'has_budget')::boolean or (e.value->>'has_budget_used')::boolean or (e.value->>'has_actual')::boolean
      or (e.value->>'restricted')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean
      or e.value->>'currency' is not null), 'Light: the list read gives a field account no money availability or figures');
select throws_ok($$select * from public.project_list_money_availability(array['28380000-0000-0000-0000-000000000011'::uuid])$$, '42501', null, 'Light: the availability helper refuses a field account');
-- anon
reset role;
select is(has_function_privilege('anon', 'public.project_list_health()', 'execute'), false, 'Anon cannot execute the list read');
select is(has_function_privilege('anon', 'public.project_list_money_availability(uuid[])', 'execute'), false, 'Anon cannot execute the availability helper');
set local role anon;
select throws_ok($$select public.project_list_health()$$, '42501', null, 'Anon is refused by the list read');
select throws_ok($$select * from public.project_list_money_availability(array['28380000-0000-0000-0000-000000000011'::uuid])$$, '42501', null, 'Anon is refused by the availability helper');
reset role;
select * from finish();
rollback;
