-- 3040_work_order_plan_category_partition.test.sql — MP3.12: a work order's direct budget is partitioned by cost category.
-- Migrations under test: 3040_work_order_plan_category_partition.sql (3039_work_order_cost_categories.sql provides the catalogue).
-- Proves: the nullable category column, its whole-order direct-budget check and its place in the one-figure index and the
-- audit record; the total/portion model with the unallocated part derived, never stored; owner ruling 8 (the portions of a
-- work order never exceed its whole-order direct budget, whether a portion rises or the total falls, and a refusal writes
-- nothing); org isolation and the live-category rule for new figures; an archived category stays only on an existing
-- unchanged figure; section and non-direct figures refuse a category; a cancelled work order stays frozen; the editor gates
-- of 2822 are unchanged; existing rows keep NULL and are never backfilled from the discipline.
-- Security review fixes (21 Dec 2026): the partition rule holds for direct table writes too (a constraint trigger with a
-- per-work-order lock, shared with the RPC); a portion never carries a discipline; a form deduplicates its changes
-- after it reads an empty id as none; an Engineer with the job role is held to the same rule; and the readers that sum
-- the direct budget (3042) count the total once, never the total plus its portions.
begin;
create extension if not exists pgtap;
select no_plan();

insert into organizations (id, name, default_currency) values
  ('30400000-0000-0000-0000-00000000000a', 'Partition Org A', 'IDR'),
  ('30400000-0000-0000-0000-00000000000b', 'Partition Org B', 'IDR');
