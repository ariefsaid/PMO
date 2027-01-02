-- 3285_dp_cost_machines.test.sql — daily profit: the machine cost of a day and the machines left out. Migrations under test: 3285, 3287.
-- October 2026 has 22 working days (Monday to Friday). Friday the 30th is the last. All names and amounts are made up.
-- Each case has its own projects and machines. pg_temp.cost writes one line for each row, in this order:
--   day group amount unused estimate pending missing foreign records hours foreign_amounts
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:dp_bill_tax ....... 'REQ-26 a bill replaces the estimate on its days, before tax, to the cent'
--   mut:dp_bill_live ...... 'REQ-26 a voided bill gives the estimate back'
--   mut:dp_machine_span ... 'REQ-13 a machine costs from its in-service date to the day before its archive date'
--   mut:dp_zero_hours ..... 'REQ-14 a record of zero hours leaves the day with the home project' (the run stops on a division by zero)
--   mut:dp_cover_once ..... 'REQ-26 a bill named by a check and by a cover counts once'
--   mut:dp_bill_weight .... 'REQ-26 without an estimate the bill spreads equally'
--   mut:dp_uncharged ...... 'REQ-11 the left-out machines with the first reason that applies'
begin;
create extension if not exists pgtap;
select plan(47);

create function pg_temp.u(p_kind text, p_n integer) returns uuid language sql immutable as $$
  select ('32850000-0000-0000-0000-' || rpad(p_kind, 4, '0') || lpad(p_n::text, 8, '0'))::uuid $$;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.u('a', 1), 'DP Machines', 'IDR', 'Asia/Jakarta'), (pg_temp.u('a', 2), 'DP Machines other', 'IDR', 'Asia/Jakarta');
insert into projects (id, org_id, name, status, currency)
  select pg_temp.u('c', n), pg_temp.u('a', 1), 'Site ' || n, 'Ongoing Project', case when n = 90 then 'USD' else 'IDR' end from generate_series(1, 90) n;
set local session_replication_role = replica;

create function pg_temp.machine(n integer, p_ownership text, p_home integer, p_in date default null, p_gone timestamptz default null) returns void language sql as $$
  insert into equipment_assets (id, org_id, code, name, ownership, in_service_on, archived_at)
    values (pg_temp.u('e', n), pg_temp.u('a', 1), 'M' || lpad(n::text, 3, '0'), 'Machine ' || n, p_ownership, p_in, p_gone);
  insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) select pg_temp.u('a', 1), pg_temp.u('e', n), pg_temp.u('c', p_home), '2026-01-01' where p_home is not null;
$$;
create function pg_temp.monthly(n integer, p_amount numeric, p_from date, p_to date default null) returns void language sql as $$
  insert into equipment_monthly_costs (org_id, asset_id, starts_on, ends_on, amount, currency) values (pg_temp.u('a', 1), pg_temp.u('e', n), p_from, p_to, p_amount, 'IDR') $$;
create function pg_temp.term(n integer, p_basis text, p_rate numeric, p_from date, p_to date default null, p_currency text default 'IDR') returns void language sql as $$
  insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, rented_to)
    values (pg_temp.u('a', 1), pg_temp.u('e', n), pg_temp.u('d', 1), p_rate, p_basis, p_currency, p_from, p_to) $$;
create function pg_temp.use(n integer, p_project integer, p_day date, p_qty numeric, p_status text default 'Approved', p_unit text default 'hours',
                            p_kind text default 'work', p_archived timestamptz default null) returns void language sql as $$
  insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at, archived_at)
    values (pg_temp.u('a', 1), pg_temp.u('e', n), pg_temp.u('c', p_project), p_day, p_qty, p_unit, p_kind, p_status, pg_temp.u('b', 1),
            case when p_status = 'Approved' then pg_temp.u('b', 2) end, case when p_status = 'Approved' then now() end, p_archived) $$;
-- a rental purchase with one bill
insert into purchase_types (id, org_id, name, is_rental) values (pg_temp.u('d', 9), pg_temp.u('a', 1), 'Rental of the test', true);
create function pg_temp.bill(n integer, p_project integer, p_amount numeric, p_tax numeric default 0, p_currency text default 'IDR') returns void language sql as $$
  insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, purchase_type_id)
    values (pg_temp.u('f1', n), pg_temp.u('a', 1), pg_temp.u('c', p_project), 'Rent ' || n, 'Ordered', p_currency, pg_temp.u('b', 1), pg_temp.u('d', 9));
  insert into procurement_invoices (id, org_id, procurement_id, status, amount, currency, tax_treatment, tax_amount)
    values (pg_temp.u('f2', n), pg_temp.u('a', 1), pg_temp.u('f1', n), 'Received', p_amount, p_currency, 'inclusive', p_tax);
