-- 3151_save_procurement_line_planning.test.sql — #2996: a purchase's line planning is saved in one all-or-nothing call.
-- Migration under test: 3151_save_procurement_line_planning.sql. Isolated organisations, UUID prefix 31510000-….
-- Every refusal asserts the errcode AND the message: they must be the single-line functions' own.
--
-- MUTATION CHECKS (each must turn this file RED, then be restored):
--   1. Catch the refusal inside the planning loop and carry on -> 'one refused category refuses the whole batch' goes red.
--   2. Make the function SECURITY DEFINER                      -> 'the batch runs with the caller''s own rights' goes red.
begin;
select plan(18);

insert into organizations (id, name, default_currency) values
  ('31510000-0000-0000-0000-00000000000a', 'Batch Planning Org', 'IDR'), ('31510000-0000-0000-0000-00000000000b', 'Batch Other Org', 'IDR');
update organizations set purchase_line_planning = true where id::text like '31510000-%';
insert into auth.users (id, email) values
  ('31510000-0000-0000-0000-0000000000a3', 'pm@plan3151.example'), ('31510000-0000-0000-0000-0000000000a4', 'req@plan3151.example'),
  ('31510000-0000-0000-0000-0000000000a5', 'eng@plan3151.example'), ('31510000-0000-0000-0000-0000000000b1', 'admin@other3151.example');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31510000-0000-0000-0000-0000000000a3', '31510000-0000-0000-0000-00000000000a', 'PM 3151', 'pm@plan3151.example', 'Project Manager', 'active'),
  ('31510000-0000-0000-0000-0000000000a4', '31510000-0000-0000-0000-00000000000a', 'Requester 3151', 'req@plan3151.example', 'Engineer', 'active'),
  ('31510000-0000-0000-0000-0000000000a5', '31510000-0000-0000-0000-00000000000a', 'Engineer 3151', 'eng@plan3151.example', 'Engineer', 'active'),
  ('31510000-0000-0000-0000-0000000000b1', '31510000-0000-0000-0000-00000000000b', 'Other admin 3151', 'admin@other3151.example', 'Admin', 'active');
insert into projects (id, org_id, name, status, project_manager_id) values
  ('31510000-0000-0000-0000-0000000000d1', '31510000-0000-0000-0000-00000000000a', 'Site one', 'Ongoing Project', '31510000-0000-0000-0000-0000000000a3'),
  ('31510000-0000-0000-0000-0000000000d2', '31510000-0000-0000-0000-00000000000a', 'Site two', 'Ongoing Project', '31510000-0000-0000-0000-0000000000a3');
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount) values
  ('31510000-0000-0000-0000-000000000401', '31510000-0000-0000-0000-00000000000a', '31510000-0000-0000-0000-0000000000d1', 'Own work order', 'Issued', 10000, 'exclusive', 0),
  ('31510000-0000-0000-0000-000000000402', '31510000-0000-0000-0000-00000000000a', '31510000-0000-0000-0000-0000000000d2', 'Other project', 'Issued', 10000, 'exclusive', 0);
insert into cost_disciplines (id, org_id, code, name) values
  ('31510000-0000-0000-0000-000000000501', '31510000-0000-0000-0000-00000000000a', 'CIV', 'Civil');
insert into purchase_line_categories (id, org_id, name, archived_at) values
  ('31510000-0000-0000-0000-0000000000c1', '31510000-0000-0000-0000-00000000000a', 'Batch category', null),
  ('31510000-0000-0000-0000-0000000000c2', '31510000-0000-0000-0000-00000000000a', 'Batch retired', now());
insert into procurements (id, org_id, title, project_id, requested_by_id, status) values
  ('31510000-0000-0000-0000-000000000601', '31510000-0000-0000-0000-00000000000a', 'Batch purchase', '31510000-0000-0000-0000-0000000000d1', '31510000-0000-0000-0000-0000000000a4', 'Draft');
insert into procurement_items (id, org_id, procurement_id, name, quantity, rate) values
  ('31510000-0000-0000-0000-000000000611', '31510000-0000-0000-0000-00000000000a', '31510000-0000-0000-0000-000000000601', 'Line one', 1, 10),
  ('31510000-0000-0000-0000-000000000612', '31510000-0000-0000-0000-00000000000a', '31510000-0000-0000-0000-000000000601', 'Line two', 1, 10);

create function pg_temp.act_as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- How many of the purchase's planning values are set: 0 means nothing was saved. Read as the test owner, past the caller's row rules.
create function pg_temp.planned() returns integer language sql security definer as $$
  select (select count(category_id) + count(needed_by) + count(work_order_id) + count(discipline_id)
            from public.procurement_items where procurement_id = '31510000-0000-0000-0000-000000000601')::int
       + (select count(needed_by) from public.procurements where id = '31510000-0000-0000-0000-000000000601')::int;
$$;

-- The function itself: the caller's rights only.
select is((select prosecdef from pg_proc where oid = 'public.save_procurement_line_planning(jsonb,jsonb,jsonb)'::regprocedure), false,
  'the batch runs with the caller''s own rights');
select is(has_function_privilege('anon', 'public.save_procurement_line_planning(jsonb,jsonb,jsonb)', 'execute'), false,
  'a signed-out caller cannot run the batch');

set local role authenticated;
select pg_temp.act_as('31510000-0000-0000-0000-0000000000a4');