insert into auth.users (id, email) values
  ('30400000-0000-0000-0000-0000000000a1', 'part-admin-a@example.com'),
  ('30400000-0000-0000-0000-0000000000a2', 'part-finance-a@example.com'),
  ('30400000-0000-0000-0000-0000000000a3', 'part-pm-a@example.com'),
  ('30400000-0000-0000-0000-0000000000a4', 'part-engineer-a@example.com'),
  ('30400000-0000-0000-0000-0000000000b1', 'part-admin-b@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('30400000-0000-0000-0000-0000000000a1', '30400000-0000-0000-0000-00000000000a', 'Partition Admin A',    'part-admin-a@example.com',    'Admin', 'active'),
  ('30400000-0000-0000-0000-0000000000a2', '30400000-0000-0000-0000-00000000000a', 'Partition Finance A',  'part-finance-a@example.com',  'Finance', 'active'),
  ('30400000-0000-0000-0000-0000000000a3', '30400000-0000-0000-0000-00000000000a', 'Partition PM A',       'part-pm-a@example.com',       'Project Manager', 'active'),
  ('30400000-0000-0000-0000-0000000000a4', '30400000-0000-0000-0000-00000000000a', 'Partition Engineer A', 'part-engineer-a@example.com', 'Engineer', 'active'),
  ('30400000-0000-0000-0000-0000000000b1', '30400000-0000-0000-0000-00000000000b', 'Partition Admin B',    'part-admin-b@example.com',    'Admin', 'active');
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-00000000000a', 'Partition Site', 'Ongoing Project', '30400000-0000-0000-0000-0000000000a3', 'IDR'),
  ('30400000-0000-0000-0000-0000000000d9', '30400000-0000-0000-0000-00000000000b', 'Partition Other Site', 'Ongoing Project', null, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30400000-0000-0000-0000-000000000401', '30400000-0000-0000-0000-00000000000a', '30400000-0000-0000-0000-0000000000d1', 'WO-P', 'Partition W1', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('30400000-0000-0000-0000-000000000402', '30400000-0000-0000-0000-00000000000a', '30400000-0000-0000-0000-0000000000d1', 'WO-Q', 'Partition W2', 'Issued', 10000, 'exclusive', 0, 'IDR'),
  ('30400000-0000-0000-0000-000000000409', '30400000-0000-0000-0000-00000000000b', '30400000-0000-0000-0000-0000000000d9', 'WO-X', 'Partition WO B', 'Issued', 10000, 'exclusive', 0, 'IDR');
-- A cancelled work order is written with triggers off: this file proves the plan freeze, not the work order create path.
-- A discipline row is written the same way, to prove a discipline figure is never given a category.
set local session_replication_role = replica;
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, cancelled_at, currency) values
  ('30400000-0000-0000-0000-000000000403', '30400000-0000-0000-0000-00000000000a', '30400000-0000-0000-0000-0000000000d1', 'WO-Z', 'Partition cancelled', 'Cancelled', 0, 'exclusive', 0, now(), 'IDR');
insert into cost_disciplines (id, org_id, code, name, archived_at) values
  ('30400000-0000-0000-0000-000000000501', '30400000-0000-0000-0000-00000000000a', 'CIV', 'Civil discipline', null);
-- The cancelled work order keeps one figure from before it was cancelled, to prove a direct update and delete stay frozen.
insert into work_order_plan_lines (id, org_id, project_id, work_order_id, kind, value) values
  ('30400000-0000-0000-0000-000000000701', '30400000-0000-0000-0000-00000000000a', '30400000-0000-0000-0000-0000000000d1',
   '30400000-0000-0000-0000-000000000403', 'direct_budget', 100);
set local session_replication_role = origin;

-- Org C turns on the built-in roles: its Engineer holds the engineer job role and is responsible for one work order.
insert into organizations (id, name, default_currency, built_in_roles_enabled) values
  ('30400000-0000-0000-0000-00000000000c', 'Partition Org C', 'IDR', true);
insert into auth.users (id, email) values
  ('30400000-0000-0000-0000-0000000000c1', 'part-admin-c@example.com'),
  ('30400000-0000-0000-0000-0000000000c4', 'part-engineer-c@example.com');
insert into profiles (id, org_id, full_name, email, role, status, built_in_role) values
  ('30400000-0000-0000-0000-0000000000c1', '30400000-0000-0000-0000-00000000000c', 'Partition Admin C',    'part-admin-c@example.com',    'Admin', 'active', null),
  ('30400000-0000-0000-0000-0000000000c4', '30400000-0000-0000-0000-00000000000c', 'Partition Engineer C', 'part-engineer-c@example.com', 'Engineer', 'active', 'engineer');
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('30400000-0000-0000-0000-0000000000d3', '30400000-0000-0000-0000-00000000000c', 'Partition Engineer Site', 'Ongoing Project', null, 'IDR');
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('30400000-0000-0000-0000-000000000404', '30400000-0000-0000-0000-00000000000c', '30400000-0000-0000-0000-0000000000d3', 'WO-E', 'Partition engineer WO', 'Issued', 10000, 'exclusive', 0, 'IDR');
update work_orders set responsible_person_id = '30400000-0000-0000-0000-0000000000c4' where id = '30400000-0000-0000-0000-000000000404';

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.act_as(uuid) to authenticated;

create temp table cat (label text primary key, id uuid, org_id uuid, updated_at timestamptz);
grant select, insert, update on cat to authenticated;
create temp table sec (label text primary key, id uuid);
grant select, insert on sec to authenticated;
create temp table pl (label text primary key, id uuid);
grant select, insert on pl to authenticated;

-- ── schema shape ────────────────────────────────────────────────────────────────────────────────
select is(
  (select data_type || ':' || is_nullable || ':' || coalesce(column_default, '<none>')
     from information_schema.columns
    where table_schema = 'public' and table_name = 'work_order_plan_lines' and column_name = 'category_id'),
  'uuid:YES:<none>',
  'the plan-line category column is a nullable uuid with no default: existing rows keep NULL');
select ok(
  exists (select 1 from pg_constraint
           where conname = 'work_order_plan_lines_category_fk' and contype = 'f'
             and conrelid = 'public.work_order_plan_lines'::regclass),
  'the category column references the work-order cost category catalogue');
select ok(
  exists (select 1 from pg_constraint
           where conname = 'work_order_plan_lines_category_whole_direct_check' and contype = 'c'
             and conrelid = 'public.work_order_plan_lines'::regclass),
  'only a whole-order direct budget figure may carry a category (table check)');
select ok(
  (select pg_get_constraintdef(oid) like '%discipline_id IS NULL%' from pg_constraint
    where conname = 'work_order_plan_lines_category_whole_direct_check'
      and conrelid = 'public.work_order_plan_lines'::regclass),
  'the table check also keeps a discipline off a portion');
select ok(
  exists (select 1 from pg_trigger t join pg_constraint c on c.oid = t.tgconstraint
           where t.tgrelid = 'public.work_order_plan_lines'::regclass and t.tgname = 'work_order_plan_lines_partition'
             and c.contype = 't' and c.condeferrable and not c.condeferred
             and t.tgtype & 28 = 28),
  'a deferrable constraint trigger checks the partition after every insert, update and delete');
select ok(
  exists (select 1 from pg_trigger t
           where t.tgrelid = 'public.work_order_plan_lines'::regclass and t.tgname = 'work_order_plan_lines_partition'
             and t.tgenabled = 'O' and t.tgtype & 1 = 1),
  'the partition trigger is enabled and runs for each row');
select ok(
  (select r.rolbypassrls or r.rolsuper from pg_proc p join pg_roles r on r.oid = p.proowner
    where p.oid = to_regprocedure('public.check_work_order_plan_partition()')),
  'the partition check runs as an owner that bypasses row access, so it sees every figure of the work order');
select ok(
  not has_function_privilege('authenticated', 'public.check_work_order_plan_partition()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.check_work_order_plan_partition()', 'EXECUTE'),
  'the partition check is never client-callable');
select ok(
  (select position('category_id' in indexdef) > 0 from pg_indexes
    where schemaname = 'public' and indexname = 'work_order_plan_lines_one_per_kind'),
  'the one-figure index keys on the category too');
select ok(
  has_column_privilege('authenticated', 'public.work_order_plan_lines', 'category_id', 'INSERT')
    and not has_column_privilege('authenticated', 'public.work_order_plan_lines', 'category_id', 'UPDATE'),
  'the form RPC may insert the category; no client may update it in place');
select ok(
  not has_function_privilege('anon', 'public.set_work_order_plan(uuid,uuid,jsonb)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.set_work_order_plan(uuid,uuid,jsonb)', 'EXECUTE'),
  'the plan form RPC keeps its 2822 grant shape');
select ok(
  (select not prosecdef from pg_proc where oid = to_regprocedure('public.set_work_order_plan(uuid,uuid,jsonb)')),
  'the plan form RPC stays a security invoker, as in 0997/2822');

-- ── fixtures: the catalogue, one section, one pre-3040-style figure ─────────────────────────────
set local role authenticated;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a1');
insert into cat (label, id, org_id, updated_at)
  select 'civ', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('CIV', 'Civil Works') r;
insert into cat (label, id, org_id, updated_at)
  select 'mec', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('MEC', 'Mechanical') r;
insert into cat (label, id, org_id, updated_at)
  select 'arc', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('ARC', 'To archive') r;
insert into cat (label, id, org_id, updated_at)
  select 'ele', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('ELE', 'Electrical') r;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000b1');
insert into cat (label, id, org_id, updated_at)
  select 'b_civ', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('CIV', 'Civil Works B') r;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000c1');
insert into cat (label, id, org_id, updated_at)
  select 'c_civ', r.id, r.org_id, r.updated_at from public.create_work_order_cost_category('CIV', 'Civil Works C') r;

select pg_temp.act_as('30400000-0000-0000-0000-0000000000a1');
-- ARC is archived before any figure names it: a new figure must refuse it.
update cat set updated_at = r.updated_at
  from (select * from public.set_work_order_cost_category_archived_if_current(
          (select id from cat where label = 'arc'), (select updated_at from cat where label = 'arc'), true)) r
 where cat.label = 'arc';

select pg_temp.act_as('30400000-0000-0000-0000-0000000000a3');
select lives_ok($$ insert into public.work_order_sections (work_order_id, code, name)
  values ('30400000-0000-0000-0000-000000000401', 'S', 'North block') $$,
  'fixture: a section on the first work order');
insert into sec (label, id)
  select 's', id from public.work_order_sections
   where work_order_id = '30400000-0000-0000-0000-000000000401' and code = 'S';

-- A figure written the pre-3040 way (no category) on the second work order, like every shipped row.
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select lives_ok($$ insert into public.work_order_plan_lines (project_id, work_order_id, kind, value, note)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000402', 'direct_budget', 550, 'tender') $$,
  'fixture: an existing-style whole-order figure on the second work order');

-- ── the total/portion model ─────────────────────────────────────────────────────────────────────
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a3');
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '1000.00'))), 1,
  'a Project Manager still writes the whole-order direct budget (2822 gates unchanged)');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(
    jsonb_build_object('kind', 'direct_budget', 'value', '600.00', 'category_id', (select id from cat where label = 'civ')),
    jsonb_build_object('kind', 'direct_budget', 'value', '50.00', 'category_id', (select id from cat where label = 'ele')))), 2,
  'Finance writes two portions of the whole-order direct budget in one call');