$$;
create function pg_temp.cover(n integer, p_machine integer, p_from date, p_to date, p_group text default 'machines_monthly') returns void language sql as $$
  insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.u('a', 1), pg_temp.u('f2', n), p_group, pg_temp.u('e', p_machine), p_from, p_to) $$;
create function pg_temp.checked(n integer, p_machine integer, p_from date, p_to date) returns void language sql as $$
  insert into hourly_rental_checks (org_id, asset_id, period_from, period_to, result, created_by, invoice_id)
    values (pg_temp.u('a', 1), pg_temp.u('e', p_machine), p_from, p_to, '{}', pg_temp.u('b', 1), pg_temp.u('f2', n)) $$;
create function pg_temp.void(n integer) returns void language sql as $$
  update procurement_invoices set voided_at = now(), erp_cancelled_at = now(), void_reason = 'Typed twice' where id = pg_temp.u('f2', n) $$;
create function pg_temp.cost(p_project integer, p_from date, p_to date default null) returns text language sql as $$
  select string_agg(concat_ws(' ', to_char(r.work_date, 'DD'), replace(r.group_key, 'machines_', ''), r.amount, trim_scale(r.unused_amount), trim_scale(r.estimate_amount),
           trim_scale(r.pending_amount), r.missing_count, r.foreign_count, r.record_count, trim_scale(r.hours), nullif(r.foreign_amounts, '{}')), ' | ' order by r.work_date, r.group_key)
    from dp_cost_machines(pg_temp.u('a', 1), array[pg_temp.u('c', p_project)], p_from, coalesce(p_to, p_from)) r $$;
-- total, unused, estimate and missing of some projects in October
create function pg_temp.total(variadic p_projects integer[]) returns text language sql as $$
  select concat_ws(' ', sum(r.amount), sum(r.unused_amount), sum(r.estimate_amount), sum(r.missing_count))
    from dp_cost_machines(pg_temp.u('a', 1), array(select pg_temp.u('c', x) from unnest(p_projects) x), '2026-10-01', '2026-10-31') r $$;

-- ── owned machines, by month ────────────────────────────────────────────────────────────────────────
select pg_temp.machine(1, 'owned', 1), pg_temp.monthly(1, 10000000, '2026-01-01');
select pg_temp.use(1, 1, '2026-10-01', 6), pg_temp.use(1, 2, '2026-10-01', 2);
select pg_temp.use(1, 1, '2026-10-03', 8), pg_temp.use(1, 2, '2026-10-05', 0);
select pg_temp.use(1, 1, '2026-10-06', 0.5, 'Approved', 'days'), pg_temp.use(1, 2, '2026-10-06', 3), pg_temp.use(1, 2, '2026-10-06', 1, 'Approved', 'hours', 'standby');
select pg_temp.use(1, 2, '2026-10-07', 8, 'Approved', 'hours', 'work', now()), pg_temp.use(1, 2, '2026-10-08', 8, 'Submitted'), pg_temp.use(1, 2, '2026-10-09', 8, 'Draft');
select is(pg_temp.cost(1, '2026-10-01'), '01 monthly 340909.09 0 0 0 0 0 1 6', 'REQ-15 UJ-3 six of eight hours pay three quarters of the day');
select is(pg_temp.cost(2, '2026-10-01'), '01 monthly 113636.36 0 0 0 0 0 1 2', 'REQ-15 UJ-3 two of eight hours pay the rest, to the cent');
select is(pg_temp.cost(1, '2026-10-02'), '02 monthly 454545.45 454545.45 0 0 0 0 1 0', 'REQ-14 REQ-18 without a record the home project carries the day as unused capacity');
select is(pg_temp.cost(1, '2026-10-03', '2026-10-04'), null, 'REQ-16 work on a non-working day adds no monthly cost');
select is(pg_temp.cost(1, '2026-10-05'), '05 monthly 454545.45 454545.45 0 0 0 0 1 0', 'REQ-14 a record of zero hours leaves the day with the home project');
select is(pg_temp.cost(1, '2026-10-06') || ' / ' || pg_temp.cost(2, '2026-10-06'), '06 monthly 227272.72 0 0 0 0 0 1 4 / 06 monthly 227272.73 0 0 0 0 0 1 4',
  'REQ-15 half a day is four hours, standby counts, and the odd cent is not lost');
