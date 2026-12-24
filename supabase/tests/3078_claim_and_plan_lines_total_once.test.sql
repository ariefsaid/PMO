-- 3078_claim_and_plan_lines_total_once.test.sql: the amount of an expense claim and the total of a site float plan follow their lines the
-- same as before, and the parent is rewritten once for a statement instead of once for each line. The earlier trigger bodies (0345 and
-- 0422, with the search path of 2690) are written out below and run through the same steps; every outcome and amount is compared.
begin;
create extension if not exists pgtap;
select plan(15);

insert into organizations (id, name, default_currency, default_timezone) values
  ('30780000-0000-0000-0000-00000000000a', 'RW Org A', 'IDR', 'Asia/Jakarta'),
  ('30780000-0000-0000-0000-00000000000b', 'RW Org B', 'IDR', 'Asia/Jakarta');
insert into org_plans (org_id, plan_id) values ('30780000-0000-0000-0000-00000000000a', 'enterprise');
insert into org_features (org_id, feature_key, enabled) values ('30780000-0000-0000-0000-00000000000a', 'imprest', true);
insert into auth.users (id, email)
select ('30780000-0000-0000-0000-0000000000' || n)::uuid, 'rw78-' || n || '@example.com' from unnest(array['a1','a2','a3','b1']) n;
insert into profiles (id, org_id, full_name, email, role, status)
select ('30780000-0000-0000-0000-0000000000' || n)::uuid,
       case when n = 'b1' then '30780000-0000-0000-0000-00000000000b' else '30780000-0000-0000-0000-00000000000a' end::uuid,
       'RW ' || n, 'rw78-' || n || '@example.com', (case when n = 'a3' then 'Finance' else 'Engineer' end)::user_role, 'active'
  from unnest(array['a1','a2','a3','b1']) n;
insert into projects (id, org_id, name, status, project_manager_id) values
  ('30780000-0000-0000-0000-0000000000c1', '30780000-0000-0000-0000-00000000000a', 'RW Site', 'Ongoing Project', '30780000-0000-0000-0000-0000000000a2');
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('30780000-0000-0000-0000-0000000000d1', '30780000-0000-0000-0000-00000000000a', '30780000-0000-0000-0000-0000000000c1',
   '30780000-0000-0000-0000-0000000000a3', 10000000, 'IDR', '30780000-0000-0000-0000-0000000000a3');

create temp table res (arm text, step text, outcome text, msg text, snap text);
create temp table writes (arm text, what text);
grant all on res, writes to authenticated;
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.k(p_arm text, p_kind text, p_n int) returns uuid language sql as $$
  select ('30780000-0000-0000-' || p_kind || '-' || (case p_arm when 'n' then '1' else '2' end) || lpad(p_n::text, 11, '0'))::uuid $$;
-- Reads what is stored, without row security.
create or replace function pg_temp.snapq(p_sql text) returns text language plpgsql security definer as $$
declare v text; begin execute p_sql into v; return coalesce(v, ''); end $$;
create or replace function pg_temp.try(p_arm text, p_step text, p_sql text, p_snap text) returns void language plpgsql as $$
declare v_out text := 'ok'; v_msg text := '';
begin
  begin execute p_sql; exception when others then v_out := sqlstate; v_msg := sqlerrm; end;
  insert into res values (p_arm, p_step, v_out, v_msg, pg_temp.snapq(p_snap));
end $$;
create or replace function pg_temp.count_claim_write() returns trigger language plpgsql as $$
begin insert into pg_temp.writes values (current_setting('rw.arm', true), 'claim'); return null; end $$;
create or replace function pg_temp.count_plan_write() returns trigger language plpgsql as $$
begin insert into pg_temp.writes values (current_setting('rw.arm', true), 'plan'); return null; end $$;
grant execute on function pg_temp._as(uuid), pg_temp.k(text, text, int), pg_temp.snapq(text), pg_temp.try(text, text, text, text), pg_temp.count_claim_write(), pg_temp.count_plan_write() to authenticated;
create trigger zz_count_claim_writes after update on public.expense_claims for each row execute function pg_temp.count_claim_write();
create trigger zz_count_plan_writes after update on public.imprest_plans for each row execute function pg_temp.count_plan_write();