insert into pl (label, id)
  select 'total', id from public.work_order_plan_lines
   where work_order_id = '30400000-0000-0000-0000-000000000401' and kind = 'direct_budget'
     and section_id is null and discipline_id is null and category_id is null;
insert into pl (label, id)
  select 'civ', id from public.work_order_plan_lines
   where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'civ');
insert into pl (label, id)
  select 'ele', id from public.work_order_plan_lines
   where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'ele');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total')), '1000.00',
  'the whole-order figure without a category is the total');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'civ')), '600.00',
  'a figure naming a category is a portion of the total');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and kind = 'direct_budget'), 3,
  'the unallocated part (1000 - 600 - 50) is derived, never stored: exactly total plus portions');
select is((select org_id = '30400000-0000-0000-0000-00000000000a'::uuid
            from public.work_order_plan_lines where id = (select id from pl where label = 'civ')), true,
  'a portion is stamped with the caller organisation, like every plan figure');

-- ── owner ruling 8: the portions never exceed the total, and a refusal writes nothing ───────────
select throws_ok($qi$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '1001.00', 'category_id', (select id from cat where label = 'civ')),
      jsonb_build_object('kind', 'direct_budget', 'value', '200.00', 'category_id', (select id from cat where label = 'mec')))) $qi$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a portion rising over the total is refused');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'civ')), '600.00',
  'the refused form leaves the risen portion unchanged');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'mec')), 0,
  'the refused form writes none of its new portions (no partial write)');