select is(pg_temp.cost(1, '2026-10-07', '2026-10-09'), '07 monthly 454545.45 454545.45 0 0 0 0 1 0 | 08 monthly 454545.45 454545.45 0 0 0 0 1 0 | 09 monthly 454545.45 454545.45 0 0 0 0 1 0',
  'REQ-14 an archived, a waiting and a draft record leave the day with the home project');
select is(pg_temp.cost(1, '2026-10-30'), '30 monthly 454545.55 454545.55 0 0 0 0 1 0', 'REQ-17 the last working day carries the remainder');
select is(pg_temp.total(1, 2), '10000000.00 9090909.10 0 0', 'REQ-17 INV-3 the month adds up to the monthly cost over both projects');
update organizations set equipment_working_hours = 4 where id = pg_temp.u('a', 1);
select is(pg_temp.cost(2, '2026-10-06'), '06 monthly 303030.30 0 0 0 0 0 1 4', 'REQ-15 a record in days uses the hours that the organisation set');
update organizations set equipment_working_hours = 8 where id = pg_temp.u('a', 1);

select pg_temp.machine(3, 'owned', 3), pg_temp.monthly(3, 2200000, '2026-01-01', '2026-10-09'), pg_temp.monthly(3, 4400000, '2026-10-10');
select is(pg_temp.cost(3, '2026-10-09', '2026-10-12'), '09 monthly 100000.00 100000 0 0 0 0 1 0 | 12 monthly 200000.00 200000 0 0 0 0 1 0', 'REQ-13 each day uses the cost in force that day');
select is(pg_temp.total(3), '3700000.00 3700000.00 0 0', 'REQ-12 seven days of the old cost and fifteen of the new one');
select pg_temp.machine(4, 'owned', 4, '2026-10-15', '2026-10-19 18:00+00'), pg_temp.monthly(4, 2200000, '2026-01-01');
select is(pg_temp.total(4), '300000.00 300000.00 0 0', 'REQ-13 a machine costs from its in-service date to the day before its archive date');
select is(pg_temp.cost(4, '2026-10-19', '2026-10-20'), '19 monthly 100000.00 100000 0 0 0 0 1 0', 'REQ-13 the archive date is the one of the organisation');
select pg_temp.machine(5, 'owned', 5), pg_temp.use(5, 6, '2026-10-01', 8);
select is(pg_temp.cost(5, '2026-10-01', '2026-10-04') || ' / ' || pg_temp.cost(6, '2026-10-01', '2026-10-04'), '02 monthly 0 0 0 0 1 0 1 0 / 01 monthly 0 0 0 0 1 0 1 8',
  'REQ-40 a machine without a cost is marked on the project that would carry it');
select pg_temp.machine(7, 'owned', 7), pg_temp.monthly(7, 2200000, '2026-01-01');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values (pg_temp.u('a', 1), pg_temp.u('e', 7), pg_temp.u('c', 8), '2026-10-12'), (pg_temp.u('a', 1), pg_temp.u('e', 7), null, '2026-10-19');
select is(pg_temp.total(7) || ' / ' || pg_temp.total(8), '700000.00 700000.00 0 0 / 500000.00 500000.00 0 0', 'REQ-08 a move keeps the earlier days, and without a home project nobody pays');

