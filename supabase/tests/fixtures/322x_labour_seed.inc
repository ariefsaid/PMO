-- 322x_labour_seed.inc: one organisation without a ledger with approved labour around 1 October 2026, for the tests 3220 to 3225.
-- Before \ir: \set pfx 3221 (the number of the test). Every id and email starts with it, so the test files can run at the same time.
-- Last part of an id: a1 Admin, a2 Finance, a3 Executive, a4 Project Manager of c1 to c4, a5 Project Manager of c5, a6 and a7 Engineer,
--   a8 light account, a9 Admin who is offboarded, aa second Admin. Org 'a'. Org 'b' has Admin b1 and counts labour too.
--   c1 open with a Labor budget, c2 without one, c3 in another currency, c4 closed and archived, c5 empty.
-- The readers are under test, not the way each record is made. Therefore the rows go in without their triggers.
-- Run it inside a transaction that you roll back.
select set_config('labour.pfx', :'pfx', true);
create function pg_temp.lid(tail text) returns uuid language sql stable as
  $$ select (current_setting('labour.pfx') || '0000-0000-0000-0000-' || lpad(tail, 12, '0'))::uuid $$;
-- the last part of an id, to read a failure
create function pg_temp.tail(p uuid) returns text language sql immutable as $$ select ltrim(right(p::text, 12), '0') $$;
create function pg_temp.act_as(u text) returns void language sql as
  $$ select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', pg_temp.lid(u), 'role', 'authenticated')::text end, true) $$;

set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone, fiscal_year_start_month) values
  (pg_temp.lid('a'), 'Labour Org ' || :'pfx', 'IDR', 'UTC', 4), (pg_temp.lid('b'), 'Labour Other ' || :'pfx', 'IDR', 'UTC', 4);
insert into auth.users (id, email)
  select pg_temp.lid(u), 'lab-' || :'pfx' || '-' || u || '@example.invalid' from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','aa','b1']) u;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.lid(u), pg_temp.lid(o), 'Person ' || u, 'lab-' || :'pfx' || '-' || u || '@example.invalid', r::user_role, s::profile_status, k
    from (values ('a1','a','Admin','active',null), ('a2','a','Finance','active',null), ('a3','a','Executive','active',null), ('a4','a','Project Manager','active',null),
                 ('a5','a','Project Manager','active',null), ('a6','a','Engineer','active',null), ('a7','a','Engineer','active',null), ('a8','a','Engineer','active','foreman'),
                 ('a9','a','Admin','disabled',null), ('aa','a','Admin','active',null), ('b1','b','Admin','active',null)) v(u, o, r, s, k);
insert into people (id, org_id, kind, code, name, profile_id)
  select pg_temp.lid(p), pg_temp.lid('a'), k, p, 'Worker ' || p, case when u is not null then pg_temp.lid(u) end
    from (values ('f1','own','a6'), ('f2','own',null), ('f3','own',null), ('f4','own',null), ('f9','vendor',null)) v(p, k, u);

insert into projects (id, org_id, code, pmo_project_number, name, status, project_manager_id, contract_value, currency, tax_treatment, tax_amount, start_date, end_date, archived_at)
  select pg_temp.lid(p), pg_temp.lid('a'), :'pfx' || p, :'pfx' || p, 'Project ' || p, s::project_status, pg_temp.lid(m), v, c, 'exclusive', 0, '2026-01-01', '2027-12-31', gone::timestamptz
    from (values ('c1','Ongoing Project','a4',90000000,'IDR',null), ('c2','Ongoing Project','a4',40000000,'IDR',null), ('c3','Ongoing Project','a4',80000,'USD',null),
                 ('c4','Close Out','a4',30000000,'IDR','2026-12-20'), ('c5','Ongoing Project','a5',10000000,'IDR',null)) x(p, s, m, v, c, gone);
insert into cost_disciplines (id, org_id, code, name) values (pg_temp.lid('d1'), pg_temp.lid('a'), 'CIV', 'Civil');
insert into companies (id, org_id, name, type) values (pg_temp.lid('c9'), pg_temp.lid('a'), 'Crew supplier', 'Vendor');
insert into crews (id, org_id, code, name, discipline_id, kind, vendor_company_id) values
  (pg_temp.lid('d2'), pg_temp.lid('a'), 'CR1', 'Own crew', pg_temp.lid('d1'), 'own', null), (pg_temp.lid('d3'), pg_temp.lid('a'), 'CR2', 'Vendor crew', pg_temp.lid('d1'), 'vendor', pg_temp.lid('c9'));