select throws_ok($qf$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '500.00'))) $qf$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'the total falling below the portions is refused');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total')), '1000.00',
  'the refused form leaves the total unchanged');

select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(
    jsonb_build_object('kind', 'direct_budget', 'value', '650.00'),
    jsonb_build_object('kind', 'direct_budget', 'value', '600.00', 'category_id', (select id from cat where label = 'civ')))), 2,
  'one form may lower the total and keep the portions under it');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total')), '650.00',
  'the total and the portions moved together in one transaction');

select throws_ok($qt$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', null))) $qt$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'removing the total while portions exist is refused: it goes only after its portions');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id is null and kind = 'direct_budget'), 1,
  'the refused removal leaves the total in place');

-- ── change validation: a category names a whole-order direct budget portion ─────────────────────
select throws_ok($qa$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '1.00', 'category_id', (select id from cat where label = 'civ')),
      jsonb_build_object('kind', 'direct_budget', 'value', '2.00', 'category_id', (select id from cat where label = 'civ')))) $qa$,
  '22023', 'invalid plan changes', 'two changes for the same category in one form are refused');
select throws_ok($qa2$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '900.00', 'category_id', ''),
      jsonb_build_object('kind', 'direct_budget', 'value', '950.00'))) $qa2$,
  '22023', 'invalid plan changes', 'an empty category is no category: it duplicates the total change in the same form');
select throws_ok($qa3$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '900.00', 'section_id', ''),
      jsonb_build_object('kind', 'direct_budget', 'value', '950.00', 'section_id', null))) $qa3$,
  '22023', 'invalid plan changes', 'an empty section is no section: it duplicates the unsectioned change in the same form');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total')), '650.00',
  'the refused duplicate forms leave the total unchanged');
select throws_ok($qb$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '1.00', 'category_id', 'not-a-uuid'))) $qb$,
  '22023', 'invalid plan changes', 'a category that is not a uuid is refused');
select throws_ok($qc$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '1.00', 'section_id', (select id from sec where label = 's'),
                                          'category_id', (select id from cat where label = 'civ')))) $qc$,
  '22023', 'invalid plan changes', 'a change naming a section and a category is refused (owner ruling 7)');
select throws_ok($qd$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'crew_hours', 'value', '1.00', 'category_id', (select id from cat where label = 'civ')))) $qd$,
  '22023', 'invalid plan changes', 'a change of another kind than direct_budget never names a category');

-- ── org isolation: the category belongs to the caller's organisation ────────────────────────────
select throws_ok($qg$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '100.00', 'category_id', (select id from cat where label = 'b_civ')))) $qg$,
  '23514', 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation',
  'org A cannot partition its budget with an org B category');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'b_civ')), 0,
  'the refused cross-org portion was not written');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000b1');
select throws_ok($qh$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d9', '30400000-0000-0000-0000-000000000409',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '1000.00'),
      jsonb_build_object('kind', 'direct_budget', 'value', '100.00', 'category_id', (select id from cat where label = 'civ')))) $qh$,
  '23514', 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation',
  'org B cannot partition its budget with an org A category');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000409'), 0,
  'the refused form rolled its whole transaction back: org B kept no figure at all');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');

-- ── the archived category rule ──────────────────────────────────────────────────────────────────
select throws_ok($qr$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '100.00', 'category_id', (select id from cat where label = 'arc')))) $qr$,
  '23514', 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation',
  'a new portion cannot take an archived category');
select throws_ok($qs$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from cat where label = 'arc'), 'direct_budget', 100) $qs$,
  '23514', 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation',
  'a direct insert cannot take an archived category either');

-- an existing portion keeps its category when the category is archived later, and its value may still move
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(
    jsonb_build_object('kind', 'direct_budget', 'value', '1000.00'),
    jsonb_build_object('kind', 'direct_budget', 'value', '600.00', 'category_id', (select id from cat where label = 'civ')),
    jsonb_build_object('kind', 'direct_budget', 'value', '300.00', 'category_id', (select id from cat where label = 'mec')))), 3,
  'fixture: a third portion, with room to move');
insert into pl (label, id)
  select 'mec', id from public.work_order_plan_lines
   where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'mec');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a1');