-- ── rented machines ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.machine(10, 'rented', 10), pg_temp.term(10, 'month', 22000000, '2026-10-01', '2026-10-09');
select is(pg_temp.total(10), '7000000.00 7000000.00 7000000.00 15', 'REQ-06 REQ-25 a month term is an estimate, and after its end the home project is marked');
select pg_temp.machine(11, 'rented', null), pg_temp.term(11, 'month', 22000000, '2026-10-01', '2026-10-09'), pg_temp.use(11, 11, '2026-10-02', 8);
select is(pg_temp.total(11), '1000000.00 0 1000000.00 0', 'REQ-06 a machine off hire with no record and no home project is not marked');
select pg_temp.machine(12, 'rented', 12), pg_temp.term(12, 'day', 900000, '2026-10-01');
select pg_temp.use(12, 12, '2026-10-01', 6), pg_temp.use(12, 13, '2026-10-01', 2, 'Approved', 'hours', 'standby'), pg_temp.use(12, 12, '2026-10-03', 1);
select pg_temp.use(12, 13, '2026-10-01', 2, 'Submitted'), pg_temp.use(12, 12, '2026-10-05', 1, 'Submitted'), pg_temp.use(12, 13, '2026-10-05', 2, 'Submitted');
select is(pg_temp.cost(12, '2026-10-01', '2026-10-05'), '01 day_hour 675000.00 0 675000 0 0 0 1 6 | 03 day_hour 900000.00 0 900000 0 0 0 1 1 | 05 day_hour 0 0 0 300000 0 0 0 0',
  'REQ-19 a day rate counts on a day with a record, and a waiting record gives a waiting cost');
select is(pg_temp.cost(13, '2026-10-01', '2026-10-05'), '01 day_hour 225000.00 0 225000 0 0 0 1 2 | 05 day_hour 0 0 0 600000 0 0 0 0', 'REQ-19 standby pays its share, and a charged day waits for nothing more');
select pg_temp.machine(14, 'rented', 14), pg_temp.term(14, 'hour', 50000, '2026-10-01');
select pg_temp.use(14, 14, '2026-10-01', 6.25), pg_temp.use(14, 15, '2026-10-01', 2), pg_temp.use(14, 14, '2026-10-02', 3, 'Submitted');
select is(pg_temp.cost(14, '2026-10-01', '2026-10-05') || ' / ' || pg_temp.cost(15, '2026-10-01'), '01 day_hour 312500.00 0 312500 0 0 0 1 6.25 | 02 day_hour 0 0 0 150000 0 0 0 0 / 01 day_hour 100000.00 0 100000 0 0 0 1 2',
  'REQ-19 an hour rate counts the recorded hours on their project');
select pg_temp.machine(16, 'rented', 16), pg_temp.term(16, 'month', 2200, '2026-10-01', null, 'USD');
select is(pg_temp.cost(16, '2026-10-01'), '01 monthly 0 0 0 0 0 1 1 0 {"USD": 100.00}', 'REQ-40 a term in another currency stays out of the cost');
select pg_temp.machine(90, 'owned', 90), pg_temp.monthly(90, 2200000, '2026-01-01');
select is(pg_temp.cost(90, '2026-10-01'), '01 monthly 0 0 0 0 0 1 1 0 {"IDR": 100000.00}', 'REQ-40 a project in another currency takes no amount');
-- ── bills ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.machine(20, 'rented', 20), pg_temp.term(20, 'month', 22000000, '2026-01-01'), pg_temp.use(20, 21, '2026-10-02', 8);
select pg_temp.bill(20, 20, 21978000, 2178000);
select is(pg_temp.total(20, 21), '22000000.00 21000000.00 22000000.00 0', 'REQ-26 a bill without a cover changes no estimate');
select pg_temp.cover(20, 20, '2026-10-01', '2026-10-31');
select is(pg_temp.total(20, 21), '19800000.00 18900000.00 0 0', 'REQ-26 a bill replaces the estimate on its days, before tax, to the cent');
select is(pg_temp.cost(20, '2026-10-01') || ' / ' || pg_temp.cost(21, '2026-10-02'), '01 monthly 900000.00 900000 0 0 0 0 1 0 / 02 monthly 900000.00 0 0 0 0 0 1 8', 'REQ-18 REQ-26 unused capacity follows the bill, and a worked day stays used');
select pg_temp.bill(21, 20, 1000000.01), pg_temp.cover(21, 20, '2026-10-29', '2026-11-03');
select is(pg_temp.total(20, 21), '20288372.10 19388372.10 0 0', 'REQ-26 two bills on one day add up, and the estimate goes once');  -- a day of November, with 21 working days, is dearer: October takes 244186.05 twice
select is((select sum(r.amount) from dp_cost_machines(pg_temp.u('a', 1), array[pg_temp.u('c', 20), pg_temp.u('c', 21)], '2026-10-01', '2026-11-03') r), 20800000.01, 'INV-3 the days of both bills add up to both bills');
select is((select sum(r.amount) from generate_series(date '2026-10-01', date '2026-11-03', interval '1 day') g(d), unnest(array[20, 21]) x(n),
             lateral dp_cost_machines(pg_temp.u('a', 1), array[pg_temp.u('c', x.n)], g.d::date, g.d::date) r), 20800000.01, 'INV-3 a read of one day and one project gives the same cents');
