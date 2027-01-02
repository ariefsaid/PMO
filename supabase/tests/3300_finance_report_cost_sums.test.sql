-- 3300_finance_report_cost_sums.test.sql: the cost source of the Finance report gives sums, and they are the sums of work_order_cost_amounts.
-- Migration under test: 3300. Each role reads each project twice: the rows from work_order_cost_amounts, grouped here, and the source 'money'.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:sums_unknown: leave "c.amount is null" out of the group .......... 'FCS-002 ...' and 'FCS-003 ...'
--   mut:sums_record: null::uuid as record_id ............................. 'FCS-005 ...'
--   leave the rows with the reason outside-basis out ..................... 'FCS-002 ...' and 'FCS-004 ...'
--   max() for the sum of the amount or of the quantity ................... 'FCS-002 ...'
--   min(c.occurred_on) as occurred_on, or the same for reference or person 'FCS-006 ...'
--   the rows of 3118 back ................................................ 'FCS-001 ...'
--   security definer ..................................................... 'FCS-008 ...'
\set pfx 3300
begin;
create extension if not exists pgtap;
select plan(26);
\ir fixtures/322x_labour_seed.inc

-- More records of each kind, so that a group has more than one. Made-up data.
set local session_replication_role = replica;
update organizations set built_in_roles_enabled = true where id = pg_temp.lid('a');
update profiles set built_in_role = 'engineer' where id = pg_temp.lid('a6');          -- the engineer key: e1 is the work order of this person
update work_orders set responsible_person_id = pg_temp.lid('a6') where id = pg_temp.lid('e1');
insert into procurements (id, org_id, code, title, status, total_value, approved_total_value, project_id, currency, budget_category, requested_by_id, work_order_id, vendor_id)
  select pg_temp.lid(i), pg_temp.lid('a'), '3300' || i, 'Purchase ' || i, 'Paid', v, v, pg_temp.lid(p), 'IDR', 'Materials', pg_temp.lid('a6'), case when w is not null then pg_temp.lid(w) end, pg_temp.lid('c9')
    from (values ('601',300.10,'c1','e1'), ('602',400.20,'c1',null), ('603',55.05,'c4',null), ('604',66.06,'c4',null), ('605',77.07,'c4',null), ('606',500.00,'c1','e1')) v(i, v, p, w);
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency, work_order_id)
  values (pg_temp.lid('611'), pg_temp.lid('a'), pg_temp.lid('601'), 'VI-611', '2026-10-09', 'Paid', 300.10, 'exclusive', 0, 'IDR', pg_temp.lid('e1')),
         (pg_temp.lid('616'), pg_temp.lid('a'), pg_temp.lid('606'), 'VI-616', '2026-10-09', 'Paid', 500, 'exclusive', 0, 'USD', pg_temp.lid('e1'));   -- a direct cost that cannot be read
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, date, status, amount, currency)
  select pg_temp.lid(i), pg_temp.lid('a'), pg_temp.lid(pr), case when inv is not null then pg_temp.lid(inv) end, 'PAY-' || i, '2026-10-20', 'Paid', v, c
    from (values ('621','601','611',300.10,'IDR'), ('622','602',null,400.20,'IDR'), ('623','603',null,55.05,'IDR'), ('624','604',null,66.06,'IDR'),
                 ('625','605',null,77.07,'USD'), ('626','606','616',500,'IDR')) v(i, pr, inv, v, c);   -- 625 pays in another currency: its cost is unknown
insert into equipment_assets (id, org_id, code, name, default_unit) values (pg_temp.lid('631'), pg_temp.lid('a'), 'FCS-GEN', 'Generator', 'hours');
insert into equipment_usage_entries (id, org_id, asset_id, project_id, work_order_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at)
  select pg_temp.lid(i), pg_temp.lid('a'), pg_temp.lid('631'), pg_temp.lid('c1'), pg_temp.lid('e1'), d::date, q, 'hours', 'work', 'Approved', pg_temp.lid('a1'), pg_temp.lid('a4'), now()
    from (values ('632','2026-10-10',4.5), ('633','2026-10-11',3.25)) v(i, d, q);