insert into work_orders (id, org_id, project_id, wo_number, title, status, order_value, tax_treatment, tax_amount, currency, start_date, end_date)
  select pg_temp.lid(w), pg_temp.lid('a'), pg_temp.lid(p), upper(w), 'Order ' || w, 'Issued', v, 'exclusive', 0, c, '2026-04-01', '2027-06-30'
    from (values ('e1','c1',50000000,'IDR'), ('e2','c1',20000000,'IDR'), ('e3','c3',60000,'USD'), ('e4','c4',10000000,'IDR'), ('e5','c2',20000000,'IDR')) x(w, p, v, c);

-- Rates: hour, day and month, a role, an own rate of a login and of a site worker. Class 13 has none.
insert into labour_cost_settings (org_id, enabled, count_in_project_cost, count_from) values (pg_temp.lid('a'), true, false, null), (pg_temp.lid('b'), true, true, '2026-10-01');
insert into labour_cost_classes (id, org_id, code, name) select pg_temp.lid(c), pg_temp.lid('a'), n, n from (values ('11','direct'), ('12','indirect'), ('13','guard')) v(c, n);
insert into labour_cost_rates (org_id, subject_kind, person_id, worker_id, role_key, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from)
  select pg_temp.lid('a'), kind, case when login is not null then pg_temp.lid(login) end, case when worker is not null then pg_temp.lid(worker) end, role, pg_temp.lid(c), basis, amount, ot, dh, 173, '2026-01-01'
    from (values ('class',null,null,null,'11','hourly',41250.55,1.5,8), ('class',null,null,null,'12','daily',812345.67,1,8), ('role',null,null,'Engineer','11','hourly',30333.33,1.5,8),
                 ('person','a7',null,null,'11','monthly',7654321,2,8), ('person',null,'f3',null,'12','daily',500000.10,1.5,7), ('person',null,'f9',null,'12','daily',999999,1,8)) v(kind, login, worker, role, c, basis, amount, ot, dh);
insert into labour_class_assignments (org_id, worker_id, class_id, effective_from) values (pg_temp.lid('a'), pg_temp.lid('f2'), pg_temp.lid('11'), '2026-01-01');

-- Timesheets. a6 works 10.25 hours on 1 October on two projects. a4 has no rate. Timesheet 34 is not approved.
insert into timesheets (id, org_id, user_id, week_start_date, status)
  select pg_temp.lid(t), pg_temp.lid('a'), pg_temp.lid(u), d::date, s::timesheet_status
    from (values ('31','a6','2026-09-28','Approved'), ('32','a7','2026-09-28','Approved'), ('33','a4','2026-09-28','Approved'), ('34','a7','2026-10-05','Submitted'),
                 ('35','a6','2026-11-02','Approved'), ('36','a6','2026-11-09','Approved'), ('37','a6','2027-03-29','Approved')) v(t, u, d, s);
insert into timesheet_entries (id, org_id, timesheet_id, project_id, work_order_id, discipline_id, entry_date, hours)
  select pg_temp.lid(e), pg_temp.lid('a'), pg_temp.lid(t), pg_temp.lid(p), case when w is not null then pg_temp.lid(w) end, case when w = 'e1' then pg_temp.lid('d1') end, d::date, h
    from (values ('40','31','c1','e1','2026-09-30',5.5), ('41','31','c1','e1','2026-10-01',5.5), ('42','31','c2','e5','2026-10-01',4.75), ('43','32','c1','e1','2026-10-02',9),
                 ('44','33','c1','e1','2026-09-29',2), ('45','33','c1','e1','2026-10-02',1.5), ('46','34','c1','e1','2026-10-05',20), ('47','35','c1',null,'2026-11-05',3.25),
                 ('48','35','c3','e3','2026-11-06',2), ('49','36','c4','e4','2026-11-09',3), ('4a','37','c1','e2','2027-03-31',6), ('4b','37','c1','e2','2027-04-01',7)) v(e, t, p, w, d, h);