select pg_temp.void(20), pg_temp.void(21);
select is(pg_temp.total(20, 21), '22000000.00 21000000.00 22000000.00 0', 'REQ-26 a voided bill gives the estimate back');

select pg_temp.machine(22, 'rented', 22), pg_temp.term(22, 'hour', 50000, '2026-10-01'), pg_temp.use(22, 22, '2026-10-01', 6), pg_temp.use(22, 22, '2026-10-02', 2), pg_temp.use(22, 22, '2026-10-05', 4, 'Submitted');
select pg_temp.bill(22, 22, 300000), pg_temp.checked(22, 22, '2026-10-01', '2026-10-31');
select is(pg_temp.cost(22, '2026-10-01', '2026-10-05'), '01 day_hour 225000.00 0 0 0 0 0 1 6 | 02 day_hour 75000.00 0 0 0 0 0 1 2', 'REQ-26 the bill of an hourly check covers its period, also the record that waits');
select pg_temp.checked(22, 22, '2026-10-01', '2026-10-02'), pg_temp.cover(22, 22, '2026-10-01', '2026-10-31', 'machines_day_hour'), pg_temp.cover(22, 22, '2026-10-01', '2026-10-01');
select is(pg_temp.cost(22, '2026-10-01', '2026-10-31'), '01 day_hour 225000.00 0 0 0 0 0 1 6 | 02 day_hour 75000.00 0 0 0 0 0 1 2', 'REQ-26 a bill named by a check and by a cover counts once');

select pg_temp.machine(23, 'rented', 23), pg_temp.term(23, 'month', 22000000, '2026-01-01'), pg_temp.machine(24, 'rented', 24), pg_temp.term(24, 'month', 11000000, '2026-01-01');
select pg_temp.bill(23, 23, 30000000), pg_temp.cover(23, 23, '2026-10-01', '2026-10-31'), pg_temp.cover(23, 24, '2026-10-01', '2026-10-31');
select is(pg_temp.total(23) || ' / ' || pg_temp.total(24), '20000000.10 20000000.10 0 0 / 9999999.90 9999999.90 0 0', 'REQ-26 INV-3 a bill of two machines splits by their estimates and adds up');

select pg_temp.machine(25, 'rented', 25), pg_temp.bill(25, 25, 100), pg_temp.cover(25, 25, '2026-10-01', '2026-10-03');
select is(pg_temp.cost(25, '2026-10-01', '2026-10-03'), '01 monthly 33.34 33.34 0 0 0 0 1 0 | 02 monthly 33.33 33.33 0 0 0 0 1 0 | 03 monthly 33.33 33.33 0 0 0 0 1 0', 'REQ-26 without an estimate the bill spreads equally');
select pg_temp.machine(26, 'rented', 26), pg_temp.term(26, 'month', 22000000, '2026-01-01'), pg_temp.bill(26, 26, 50, 0, 'USD'), pg_temp.cover(26, 26, '2026-10-01', '2026-10-01');
select is(pg_temp.cost(26, '2026-10-01'), '01 monthly 1000000.00 1000000 1000000 0 0 1 1 0 {"USD": 50.00}', 'REQ-40 a bill in another currency marks the day and leaves the estimate');
select pg_temp.bill(16, 16, 1500000), pg_temp.cover(16, 16, '2026-10-01', '2026-10-01');
select is(pg_temp.cost(16, '2026-10-01'), '01 monthly 1500000.00 1500000 0 0 0 0 1 0', 'REQ-26 a bill in the own currency settles a term in another one');

-- a rental purchase that states no machine and no days
select pg_temp.machine(27, 'rented', 27), pg_temp.term(27, 'month', 30000000, '2026-01-01'), pg_temp.bill(27, 27, 30000000);
select is(pg_temp.total(27), '30000000.00 30000000.00 30000000.00 0', 'INV-3 an unpaid rent bill without a cover is not marked yet');
insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values
  (pg_temp.u('a', 1), pg_temp.u('f1', 27), pg_temp.u('f2', 27), 'Paid', '2026-10-12', 10000000, 'IDR'), (pg_temp.u('a', 1), pg_temp.u('f1', 27), pg_temp.u('f2', 27), 'Paid', '2026-10-20', 20000000, 'IDR');
