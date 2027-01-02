-- 3374: a stand-in gets the route on the first and on the last day of the absence, and not one day outside it. Nobody stands in for their own request.
-- 2910 proves the other rules of a stand-in. This file asks the spend route and the holders of a payment request.
-- MUTATION NOTES (break the line tagged in 3374; the named assertion must go red; restore):
--   mut:standin_window removed ................... 'the day before the absence ...', 'the day after ...'
--   between turned into > starts_on .............. 'the first day ...'
--   between turned into < ends_on ................ 'the last day ...'
--   mut:standin_not_requester removed ............ 'a person who asks for the spending ...'
--   mut:standin_not_purchase_requester removed ... 'a person who raised the purchase ...'
--   3373, the requester lines of mut:holder_not_requester and mut:pr_holder_requester, both removed ... 'the requester of the payment request ...'
--   (one of the two alone does not turn it red: each of them holds the rule)
begin;
create extension if not exists pgtap;
select plan(9);
\ir 3240_payment_request_fixture.inc
-- pm manages project one and is away. pm2 stands in. The purchase of 300 fits the budget of 5,000.
set local session_replication_role = replica;
update projects set currency = 'IDR' where id = pg_temp.i('prj');
insert into budget_versions (id, org_id, project_id, version, status, currency, name, activated_at) values (pg_temp.i('bv'), pg_temp.i('org'), pg_temp.i('prj'), 1, 'Active', 'IDR', 'Budget', now() - interval '9 days');
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount) values (pg_temp.i('bl'), pg_temp.i('org'), pg_temp.i('bv'), 'Materials', 'Materials', 5000);
set local session_replication_role = origin;
create function pg_temp.names(ids uuid[]) returns text language sql as $$ select coalesce(string_agg(p.k, ' ' order by p.k), '') from person p where pg_temp.i(p.k) = any (ids) $$;
-- The absence starts p_from days from the organisation's day and ends p_to days from it.
create function pg_temp.away(p_from int, p_to int) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  delete from approval_stand_ins where org_id = pg_temp.i('org');
  insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, covers_spending, covers_spending_by)
  values (pg_temp.i('org'), pg_temp.i('pm'), pg_temp.i('pm2'), public.org_today(pg_temp.i('org')) + p_from, public.org_today(pg_temp.i('org')) + p_to, pg_temp.i('pm'), true, pg_temp.i('pm'));
  set local session_replication_role = origin;
end $$;
-- The approvers of a purchase, asked by the Executive. p_by is the person who asks for the spending.
create function pg_temp.route(k text, p_by text default 'en') returns text language sql as $$
  select pg_temp.names(r.approver_ids) from procurements p cross join lateral public.spend_approval_route(p.org_id, p.project_id, p.budget_category, p.total_value, p.currency, pg_temp.i(p_by), p_procurement => p.id) r
   where p.id = pg_temp.i(k) $$;
do $$ begin
  perform pg_temp.purchase('p', '{"total":300,"status":"Requested"}'), pg_temp.purchase('own', '{"total":300,"status":"Requested","by":"pm2"}');
  perform pg_temp.request('r', 'p', '{"open":false}'), pg_temp.request('rown', 'p', '{"open":false,"by":"pm2"}');
end $$;
select pg_temp.act('ex');
select is(pg_temp.route('p'), 'ex pm', 'without a stand-in the two approvers of the project have the route');
select pg_temp.away(0, 3);
select is(pg_temp.route('p'), 'ex pm pm2', 'the first day of the absence gives the stand-in the route');
select pg_temp.away(-3, 0);
select is(pg_temp.route('p'), 'ex pm pm2', 'the last day of the absence gives the stand-in the route');
select pg_temp.away(1, 3);
select is(pg_temp.route('p'), 'ex pm', 'the day before the absence gives the stand-in nothing');
select pg_temp.away(-3, -1);
select is(pg_temp.route('p'), 'ex pm', 'the day after the absence gives the stand-in nothing');
select pg_temp.away(-1, 1);
select is(pg_temp.route('p', 'pm2'), 'ex pm', 'a person who asks for the spending does not stand in for it');
select is(pg_temp.route('own'), 'ex pm', 'a person who raised the purchase does not stand in for it, also when another person asks for the spending');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('r'), 'project')), 'ex pm pm2', 'the stand-in holds the project step of the request of another person');
select is(pg_temp.names(payment_request_step_holders(pg_temp.i('rown'), 'project')), 'ex pm', 'the requester of the payment request does not hold its project step as a stand-in');
select * from finish();
rollback;