update cat set updated_at = r.updated_at
  from (select * from public.set_work_order_cost_category_archived_if_current(
          (select id from cat where label = 'mec'), (select updated_at from cat where label = 'mec'), true)) r
 where cat.label = 'mec';
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select lives_ok($qu$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '250.00', 'category_id', (select id from cat where label = 'mec')))) $qu$,
  'an existing portion keeps its archived category while its value changes');
select is((select value::text from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'mec')), '250.00',
  'the unchanged-row portion moved its value under an archived category');

-- ── direct writes: the table rules ──────────────────────────────────────────────────────────────
select throws_ok($qv$
  insert into public.work_order_plan_lines (project_id, work_order_id, section_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from sec where label = 's'),
          (select id from cat where label = 'civ'), 'direct_budget', 100) $qv$,
  '23514', 'new row for relation "work_order_plan_lines" violates check constraint "work_order_plan_lines_category_whole_direct_check"',
  'a section figure cannot carry a category (the table check)');
select throws_ok($qw$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from cat where label = 'civ'),
          'indirect_budget', 100) $qw$,
  '23514', 'new row for relation "work_order_plan_lines" violates check constraint "work_order_plan_lines_category_whole_direct_check"',
  'a figure of another kind cannot carry a category (the table check)');
select throws_ok($qx$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from cat where label = 'b_civ'),
          'direct_budget', 100) $qx$,
  '23514', 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation',
  'a direct insert cannot take another organisation''s category');
select throws_ok($qy$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from cat where label = 'civ'),
          'direct_budget', 100) $qy$,
  '23505', 'duplicate key value violates unique constraint "work_order_plan_lines_one_per_kind"',
  'one portion per work order and category');
select throws_ok($qz$
  update public.work_order_plan_lines set category_id = (select id from cat where label = 'ele')
   where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'civ') $qz$,
  '42501', 'permission denied for table work_order_plan_lines',
  'no client can move a figure''s category: the column is not updatable');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($qk$
  update public.work_order_plan_lines set category_id = (select id from cat where label = 'ele')
   where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'civ') $qk$,
  '23514', 'WPVA_PLAN_KEY: a plan figure keeps its category',
  'even a trusted writer cannot move a figure''s category: remove the portion and add another');
set local role authenticated;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select lives_ok($ql$
  insert into public.work_order_plan_lines (project_id, work_order_id, discipline_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
          '30400000-0000-0000-0000-000000000501', 'direct_budget', 40) $ql$,
  'fixture: a discipline figure, written the pre-3040 way');
select is((select category_id is null from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and discipline_id = '30400000-0000-0000-0000-000000000501'), true,
  'a discipline figure is never given a category: nothing is backfilled from the discipline');
select throws_ok($qdc$
  insert into public.work_order_plan_lines (project_id, work_order_id, discipline_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
          '30400000-0000-0000-0000-000000000501', (select id from cat where label = 'ele'), 'direct_budget', 1) $qdc$,
  '23514', 'new row for relation "work_order_plan_lines" violates check constraint "work_order_plan_lines_category_whole_direct_check"',
  'a portion never carries a discipline (the table check)');

-- ── a cancelled work order stays frozen ─────────────────────────────────────────────────────────
select throws_ok($qo$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000403',
    jsonb_build_array(
      jsonb_build_object('kind', 'direct_budget', 'value', '1000.00'),
      jsonb_build_object('kind', 'direct_budget', 'value', '100.00', 'category_id', (select id from cat where label = 'civ')))) $qo$,
  '23514', 'WPVA_PLAN_CANCELLED: a cancelled work order''s plan is frozen',
  'a cancelled work order takes no category partition through the form RPC');
select throws_ok($qp$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000403', (select id from cat where label = 'civ'),
          'direct_budget', 100) $qp$,
  '23514', 'WPVA_PLAN_CANCELLED: a cancelled work order''s plan is frozen',
  'a cancelled work order takes no category partition through a direct write either');

-- ── the editor gates are unchanged ──────────────────────────────────────────────────────────────
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a4');
select throws_ok($qj$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '1.00', 'category_id', (select id from cat where label = 'civ')))) $qj$,
  '42501', 'not authorized',
  'an Engineer without the engineer job role still cannot write a plan figure (2822 gates)');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');

-- ── existing rows keep NULL and serve as the total ──────────────────────────────────────────────
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000402',
  jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '300.00', 'category_id', (select id from cat where label = 'civ')))), 1,
  'a portion lands on the work order whose whole-order figure was written the pre-3040 way');
select is(
  (select value::text || ':' || note || ':' || (category_id is null)::text
     from public.work_order_plan_lines
    where work_order_id = '30400000-0000-0000-0000-000000000402' and category_id is null and kind = 'direct_budget'),
  '550:tender:true',
  'the existing figure keeps its value, note and NULL category: the partition never rewrites it');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000402'), 2,
  'the second work order carries its untouched total plus one portion');

