-- 332x_cost_steps.inc: after 322x_labour_seed.inc, the rows that the tests 3320 to 3328 share.
-- Claim 92 (paid, c2) names purchase 65, an open order. Claim 93 (approved, work order e1) names purchase 61, which counts in e1.
-- a6 holds the job role of an engineer and works on e1 and e5. a7 is an Engineer without a work order.
set local session_replication_role = replica;
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, approved_by_id, approved_at, paid_by_id, paid_at, paid_on, work_order_id) values
  (pg_temp.lid('92'), pg_temp.lid('a'), 'claim', 'EC-92', pg_temp.lid('a6'), pg_temp.lid('c2'), 'Materials', 'Cement', 55555.55, 'IDR', 'Paid', pg_temp.lid('a4'), '2026-11-13', pg_temp.lid('a2'), '2026-11-14', '2026-11-14', null),
  (pg_temp.lid('93'), pg_temp.lid('a'), 'claim', 'EC-93', pg_temp.lid('a6'), pg_temp.lid('c1'), 'Materials', 'Sand', 30000.10, 'IDR', 'Approved', pg_temp.lid('a4'), '2026-11-13', null, null, null, pg_temp.lid('e1'));
insert into expense_claim_lines (id, org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
  select pg_temp.lid(l), pg_temp.lid('a'), pg_temp.lid(c), '2026-11-10', 'Meals', 'Line ' || l, v, case when p is not null then pg_temp.lid(p) end
    from (values ('b1','91',45678.90,null), ('b2','92',55555.55,'65'), ('b3','93',30000.10,'61')) x(l, c, v, p);
update profiles set built_in_role = 'engineer' where id = pg_temp.lid('a6');
update work_orders set responsible_person_id = pg_temp.lid('a6') where id in (pg_temp.lid('e1'), pg_temp.lid('e5'));
set local session_replication_role = origin;
-- the one answer of a statement as the server, with the claims of a person
create function pg_temp.as_server(u text, p_sql text) returns setof text language plpgsql as $$
begin perform pg_temp.act_as(u); return query execute p_sql; end $$;