-- Attendance. f1 is the people row of a6: the timesheet of 1 October wins. f4 has no class, f9 is a vendor's worker, 58 waits for approval.
insert into attendance_days (id, org_id, worker_id, work_order_id, project_id, crew_id, work_date, status, hours, overtime_hours, source, approved_by, approved_at)
  select pg_temp.lid(a), pg_temp.lid('a'), pg_temp.lid(f), pg_temp.lid(w), pg_temp.lid('c1'), pg_temp.lid(case f when 'f9' then 'd3' else 'd2' end), d::date, 'present', h, ot, 'roster_tick',
         case when ok then pg_temp.lid('a4') end, case when ok then timestamptz '2026-10-09' end
    from (values ('51','f2','e1','2026-09-30',8,1.5,true), ('52','f2','e1','2026-10-01',8,1.5,true), ('53','f3','e2','2026-10-03',9,null,true), ('54','f4','e1','2026-10-04',7,null,true),
                 ('55','f1','e1','2026-10-01',8,null,true), ('56','f9','e1','2026-10-05',8,null,true), ('58','f2','e1','2026-10-06',8,null,false)) v(a, f, w, d, h, ot, ok);
insert into headcount_days (id, org_id, work_order_id, crew_id, class_id, work_date, head_count, approved_by, approved_at)
  select pg_temp.lid(h), pg_temp.lid('a'), pg_temp.lid('e1'), pg_temp.lid(c), pg_temp.lid(k), d::date, n, pg_temp.lid('a4'), '2026-10-09'
    from (values ('5a','d2','12','2026-10-06',3), ('5b','d2','13','2026-10-07',4), ('5c','d3','12','2026-10-06',5)) v(h, c, k, d, n);

-- Other cost: 61 billed on a work order, 62 and claim 91 in the category Labor, 63 in the other currency, 65 ordered and not paid.
insert into procurements (id, org_id, code, title, status, total_value, approved_total_value, project_id, currency, budget_category, requested_by_id, work_order_id, vendor_id)
  select pg_temp.lid(i), pg_temp.lid('a'), :'pfx' || i, 'Purchase ' || i, s::procurement_status, v, v, pg_temp.lid(p), c, cat::budget_category, pg_temp.lid('a6'), case when w is not null then pg_temp.lid(w) end, pg_temp.lid('c9')
    from (values ('61','Paid',1000000.25,'c1','IDR','Materials','e1'), ('62','Paid',250000.75,'c1','IDR','Labor',null), ('63','Paid',1500.25,'c3','USD','Materials','e3'),
                 ('65','Ordered',777777.77,'c2','IDR','Materials','e5')) v(i, s, v, p, c, cat, w);
insert into purchase_orders (id, org_id, procurement_id, po_number, date, status, amount, currency, work_order_id)
  values (pg_temp.lid('71'), pg_temp.lid('a'), pg_temp.lid('65'), 'PO-65', '2026-10-15', 'Issued', 777777.77, 'IDR', pg_temp.lid('e5'));
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency, work_order_id, discipline_id)
  select pg_temp.lid(i), pg_temp.lid('a'), pg_temp.lid(pr), 'VI-' || i, '2026-10-08', 'Paid', v, 'exclusive', tax, c, pg_temp.lid(w), null
    from (values ('72','61',1000000.25,110000.03,'IDR','e1'), ('73','63',1500.25,0,'USD','e3')) v(i, pr, v, tax, c, w);
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, date, status, amount, currency)
  select pg_temp.lid(i), pg_temp.lid('a'), pg_temp.lid(pr), case when inv is not null then pg_temp.lid(inv) end, 'PAY-' || i, d::date, 'Paid', v, c
    from (values ('76','61','72','2026-10-10',1110000.28,'IDR'), ('77','62',null,'2026-11-10',250000.75,'IDR'), ('78','63','73','2026-10-12',1500.25,'USD')) v(i, pr, inv, d, v, c);
insert into expense_claims (id, org_id, kind, claim_number, claimant_id, project_id, budget_category, title, amount, currency, status, approved_by_id, approved_at, paid_by_id, paid_at, paid_on, work_order_id)
  values (pg_temp.lid('91'), pg_temp.lid('a'), 'claim', 'EC-91', pg_temp.lid('a6'), pg_temp.lid('c1'), 'Labor', 'Day labour', 45678.90, 'IDR', 'Paid', pg_temp.lid('a4'), '2026-11-13', pg_temp.lid('a2'), '2026-11-14', '2026-11-14', pg_temp.lid('e1'));