create or replace function pg_temp.run(p_arm text) returns void language plpgsql as $$
declare a1 uuid := '30780000-0000-0000-0000-0000000000a1'; a2 uuid := '30780000-0000-0000-0000-0000000000a2'; a3 uuid := '30780000-0000-0000-0000-0000000000a3'; org uuid := '30780000-0000-0000-0000-00000000000a';
        fl uuid := '30780000-0000-0000-0000-0000000000d1'; v_yr text := case p_arm when 'n' then '0 years' else '1 year' end;
        c1 uuid := pg_temp.k(p_arm, 'a001', 1); c2 uuid := pg_temp.k(p_arm, 'a001', 2); c3 uuid := pg_temp.k(p_arm, 'a001', 3); c4 uuid := pg_temp.k(p_arm, 'a001', 4); c5 uuid := pg_temp.k(p_arm, 'a001', 5);
        q1 uuid := pg_temp.k(p_arm, 'a002', 1); q2 uuid := pg_temp.k(p_arm, 'a002', 2); q3 uuid := pg_temp.k(p_arm, 'a002', 3); q4 uuid := pg_temp.k(p_arm, 'a002', 4);
        s_c text := format($f$ select string_agg(c.title || '=' || c.amount || ' (' || coalesce((select string_agg(l.description || ':' || l.amount, ',' order by l.description) from public.expense_claim_lines l where l.claim_id = c.id), '') || ')', ' ; ' order by c.title) from public.expense_claims c where c.id in (%L, %L, %L, %L, %L) $f$, c1, c2, c3, c4, c5);
        s_q text := format($f$ select string_agg(to_char(p.month, 'MM') || '=' || p.total || ' (' || coalesce((select string_agg(l.budget_category || ':' || l.planned_amount, ',' order by l.budget_category) from public.imprest_plan_lines l where l.plan_id = p.id), '') || ')', ' ; ' order by p.month) from public.imprest_plans p where p.id in (%L, %L, %L, %L) $f$, q1, q2, q3, q4);