-- One invalid line among valid ones: nothing is saved, and the refusal is the single-line function's.
select throws_ok($$select public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000611","category_id":"31510000-0000-0000-0000-0000000000c1","needed_by":"2027-03-01"},
    {"item_id":"31510000-0000-0000-0000-000000000612","category_id":"31510000-0000-0000-0000-0000000000c2","needed_by":"2027-03-02"}]')$$,
  '42501', 'Category is not available', 'one refused category refuses the whole batch');
select is(pg_temp.planned(), 0, 'and the valid line before it is not saved');

-- The last step refuses after the categories, the line dates and the order date were written: they all go back.
select throws_ok($$select public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000611","category_id":"31510000-0000-0000-0000-0000000000c1","needed_by":"2027-03-01"}]',
  '[{"item_id":"31510000-0000-0000-0000-000000000611","work_order_id":"31510000-0000-0000-0000-000000000401","discipline_id":null},
    {"item_id":"31510000-0000-0000-0000-000000000612","work_order_id":"31510000-0000-0000-0000-000000000402","discipline_id":null}]',
  '{"procurement_id":"31510000-0000-0000-0000-000000000601","needed_by":"2027-04-01","lines":[]}')$$,
  '23514', 'COST_WO_PROJECT: the work order belongs to another project', 'one refused work order refuses the whole batch');
select is(pg_temp.planned(), 0, 'and no category, date, order date or work order is saved');

-- A malformed line is refused, never read as "clear this value".
select throws_ok($$select public.save_procurement_line_planning('[{"item_id":"31510000-0000-0000-0000-000000000611","needed_by":"2027-03-01"}]')$$,
  '22023', null, 'a planning line without its category key is refused');
select throws_ok($$select public.save_procurement_line_planning('[]', '[{"item_id":"31510000-0000-0000-0000-000000000611","work_order_id":null}]')$$,
  '22023', null, 'an attribution line without its discipline key is refused');

-- A role that may not write: another engineer, for each kind of value, and another organisation.
select pg_temp.act_as('31510000-0000-0000-0000-0000000000a5');
select throws_ok($$select public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000611","category_id":"31510000-0000-0000-0000-0000000000c1","needed_by":null}]')$$,
  '42501', 'Line planning is not permitted', 'an engineer who did not request the purchase cannot set a category');
select throws_ok($$select public.save_procurement_line_planning('[]',
  '[{"item_id":"31510000-0000-0000-0000-000000000611","work_order_id":"31510000-0000-0000-0000-000000000401","discipline_id":null}]')$$,
  '42501', 'you cannot change the work order or discipline of this record', 'nor a work order');
select throws_ok($$select public.save_procurement_line_planning('[]', '[]',
  '{"procurement_id":"31510000-0000-0000-0000-000000000601","needed_by":"2027-04-01","lines":[]}')$$,
  '42501', 'the needed-by date is not permitted', 'nor the order date');
select pg_temp.act_as('31510000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000611","category_id":null,"needed_by":"2027-03-01"}]')$$,
  '42501', 'Line planning is not permitted', 'another organisation''s Admin is refused');
select is(pg_temp.planned(), 0, 'and none of them saved anything');

-- The whole batch at once.
select pg_temp.act_as('31510000-0000-0000-0000-0000000000a4');
select is(public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000611","category_id":"31510000-0000-0000-0000-0000000000c1","needed_by":null},
    {"item_id":"31510000-0000-0000-0000-000000000612","category_id":"31510000-0000-0000-0000-0000000000c1","needed_by":null}]',
  '[{"item_id":"31510000-0000-0000-0000-000000000612","work_order_id":"31510000-0000-0000-0000-000000000401","discipline_id":"31510000-0000-0000-0000-000000000501"}]',
  '{"procurement_id":"31510000-0000-0000-0000-000000000601","needed_by":"2027-04-01","lines":[{"item_id":"31510000-0000-0000-0000-000000000612","needed_by":"2027-05-01"}]}'),
  true, 'the requester saves categories, dates and attribution together');
reset role;
select results_eq($$select category_id::text, needed_by, work_order_id::text, discipline_id::text from procurement_items
    where procurement_id = '31510000-0000-0000-0000-000000000601' order by id$$,
  $$values ('31510000-0000-0000-0000-0000000000c1', date '2027-04-01', null::text, null::text),
           ('31510000-0000-0000-0000-0000000000c1', date '2027-05-01', '31510000-0000-0000-0000-000000000401', '31510000-0000-0000-0000-000000000501')$$,
  'each line holds its own values');
select is((select needed_by from procurements where id = '31510000-0000-0000-0000-000000000601'), date '2027-04-01', 'and the order its date');

-- A null clears, as in the single-line functions.
set local role authenticated;
select pg_temp.act_as('31510000-0000-0000-0000-0000000000a4');
select lives_ok($$select public.save_procurement_line_planning(
  '[{"item_id":"31510000-0000-0000-0000-000000000612","category_id":null,"needed_by":null}]',
  '[{"item_id":"31510000-0000-0000-0000-000000000612","work_order_id":null,"discipline_id":null}]')$$, 'a batch of nulls is accepted');
reset role;
select is((select count(category_id) + count(needed_by) + count(work_order_id) + count(discipline_id) from procurement_items
            where id = '31510000-0000-0000-0000-000000000612')::int, 0, 'and clears the line');

select * from finish();
rollback;