-- ── audit: the category is part of what changed ─────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '', true);
select is(
  (select (detail->'after'->>'category_id') = (select id::text from cat where label = 'civ')
          and (detail->'after'->>'value')::numeric = 600
     from public.audit_events
    where action = 'work_order_plan.insert' and entity_id = '30400000-0000-0000-0000-000000000401'
      and detail->>'plan_line_id' = (select id::text from pl where label = 'civ')),
  true,
  'a portion insert records its category and value in the audit after-image');
select is(
  (select detail->'after' ? 'category_id' and (detail->'after'->>'category_id') is null
     from public.audit_events
    where action = 'work_order_plan.insert' and entity_id = '30400000-0000-0000-0000-000000000401'
      and detail->>'plan_line_id' = (select id::text from pl where label = 'total')),
  true,
  'the total insert records the category key as null: the field is always part of the record');
select is(
  (select (detail->'before'->>'value')::numeric = 300 and (detail->'after'->>'value')::numeric = 250
          and (detail->'before'->>'category_id') = (detail->'after'->>'category_id')
          and (detail->'after'->>'category_id') = (select id::text from cat where label = 'mec')
     from public.audit_events
    where action = 'work_order_plan.update' and entity_id = '30400000-0000-0000-0000-000000000401'
      and detail->>'plan_line_id' = (select id::text from pl where label = 'mec')),
  true,
  'a portion update records the value change and the unchanged category in before and after');

-- ── a portion is removed by naming its category ─────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', null, 'category_id', (select id from cat where label = 'ele')))), 1,
  'removing a portion names its category: the total is not what the change addresses');
select is((select count(*)::int from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id = (select id from cat where label = 'ele')), 0,
  'the portion row is gone');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total')), '1000.00',
  'the total survives a portion removal');
reset role;
select set_config('request.jwt.claims', '', true);
select is(
  (select (detail->'before'->>'category_id') = (select id::text from cat where label = 'ele')
     from public.audit_events
    where action = 'work_order_plan.delete' and entity_id = '30400000-0000-0000-0000-000000000401'
      and detail->>'plan_line_id' = (select id::text from pl where label = 'ele')),
  true,
  'a portion delete records the category in the audit before-image');