insert into budget_versions (id, org_id, project_id, version, name, status, currency, activated_at)
  select pg_temp.lid(b), pg_temp.lid('a'), pg_temp.lid(p), 1, 'Approved', 'Active', c, '2026-01-06' from (values ('b11','c1','IDR'), ('b12','c2','IDR'), ('b13','c3','USD')) v(b, p, c);
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount, fiscal_year)
  select pg_temp.lid(l), pg_temp.lid('a'), pg_temp.lid(b), cat::budget_category, cat, v, '2026-2027'
    from (values ('b21','b11','Labor',9000000.10), ('b22','b11','Materials',1200000.20), ('b23','b12','Materials',900000.60), ('b24','b13','Materials',2000.70)) v(l, b, cat, v);
set local session_replication_role = origin;

-- Counts labour from p_from, or not at all with null. The writers have their own test.
create function pg_temp.count_from(p_from date) returns void language sql as
  $$ update labour_cost_settings set count_in_project_cost = p_from is not null, count_from = p_from where org_id = pg_temp.lid('a') $$;

-- The reference: what the approved hours of a project cost, from the raw tables and with the rates above written out. Hours after the day
-- length of the rate cost the overtime rate, in the order of project and record. It does not read a function of the database part.
create function pg_temp.ref_lines() returns table (project uuid, work_order uuid, d date, hours numeric, amount numeric) language sql stable as $$
  with rate(person, hourly, dh, ot) as (values ('a6', 30333.33, 8, 1.5), ('a7', 7654321 / 173.0, 8, 2), ('f2', 41250.55, 8, 1.5), ('f3', 500000.10 / 7, 7, 1.5)),
  worked as (
    select t.user_id as person, e.id, e.project_id, e.work_order_id, e.entry_date as d, e.hours from timesheet_entries e join timesheets t on t.id = e.timesheet_id
     where t.status = 'Approved' and t.org_id = pg_temp.lid('a')
    union all
    select a.worker_id, a.id, a.project_id, a.work_order_id, a.work_date, a.hours + coalesce(a.overtime_hours, 0) from attendance_days a
     where a.approved_at is not null and a.worker_id in (pg_temp.lid('f2'), pg_temp.lid('f3'), pg_temp.lid('f4'))),
  placed as (select w.*, coalesce(sum(w.hours) over (partition by w.person, w.d order by w.project_id, w.id rows between unbounded preceding and 1 preceding), 0) as prior from worked w)
  select p.project_id, p.work_order_id, p.d, p.hours, round(r.hourly * (n.h + (p.hours - n.h) * r.ot), 2)
    from placed p left join rate r on pg_temp.lid(r.person) = p.person cross join lateral (select greatest(0, least(p.hours, r.dh - p.prior)) as h) n
  union all
  select w.project_id, h.work_order_id, h.work_date, h.head_count * 8, case when h.class_id = pg_temp.lid('12') then round(h.head_count * 812345.67, 2) end
    from headcount_days h join work_orders w on w.id = h.work_order_id where h.crew_id = pg_temp.lid('d2') and h.approved_at is not null $$;
create function pg_temp.ref(p text, p_from date default '2026-10-01', p_to date default null) returns numeric language sql stable as
  $$ select coalesce(sum(r.amount), 0) from pg_temp.ref_lines() r where r.project = pg_temp.lid(p) and r.d >= p_from and (p_to is null or r.d <= p_to) $$;

-- Runs one statement as a signed-in person, with the rights of a signed-in person, and gives its one text column. A refusal gives its code.
create function pg_temp.as_user(u text, p_sql text) returns setof text language plpgsql as $$
declare v text[]; v_code text;
begin
  perform pg_temp.act_as(u);
  begin
    perform set_config('role', 'authenticated', true);
    execute 'select array(' || p_sql || ')' into v;
  exception when others then v_code := sqlstate || ' ' || split_part(sqlerrm, ':', 1); end;
  perform set_config('role', 'none', true);
  if v_code is not null then return next v_code; else return query select unnest(v); end if;
end $$;
-- the ids of c1 to c5 as an SQL literal, for a statement of as_user
create function pg_temp.all_ids() returns text language sql stable as
  $$ select format('%L::uuid[]', array(select pg_temp.lid(c) from unnest(array['c1','c2','c3','c4','c5']) c)) $$;