begin
  perform set_config('rw.arm', p_arm, true);
  -- Parents are made by the owner role; the lines are written by the person.
  perform pg_temp.try(p_arm, '00 parents', format($f$
    insert into public.expense_claims (id, org_id, kind, claimant_id, title, amount, status) values
      (%L, %L, 'claim', %L, 'C1', 0, 'Draft'), (%L, %L, 'claim', %L, 'C2', 0, 'Draft'), (%L, %L, 'claim', %L, 'C3', 0, 'Draft'),
      (%L, %L, 'claim', %L, 'C4', 0, 'Draft'), (%L, %L, 'advance', %L, 'C5', 0, 'Draft');
    insert into public.imprest_plans (id, org_id, float_id, month, author_id, status) values
      (%L, %L, %L, date '2031-01-01' + %L::interval, %L, 'Draft'), (%L, %L, %L, date '2031-02-01' + %L::interval, %L, 'Rejected'), (%L, %L, %L, date '2031-03-01' + %L::interval, %L, 'Draft'), (%L, %L, %L, date '2031-04-01' + %L::interval, %L, 'Draft');
    insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values (%L, '2031-01-01', 'Travel', 'L3', 30);
    insert into public.imprest_plan_lines (plan_id, budget_category, planned_amount) values (%L, 'Vehicle', 300);
    update public.expense_claims set status = 'Submitted' where id = %L;
    update public.imprest_plans set status = 'Submitted' where id = %L; $f$,
    c1, org, a1, c2, org, a1, c3, org, a1, c4, org, a2, c5, org, a1,
    q1, org, fl, v_yr, a3, q2, org, fl, v_yr, a3, q3, org, fl, v_yr, a3, q4, org, fl, v_yr, a2,
    c3, q3, c3, q3), s_c);
  perform pg_temp._as(a1);
  execute 'set local role authenticated';
  perform pg_temp.try(p_arm, 'c01 three lines at once', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values
    (%L, '2031-01-01', 'Travel', 'L1', 10.5), (%L, '2031-01-02', 'Meals', 'L2', 20), (%L, '2031-01-03', 'Meals', 'L3', 0.25) $f$, c1, c1, c1), s_c);
  perform pg_temp.try(p_arm, 'c02 lines for two claims at once', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values
    (%L, '2031-01-01', 'Travel', 'L4', 5), (%L, '2031-01-01', 'Travel', 'L5', 7), (%L, '2031-01-01', 'Travel', 'L6', 9) $f$, c1, c2, c2), s_c);
  perform pg_temp.try(p_arm, 'c03 many lines', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount)
    select %L, '2031-01-01', 'Travel', 'M' || lpad(g::text, 3, '0'), g from generate_series(1, 40) g $f$, c1), s_c);
  perform pg_temp.try(p_arm, 'c04 amounts changed for two claims at once', format($f$ update public.expense_claim_lines set amount = amount * 2 where claim_id in (%L, %L) and description in ('L1', 'L2', 'L5') $f$, c1, c2), s_c);
  perform pg_temp.try(p_arm, 'c05 description changed only', format($f$ update public.expense_claim_lines set description = description || 'x' where claim_id = %L and description = 'L4' $f$, c1), s_c);
  perform pg_temp.try(p_arm, 'c06 some lines removed', format($f$ delete from public.expense_claim_lines where claim_id = %L and description like 'M0%%' $f$, c1), s_c);
  perform pg_temp.try(p_arm, 'c07 all lines of a claim removed', format($f$ delete from public.expense_claim_lines where claim_id = %L $f$, c2), s_c);
  perform pg_temp.try(p_arm, 'c08 a statement that touches no line', format($f$ update public.expense_claim_lines set amount = 1 where claim_id = %L and amount < 0 $f$, c1), s_c);
  perform pg_temp.try(p_arm, 'c09 line added to a submitted claim', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values (%L, '2031-01-01', 'Travel', 'late', 1) $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'c10 line of a submitted claim changed', format($f$ update public.expense_claim_lines set amount = 99 where claim_id = %L $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'c11 line of a submitted claim removed', format($f$ delete from public.expense_claim_lines where claim_id = %L $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'c12 line added to the claim of another person', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values (%L, '2031-01-01', 'Travel', 'other', 1) $f$, c4), s_c);
  perform pg_temp.try(p_arm, 'c13 line added to an advance', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values (%L, '2031-01-01', 'Travel', 'adv', 1) $f$, c5), s_c);
  perform pg_temp.try(p_arm, 'c14 line added to a claim that does not exist', $f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values ('30780000-0000-0000-0000-00000000dead', '2031-01-01', 'Travel', 'ghost', 1) $f$, s_c);
  perform pg_temp.try(p_arm, 'c15 amount of the claim set by hand', format($f$ update public.expense_claims set amount = 5 where id = %L $f$, c1), s_c);
  perform pg_temp._as(a3);
  perform pg_temp.try(p_arm, 'q01 three lines at once', format($f$ insert into public.imprest_plan_lines (plan_id, budget_category, planned_amount) values
    (%L, 'Vehicle', 100), (%L, 'Materials', 200.5), (%L, 'Labor', 50) $f$, q1, q1, q1), s_q);
  perform pg_temp.try(p_arm, 'q02 lines for two plans at once', format($f$ insert into public.imprest_plan_lines (plan_id, budget_category, planned_amount) values
    (%L, 'Equipment', 7), (%L, 'Vehicle', 9) $f$, q1, q2), s_q);
  perform pg_temp.try(p_arm, 'q03 amounts changed for two plans at once', format($f$ update public.imprest_plan_lines set planned_amount = planned_amount + 1 where plan_id in (%L, %L) and budget_category = 'Vehicle' $f$, q1, q2), s_q);
  perform pg_temp.try(p_arm, 'q04 a line removed', format($f$ delete from public.imprest_plan_lines where plan_id = %L and budget_category = 'Labor' $f$, q1), s_q);
  perform pg_temp.try(p_arm, 'q05 all lines of a plan removed', format($f$ delete from public.imprest_plan_lines where plan_id = %L $f$, q2), s_q);
  perform pg_temp.try(p_arm, 'q06 line added to a submitted plan', format($f$ insert into public.imprest_plan_lines (plan_id, budget_category, planned_amount) values (%L, 'Vehicle', 1) $f$, q3), s_q);
  perform pg_temp.try(p_arm, 'q07 line of a submitted plan changed', format($f$ update public.imprest_plan_lines set planned_amount = 99 where plan_id = %L $f$, q3), s_q);
  perform pg_temp.try(p_arm, 'q08 line added to the plan of another person', format($f$ insert into public.imprest_plan_lines (plan_id, budget_category, planned_amount) values (%L, 'Vehicle', 1) $f$, q4), s_q);
  -- The owner role moves a line to another parent. Only the parent that receives it is added up again, as before.
  execute 'reset role';
  perform pg_temp.try(p_arm, 'c16 line moved to another claim by the owner role', format($f$ update public.expense_claim_lines set claim_id = %L where claim_id = %L and description = 'L1' $f$, c2, c1), s_c);
  perform pg_temp.try(p_arm, 'c18 line added to a submitted claim by the owner role', format($f$ insert into public.expense_claim_lines (claim_id, expense_date, expense_type, description, amount) values (%L, '2031-01-01', 'Travel', 'late', 1) $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'c19 line of a submitted claim changed by the owner role', format($f$ update public.expense_claim_lines set amount = 99 where claim_id = %L $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'c20 line of a submitted claim removed by the owner role', format($f$ delete from public.expense_claim_lines where claim_id = %L $f$, c3), s_c);
  perform pg_temp.try(p_arm, 'q09 line moved to another plan by the owner role', format($f$ update public.imprest_plan_lines set plan_id = %L where plan_id = %L and budget_category = 'Vehicle' $f$, q2, q1), s_q);
  perform pg_temp.try(p_arm, 'c17 claim removed with its lines', format($f$ delete from public.expense_claims where id = %L $f$, c1), s_c);
  perform pg_temp.try(p_arm, 'q10 plan removed with its lines', format($f$ delete from public.imprest_plans where id = %L $f$, q1), s_q);
end $$;
grant execute on function pg_temp.run(text) to authenticated;

select pg_temp.run('n');
create temp table facts as
  select t.tgname::text as tgname, c.relname::text as rel, (t.tgtype & 1) = 0 as per_statement, (t.tgtype & 4) <> 0 as on_insert, (t.tgtype & 8) <> 0 as on_delete, (t.tgtype & 16) <> 0 as on_update
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where t.tgfoid in ('public.sync_expense_claim_amount()'::regprocedure, 'public.sync_imprest_plan_total()'::regprocedure) and not t.tgisinternal;
create temp table fn as
  select p.proname::text as name, p.prosecdef, p.proconfig::text as config, p.proacl::text as acl
    from pg_proc p where p.oid in ('public.sync_expense_claim_amount()'::regprocedure, 'public.sync_imprest_plan_total()'::regprocedure);

-- The earlier bodies and triggers: one write of the parent for each line.
drop trigger expense_claim_lines_sync_amount_ins on public.expense_claim_lines;
drop trigger expense_claim_lines_sync_amount_upd on public.expense_claim_lines;
drop trigger expense_claim_lines_sync_amount_del on public.expense_claim_lines;
drop trigger imprest_plan_lines_sync_total_ins on public.imprest_plan_lines;
drop trigger imprest_plan_lines_sync_total_upd on public.imprest_plan_lines;
drop trigger imprest_plan_lines_sync_total_del on public.imprest_plan_lines;
create or replace function public.sync_expense_claim_amount() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_claim uuid := coalesce(new.claim_id, old.claim_id);
  v_status text;
begin
  select c.status into v_status from public.expense_claims c where c.id=v_claim for update;
  if not found and tg_op='DELETE' then return null; end if;
  if not found then
    raise exception 'expense claim not found' using errcode='P0002';
  end if;
  if v_status not in ('Draft','Rejected') then
    raise exception 'expense claim content is frozen after submission' using errcode='42501';
  end if;
  update public.expense_claims c
     set amount = coalesce((select sum(l.amount) from public.expense_claim_lines l where l.claim_id = v_claim), 0)
   where c.id = v_claim and c.kind = 'claim';
  return null;
end; $$;
create trigger expense_claim_lines_sync_amount after insert or delete or update on public.expense_claim_lines
  for each row execute function public.sync_expense_claim_amount();
create or replace function public.sync_imprest_plan_total() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plan uuid := coalesce(new.plan_id, old.plan_id);
begin
  update public.imprest_plans p
     set total = coalesce((select sum(l.planned_amount) from public.imprest_plan_lines l where l.plan_id = v_plan), 0)
   where p.id = v_plan;
  return null;
end; $$;
create trigger imprest_plan_lines_sync_total after insert or delete or update on public.imprest_plan_lines
  for each row execute function public.sync_imprest_plan_total();
select pg_temp.run('o');

select is((select count(*)::int from res where arm = 'n'), 31, 'every step ran against the new triggers');
select is((select count(*)::int from res where arm = 'o'), 31, 'every step ran against the earlier triggers');
select is((select outcome from res where arm = 'n' and step = '00 parents'), 'ok', 'the parents were made');
select is_empty($$select step, outcome, msg, snap from res where arm = 'n' except select step, outcome, msg, snap from res where arm = 'o'$$,
  'no step gives a different outcome, message or stored amount than the earlier triggers (new minus earlier)');
select is_empty($$select step, outcome, msg, snap from res where arm = 'o' except select step, outcome, msg, snap from res where arm = 'n'$$,
  'no step gives a different outcome, message or stored amount than the earlier triggers (earlier minus new)');
select is((select snap from res where arm = 'n' and step = 'c01 three lines at once'), 'C1=30.75 (L1:10.50,L2:20.00,L3:0.25) ; C2=0.00 () ; C3=30.00 (L3:30.00) ; C4=0.00 () ; C5=0.00 ()', 'three claim lines add up to the claim amount');
select is((select outcome from res where arm = 'n' and step = 'c09 line added to a submitted claim'), '42501', 'a submitted claim takes no new line');
select is((select snap from res where arm = 'n' and step = 'c07 all lines of a claim removed'), 'C1=66.25 (L1:21.00,L2:40.00,L3:0.25,L4x:5.00) ; C2=0.00 () ; C3=30.00 (L3:30.00) ; C4=0.00 () ; C5=0.00 ()', 'a claim with no lines left has amount 0');
select is((select snap from res where arm = 'n' and step = 'q02 lines for two plans at once'), '01=357.50 (Labor:50.00,Materials:200.50,Equipment:7.00,Vehicle:100.00) ; 02=9.00 (Vehicle:9.00) ; 03=300.00 (Vehicle:300.00) ; 04=0.00 ()', 'a statement for two plans adds up each plan');
select is((select outcome from res where arm = 'n' and step = 'q08 line added to the plan of another person'), '42501', 'a plan of another person takes no line');
select is((select snap from res where arm = 'n' and step = 'c16 line moved to another claim by the owner role'), 'C1=66.25 (L2:40.00,L3:0.25,L4x:5.00) ; C2=21.00 (L1:21.00) ; C3=30.00 (L3:30.00) ; C4=0.00 () ; C5=0.00 ()', 'a moved claim line adds up the claim that receives it, and the claim it left keeps its amount, as before');
select is((select outcome from res where arm = 'n' and step = 'c19 line of a submitted claim changed by the owner role'), '42501', 'even the owner role cannot change a line of a submitted claim');
select is((select count(*)::int from writes where arm = 'n') < (select count(*)::int from writes where arm = 'o'), true, 'claims and plans are rewritten fewer times than the earlier triggers');
select is((select count(*)::int from facts where per_statement and rel in ('expense_claim_lines', 'imprest_plan_lines')), 6, 'each of the two line tables has one statement trigger for insert, one for update and one for delete');
select is((select count(*)::int from fn where prosecdef and config = '{"search_path=public, pg_temp"}' and acl = '{postgres=X/postgres,service_role=X/postgres}'), 2, 'both functions keep definer status and the search path, and no grant');

select * from finish();
rollback;