-- ── direct table writes are held to owner ruling 8 too (security review, finding 1) ─────────────
-- A client may PATCH or DELETE a plan row without the form RPC (0997 grants UPDATE (value, note) and DELETE). The
-- constraint trigger re-checks the work order after each such statement. State here: total 1000, portions CIV 600 and
-- MEC 250 (MEC archived since), and one discipline figure of 40 that is not part of the partition.
set local role authenticated;
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select throws_ok($dw1$
  update public.work_order_plan_lines set value = 800 where id = (select id from pl where label = 'civ') $dw1$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct update raising a portion over the total is refused');
select is((select value from public.work_order_plan_lines where id = (select id from pl where label = 'civ')), 600::numeric,
  'the refused direct update leaves the portion at 600');
select throws_ok($dw2$
  update public.work_order_plan_lines set value = 800 where id = (select id from pl where label = 'total') $dw2$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct update lowering the total below its portions (850) is refused');
select is((select value from public.work_order_plan_lines where id = (select id from pl where label = 'total')), 1000::numeric,
  'the refused direct update leaves the total at 1000');
select throws_ok($dw3$
  delete from public.work_order_plan_lines where id = (select id from pl where label = 'total') $dw3$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct delete of the total while portions exist is refused');
select is((select count(*)::int from public.work_order_plan_lines where id = (select id from pl where label = 'total')), 1,
  'the refused direct delete leaves the total in place');
select throws_ok($dw4$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401', (select id from cat where label = 'ele'),
          'direct_budget', 151) $dw4$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct insert of a portion over the room left (150) is refused');
select lives_ok($dw5$
  delete from public.work_order_plan_lines where id = (select id from pl where label = 'mec') $dw5$,
  'a direct delete of a portion is allowed: the portions only fall');
select is((select coalesce(sum(value), 0) from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and category_id is not null), 600::numeric,
  'after the portion delete the portions sum to 600');
select lives_ok($dw6$
  update public.work_order_plan_lines set value = 600 where id = (select id from pl where label = 'total') $dw6$,
  'a direct update may lower the total to exactly the sum of its portions');
select lives_ok($dw7$
  update public.work_order_plan_lines set value = value
   where work_order_id = '30400000-0000-0000-0000-000000000401' and kind = 'direct_budget' $dw7$,
  'a statement touching the total, a portion and a discipline figure at once is checked on its result');
select is((select string_agg(coalesce(category_id::text, discipline_id::text, 'total') || '=' || value::text, ', '
                             order by category_id nulls first, discipline_id nulls first)
             from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000401' and kind = 'direct_budget'),
  'total=600, 30400000-0000-0000-0000-000000000501=40, ' || (select id::text from cat where label = 'civ') || '=600.00',
  'the checked statement kept every figure: total 600, the CIV portion 600, the discipline figure 40');

-- The form checks once every change is applied, whatever their order: the trigger waits for the end of the form.
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d1', '30400000-0000-0000-0000-000000000401',
  jsonb_build_array(
    jsonb_build_object('kind', 'direct_budget', 'value', '500.00'),
    jsonb_build_object('kind', 'direct_budget', 'value', '400.00', 'category_id', (select id from cat where label = 'civ')))), 2,
  'one form may lower the total below the old portions when it lowers the portions after it');
select is((select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'total'))
          || '/' || (select value::text from public.work_order_plan_lines where id = (select id from pl where label = 'civ')),
  '500.00/400.00', 'the total and the portion both moved');
select throws_ok($dw8$
  update public.work_order_plan_lines set value = 501 where id = (select id from pl where label = 'civ') $dw8$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'after a form, a direct write is checked straight away again (the form does not leave the check deferred)');

-- A figure may move between sections (1170 grants UPDATE (section_id)). Moving the total into a section takes it away
-- from its portions, so it is refused like a delete.
select throws_ok($dw11$
  update public.work_order_plan_lines set section_id = (select id from sec where label = 's')
   where id = (select id from pl where label = 'total') $dw11$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct move of the total into a section while portions exist is refused');
select is((select section_id from public.work_order_plan_lines where id = (select id from pl where label = 'total')), null::uuid,
  'the refused move leaves the total without a section');

-- A client may defer the check inside its own transaction. It still runs when the client sets it immediate again
-- (and at commit, which this one-transaction file cannot reach).
select lives_ok($dw12$
  do $d$ begin
    set constraints public.work_order_plan_lines_partition deferred;
    update public.work_order_plan_lines set value = 900 where id = (select id from pl where label = 'civ');
    update public.work_order_plan_lines set value = 400 where id = (select id from pl where label = 'civ');
    set constraints public.work_order_plan_lines_partition immediate;
  end $d$ $dw12$,
  'a client that defers the check may pass through a breach it repairs before the check runs');
select throws_ok($dw13$
  do $d$ begin
    set constraints public.work_order_plan_lines_partition deferred;
    update public.work_order_plan_lines set value = 900 where id = (select id from pl where label = 'civ');
    set constraints public.work_order_plan_lines_partition immediate;
  end $d$ $dw13$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a client that defers the check and leaves a breach is refused when the check runs');
select is((select value from public.work_order_plan_lines where id = (select id from pl where label = 'civ')), 400::numeric,
  'the refused deferred breach wrote nothing');

-- A portion needs a total: a work order without a direct budget takes no portion.
select pg_temp.act_as('30400000-0000-0000-0000-0000000000b1');
select throws_ok($dw14$
  insert into public.work_order_plan_lines (project_id, work_order_id, category_id, kind, value)
  values ('30400000-0000-0000-0000-0000000000d9', '30400000-0000-0000-0000-000000000409', (select id from cat where label = 'b_civ'),
          'direct_budget', 0) $dw14$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'a direct insert of a portion on a work order with no total is refused, even a portion of zero');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');

-- A cancelled work order: a direct update and a direct delete stay frozen.
select throws_ok($dw9$
  update public.work_order_plan_lines set value = 50 where id = '30400000-0000-0000-0000-000000000701' $dw9$,
  '23514', 'WPVA_PLAN_CANCELLED: a cancelled work order''s plan is frozen',
  'a direct update on a cancelled work order is refused');
select throws_ok($dw10$
  delete from public.work_order_plan_lines where id = '30400000-0000-0000-0000-000000000701' $dw10$,
  '23514', 'WPVA_PLAN_CANCELLED: a cancelled work order''s plan is frozen',
  'a direct delete on a cancelled work order is refused');
select is((select value from public.work_order_plan_lines where id = '30400000-0000-0000-0000-000000000701'), 100::numeric,
  'the cancelled work order keeps its figure');

-- ── an Engineer with the engineer job role is held to the same rule (2822 gates unchanged) ───────
select pg_temp.act_as('30400000-0000-0000-0000-0000000000c4');
select is(public.set_work_order_plan('30400000-0000-0000-0000-0000000000d3', '30400000-0000-0000-0000-000000000404',
  jsonb_build_array(
    jsonb_build_object('kind', 'direct_budget', 'value', '1000.00'),
    jsonb_build_object('kind', 'direct_budget', 'value', '400.00', 'category_id', (select id from cat where label = 'c_civ')))), 2,
  'the engineer writes a total and a portion within it on a work order they are responsible for');
select throws_ok($en1$
  select public.set_work_order_plan('30400000-0000-0000-0000-0000000000d3', '30400000-0000-0000-0000-000000000404',
    jsonb_build_array(jsonb_build_object('kind', 'direct_budget', 'value', '1000.01', 'category_id', (select id from cat where label = 'c_civ')))) $en1$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'the engineer''s form raising the portion over the total is refused');
select throws_ok($en2$
  update public.work_order_plan_lines set value = 1200
   where work_order_id = '30400000-0000-0000-0000-000000000404' and category_id is not null $en2$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'the engineer''s direct update raising the portion over the total is refused');
select throws_ok($en3$
  delete from public.work_order_plan_lines
   where work_order_id = '30400000-0000-0000-0000-000000000404' and category_id is null $en3$,
  '23514', 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first',
  'the engineer''s direct delete of the total under a portion is refused');
select is((select string_agg(value::text, '/' order by category_id nulls first) from public.work_order_plan_lines
            where work_order_id = '30400000-0000-0000-0000-000000000404'), '1000.00/400.00',
  'the engineer''s work order keeps its total and its portion');

-- ── the readers count the total once (3042, security review finding 2) ───────────────────────────
-- The second work order carries its total of 550 and one portion of 300. Summed with the portion it would read 850.
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a3');
select lives_ok($rd0$ insert into public.work_order_sections (work_order_id, code, name)
  values ('30400000-0000-0000-0000-000000000402', 'T', 'South block') $rd0$,
  'fixture: a section on the second work order, so the section roll-up returns its unsectioned row');
select pg_temp.act_as('30400000-0000-0000-0000-0000000000a2');
select is(
  (select e->>'plan' from jsonb_array_elements(public.work_order_dashboard_costs(array['30400000-0000-0000-0000-0000000000d1']::uuid[])) e
    where e->>'workOrderId' = '30400000-0000-0000-0000-000000000402'),
  '550.00', 'the work-order board plan is the total, not the total plus its portions (project list)');
select is(
  (select e->>'plan' from jsonb_array_elements(public.work_order_dashboard_costs(null)) e
    where e->>'workOrderId' = '30400000-0000-0000-0000-000000000402'),
  '550.00', 'the work-order board plan is the total, not the total plus its portions (every project)');
select is(
  (select r.direct_budget from public.work_order_section_rollup('30400000-0000-0000-0000-000000000402') r where r.section_id is null),
  550::numeric, 'the section roll-up''s unsectioned direct budget is the total, not the total plus its portions');
select is(
  (select sum((e->>'value')::numeric) from jsonb_array_elements(
     public.project_work_order_panels('30400000-0000-0000-0000-0000000000d1', true)->'planLines') e
    where e->>'work_order_id' = '30400000-0000-0000-0000-000000000402' and e->>'kind' = 'direct_budget'
      and e->>'category_id' is null),
  550::numeric, 'the project panels read marks the total: its rows without a category sum to the total');
select is(
  (select e->>'category_id' from jsonb_array_elements(
     public.project_work_order_panels('30400000-0000-0000-0000-0000000000d1', true)->'planLines') e
    where e->>'work_order_id' = '30400000-0000-0000-0000-000000000402' and e->>'value' = '300.00'),
  (select id::text from cat where label = 'civ'),
  'the project panels read marks a portion with its category, so the page never adds it to the total');
select is(
  (select sum((e->>'value')::numeric) from jsonb_array_elements(
     public.get_projects_plan_actual_sources(array['30400000-0000-0000-0000-0000000000d1']::uuid[])
       ->'30400000-0000-0000-0000-0000000000d1'->'plans'->'data') e
    where e->>'work_order_id' = '30400000-0000-0000-0000-000000000402' and e->>'kind' = 'direct_budget'
      and e->>'category_id' is null),
  550::numeric, 'the management pack read marks the total: its rows without a category sum to the total');
select is(
  (select e->>'category_id' from jsonb_array_elements(
     public.get_projects_plan_actual_sources(array['30400000-0000-0000-0000-0000000000d1']::uuid[])
       ->'30400000-0000-0000-0000-0000000000d1'->'plans'->'data') e
    where e->>'work_order_id' = '30400000-0000-0000-0000-000000000402' and e->>'value' = '300.00'),
  (select id::text from cat where label = 'civ'),
  'the management pack read marks a portion with its category');
reset role;
select set_config('request.jwt.claims', '', true);

select * from finish();
rollback;
