-- 3102: a person whose prices are hidden reads the payment channel of a purchase through the price-hiding view, and still no amount.
begin;
create extension if not exists pgtap;
select plan(4);
insert into organizations (id, name, default_currency, hide_prices_from_requesters) values ('31020000-0000-0000-0000-00000000000a', '3102 A', 'IDR', true), ('31020000-0000-0000-0000-00000000000b', '3102 B', 'IDR', false);
insert into auth.users (id, email) values ('31020000-0000-0000-0000-0000000000a1', '3102-1@example.test'), ('31020000-0000-0000-0000-0000000000b1', '3102-2@example.test');
set local session_replication_role = replica;  -- plain rows: the write rules of these tables have their own tests
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31020000-0000-0000-0000-0000000000a1', '31020000-0000-0000-0000-00000000000a', 'Requester', '3102-1@example.test', 'Engineer', 'active'),
  ('31020000-0000-0000-0000-0000000000b1', '31020000-0000-0000-0000-00000000000b', 'Other Admin', '3102-2@example.test', 'Admin', 'active');
insert into org_payment_channels (id, org_id, name) values ('31020000-0000-0000-0000-0000000000c1', '31020000-0000-0000-0000-00000000000a', 'Channel 3102');
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, payment_channel_id) values
  ('31020000-0000-0000-0000-0000000000d1', '31020000-0000-0000-0000-00000000000a', 'Gloves', '31020000-0000-0000-0000-0000000000a1', 'Ordered', 400, 'IDR', '31020000-0000-0000-0000-0000000000c1');
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"31020000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select c.name from procurements_masked p join org_payment_channels c on c.id = p.payment_channel_id where p.id = '31020000-0000-0000-0000-0000000000d1'), 'Channel 3102', 'the view gives the channel');
select is((select total_value from procurements_masked where id = '31020000-0000-0000-0000-0000000000d1'), null, 'the amount stays hidden');
select is_empty($$select id from procurements where id = '31020000-0000-0000-0000-0000000000d1'$$, 'the table itself stays closed to this person');
set local request.jwt.claims = '{"sub":"31020000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is_empty($$select id from procurements_masked where id = '31020000-0000-0000-0000-0000000000d1'$$, 'another organisation sees nothing');
select * from finish();
rollback;