select is(pg_temp.total(27), '30000000.00 30000000.00 30000000.00 0', 'INV-3 a paid rent bill without a cover changes nothing here: its one mark comes with the purchase (3289)');
select pg_temp.cover(27, 27, '2026-10-01', '2026-10-31');
select is(pg_temp.total(27), '30000000.00 30000000.00 0 0', 'REQ-26 the cover ends the estimate');

-- ── who is left out ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.machine(40, 'owned', null), pg_temp.machine(41, 'owned', null), pg_temp.monthly(41, 2200000, '2026-01-01'), pg_temp.machine(42, 'owned', null), pg_temp.monthly(42, 2200000, '2026-01-01'),
       pg_temp.use(42, 40, '2026-10-01', 8), pg_temp.machine(43, 'rented', null), pg_temp.term(43, 'day', 5, '2026-01-01'), pg_temp.use(43, 40, '2026-10-01', 8),
       pg_temp.machine(44, 'owned', null, null, '2026-09-20 00:00+00'), pg_temp.machine(45, 'owned', null, '2026-11-01');
select is((select string_agg(l.code || ' ' || l.reason || ' ' || l.records, ', ' order by l.code) from dp_left_out_machines(pg_temp.u('a', 1), '2026-10-01', '2026-10-31') l),
  'M005 no_cost 1, M007 uncharged_days 0, M011 uncharged_days 1, M025 no_cost 0, M040 no_cost_no_home 0, M041 no_record_no_home 0, M042 uncharged_days 1',
  'REQ-11 the left-out machines with the first reason that applies');

-- ── INV-2 and rights ────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::integer from dp_cost_machines(pg_temp.u('a', 2), array(select id from projects where org_id = pg_temp.u('a', 1)), '2026-10-01', '2026-10-31')), 0, 'INV-2 another organisation gets no cost of these projects');
select is((select count(*)::integer from dp_left_out_machines(pg_temp.u('a', 2), '2026-10-01', '2026-10-31')), 0, 'INV-2 another organisation sees no left-out machine');
select is((select string_agg(r || ' ' || f, ', ') from unnest(array['anon', 'authenticated']) r, unnest(array['dp_live_bills(uuid,uuid[],uuid[],uuid[])', 'dp_live_payments(uuid,uuid[],uuid[])', 'dp_machine_days(uuid,uuid[],date,date)',
            'dp_cost_machines(uuid,uuid[],date,date)', 'dp_left_out_machines(uuid,date,date)']) f where has_function_privilege(r, 'public.' || f, 'execute')), null, 'INV-2 no client role calls the internal reads');
-- what waits without an amount that counts
select pg_temp.machine(30, 'rented', null), pg_temp.use(30, 30, '2026-10-01', 3, 'Submitted');
select is(pg_temp.cost(30, '2026-10-01'), '01 day_hour 0 0 0 0 1 0 0 0', 'REQ-40 a waiting record of a machine without a cost in force is marked');
select pg_temp.machine(31, 'rented', null), pg_temp.term(31, 'day', 90, '2026-10-01', null, 'USD'), pg_temp.use(31, 31, '2026-10-01', 3, 'Submitted');
select is(pg_temp.cost(31, '2026-10-01'), '01 day_hour 0 0 0 0 0 1 0 0', 'REQ-40 a waiting record under a term in another currency is marked and gives no waiting cost');
select pg_temp.machine(32, 'rented', null), pg_temp.term(32, 'hour', 50000, '2026-10-01'), pg_temp.use(32, 90, '2026-10-05', 2, 'Submitted');
select is(pg_temp.cost(90, '2026-10-05'), '05 day_hour 0 0 0 0 0 1 0 0 | 05 monthly 0 0 0 0 0 1 1 0 {"IDR": 100000.00}', 'REQ-40 so is a waiting record on a project in another currency');
select pg_temp.machine(33, 'owned', null), pg_temp.monthly(33, 2200000, '2026-01-01'), pg_temp.use(33, 33, '2026-10-01', 3, 'Submitted');
select is(pg_temp.cost(33, '2026-10-01'), null, 'REQ-14 a waiting record of a machine with a monthly cost has a price, so it marks nothing');

select * from finish();
rollback;