insert into stock_units (id, org_id, code, name) values (pg_temp.lid('641'), pg_temp.lid('a'), 'm', 'metre');
insert into stock_items (id, org_id, code, name, unit_id) values (pg_temp.lid('642'), pg_temp.lid('a'), 'CBL', 'Cable', pg_temp.lid('641'));
insert into stock_warehouses (id, org_id, code, name, kind) values (pg_temp.lid('643'), pg_temp.lid('a'), 'FCS', 'Central', 'central');
insert into stock_documents (id, org_id, number, kind, status, warehouse_id, project_id, work_order_id, occurred_on, created_by, posted_by, posted_at)
  select pg_temp.lid(i), pg_temp.lid('a'), 'SI-' || i, 'issue', 'Posted', pg_temp.lid('643'), pg_temp.lid('c1'), pg_temp.lid('e1'), '2026-11-16', pg_temp.lid('a1'), pg_temp.lid('a1'), now() from unnest(array['644','645']) i;
set local session_replication_role = origin;
select pg_temp.count_from('2026-10-01');

-- ── each role reads each project ──
create temp table cost_rows (who text, p text, c jsonb);
create temp table cost_sums (who text, p text, c jsonb);
create temp table refusals (who text, p text, direct text, report text);
grant all on cost_rows, cost_sums, refusals to authenticated;
create temp table actors (who text, u text);
insert into actors values ('Admin','a1'), ('Executive','a3'), ('Finance','a2'), ('Project Manager','a4'), ('engineer key','a6'), ('Engineer','a7'), ('field account','a8'), ('other organisation','b1');
create function pg_temp.read_both(p_who text, u text) returns void language plpgsql as $$
declare x text; v jsonb; v_money jsonb; v_code text;
begin
  perform pg_temp.act_as(u);
  foreach x in array array['c1','c2','c3','c4','c5'] loop
    v := null; v_code := null;
    begin select jsonb_agg(to_jsonb(a)) into v from public.work_order_cost_amounts(pg_temp.lid(x)) a; exception when others then v_code := sqlstate; end;
    select s.sources -> 'money' into v_money from public.project_plan_actual_sources(array[pg_temp.lid(x)]) s;
    insert into refusals values (p_who, x, v_code, v_money #>> '{error,code}');
    insert into cost_rows select p_who, x, e from jsonb_array_elements(coalesce(v, '[]')) e;
    insert into cost_sums select p_who, x, e from jsonb_array_elements(coalesce(v_money -> 'data', '[]')) e;
  end loop;
end $$;
grant select on actors to authenticated;
set local role authenticated;
select pg_temp.read_both(who, u) from actors \g /dev/null
reset role;

-- The name of a group, and its figures from the rows.
create function pg_temp.grp(c jsonb) returns text language sql immutable as $$
  select (c - array['record_id','occurred_on','reference','person_id','amount','quantity'])::text || case when c ->> 'amount' is null then ' without an amount' else '' end $$;
create temp view expected as
  select who, p, pg_temp.grp(c) as g, count(*) as n, sum((c ->> 'amount')::numeric)::text as amount, sum((c ->> 'quantity')::numeric) as quantity, array_agg(c ->> 'record_id') as records
    from cost_rows group by who, p, pg_temp.grp(c);

-- ── the same sums for each role that reads cost (5 x 4) ──
select cmp_ok((select count(*) from cost_sums s where s.who = a.who), '<', (select count(*) from cost_rows r where r.who = a.who), 'FCS-001 ' || who || ': one row for each group, not for each record')
  from actors a where u in ('a1','a2','a3','a4','a6') order by u;
select is_empty(format($$select e.p, e.g, e.amount, e.quantity, s.c from (select * from expected where who = %1$L) e full join (select *, pg_temp.grp(c) as g from cost_sums where who = %1$L) s using (p, g)
    where e.g is null or s.c is null or s.c ->> 'amount' is distinct from e.amount or (s.c ->> 'quantity')::numeric is distinct from e.quantity$$, who),
  'FCS-002 ' || who || ': each group has the sum of its rows at the same scale, none is missing and none is added') from actors where u in ('a1','a2','a3','a4','a6') order by u;
select is((select count(*) from cost_sums s where s.who = a.who and s.c ->> 'amount' is null), (select count(*) from expected e where e.who = a.who and e.g like '% without an amount'),
  'FCS-003 ' || who || ': a cost without an amount stays apart and stays null') from actors a where u in ('a1','a2','a3','a4','a6') order by u;
select is((select jsonb_object_agg(r, t) from (select concat_ws(' ', p, c ->> 'reason', c ->> 'currency') as r, sum((c ->> 'amount')::numeric) as t from cost_sums s where s.who = a.who group by 1) x),
  (select jsonb_object_agg(r, t) from (select concat_ws(' ', p, c ->> 'reason', c ->> 'currency') as r, sum((c ->> 'amount')::numeric) as t from cost_rows s where s.who = a.who group by 1) x),
  'FCS-004 ' || who || ': the total of each project, reason and currency is the total of the rows') from actors a where u in ('a1','a2','a3','a4','a6') order by u;

-- ── what the parser needs, and what a group does not say ──
select is_empty($$select s.who, s.c from cost_sums s join expected e on e.who = s.who and e.p = s.p and e.g = pg_temp.grp(s.c)
  where (s.c ->> 'record_id') is distinct from (select min(r) from unnest(e.records) r)$$,
  'FCS-005 a group names its lowest record, and the masked labour of a Project Manager names none');
select is((select count(*) from cost_sums where num_nonnulls(c ->> 'occurred_on', c ->> 'reference', c ->> 'person_id') > 0), 0::bigint, 'FCS-006 a group has no date, no reference and no person');

-- ── the refusals, and the data behind the cases above ──
select is((select string_agg(distinct (who || ' ' || report) collate "C", ', ' order by (who || ' ' || report) collate "C") from refusals where report is not null and direct = report),
  'Engineer 42501, Project Manager P0002, engineer key 42501, field account 42501, other organisation P0002', 'FCS-007 a refused read is the refusal of work_order_cost_amounts');
select is((select count(*) from refusals where direct is distinct from report), 0::bigint, 'FCS-007 for each role and each project');
select is((select prosecdef from pg_proc where oid = 'public.project_plan_actual_sources(uuid[])'::regprocedure)::text
  || has_function_privilege('anon', 'public.project_plan_actual_sources(uuid[])', 'execute')::text || has_function_privilege('authenticated', 'public.project_plan_actual_sources(uuid[])', 'execute')::text,
  'falsefalsetrue', 'FCS-008 it runs with the rights of the caller, for a person who is signed in');
select is((select string_agg(k, ', ' order by k) from (values
    ('two bills', exists (select 1 from expected where who = 'Admin' and p = 'c1' and n > 1 and g like '%vendor_bill%' and amount is not null)),
    ('labour before the start date', exists (select 1 from expected where who = 'Admin' and p = 'c1' and g like '%"before_start": true%' and amount is not null)),
    ('a cost that is unknown beside one that is known', exists (select 1 from expected a join expected b on b.who = a.who and b.p = a.p and b.g = a.g || ' without an amount' where a.who = 'Admin')),
    ('machine use without a rate', exists (select 1 from expected where who = 'Admin' and p = 'c1' and n > 1 and g like '%equipment_usage%')),
    ('stock outside the basis', exists (select 1 from expected where who = 'Admin' and p = 'c1' and n > 1 and g like '%stock_document%')),
    ('two currencies', (select count(distinct c ->> 'currency') > 1 from cost_rows where who = 'Admin'))) v(k, there) where there),
  'a cost that is unknown beside one that is known, labour before the start date, machine use without a rate, stock outside the basis, two bills, two currencies', 'FCS-009 the data holds each kind of group');

select * from finish();
rollback;
