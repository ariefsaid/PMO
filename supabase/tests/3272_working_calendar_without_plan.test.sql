-- 3272_working_calendar_without_plan.test.sql — the working-day calendar with the revenue plan off and on (REQ-10, INV-2).
-- Migration under test: 3272. An Admin keeps the weekdays and the non-working dates while the plan is off. Nobody else writes. Another
-- organisation sees and changes nothing. The switch of the revenue plan stays as it was.
-- MUTATION NOTES (break the rule in 3272; the named assertion must go red; restore):
--   mut:dp_keep_switch ......... 'REQ-10 the switch of the revenue plan stays on'
begin;
create extension if not exists pgtap;
select plan(33);

insert into organizations (id, name, built_in_roles_enabled) values
  ('32720000-0000-0000-0000-00000000000a', 'Calendar Org', true), ('32720000-0000-0000-0000-00000000000b', 'Calendar Other', true);
-- an organisation without a settings row has the plan off and works Monday to Friday
delete from org_revenue_plan_settings where org_id in ('32720000-0000-0000-0000-00000000000a', '32720000-0000-0000-0000-00000000000b');
create temp table who (k text primary key, role text, job text, org text, status text);
insert into who values
  ('a1', 'Admin', null, 'a', 'active'), ('a2', 'Finance', null, 'a', 'active'), ('a3', 'Executive', null, 'a', 'active'), ('a4', 'Project Manager', null, 'a', 'active'),
  ('a5', 'Engineer', null, 'a', 'active'), ('a6', 'Engineer', 'hr_officer', 'a', 'active'), ('b4', 'Engineer', 'field_user', 'a', 'active'),
  ('b5', 'Admin', null, 'a', 'disabled'), ('c1', 'Admin', null, 'b', 'active');
grant select on who to authenticated;
insert into auth.users (id, email) select ('32720000-0000-0000-0000-0000000000' || k)::uuid, 'cal-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select ('32720000-0000-0000-0000-0000000000' || k)::uuid, ('32720000-0000-0000-0000-00000000000' || org)::uuid, 'Cal ' || k, 'cal-' || k || '@example.com', role::user_role, status::profile_status, job from who;

create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"32720000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true) $$;
-- one call as the signed-in role: 'ok', or the refusal as "sqlstate code"
create function pg_temp.call(p_user text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1);
end $$;
create function pg_temp.dates(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  select string_agg(work_date || coalesce(' ' || label, ''), ', ' order by work_date) into v from public.org_non_working_dates;
  execute 'reset role';
  return coalesce(v, 'none');
end $$;
create function pg_temp.settings(p_org text default 'a') returns text language sql as $$
  select enabled || ' ' || working_weekdays::text from org_revenue_plan_settings where org_id = ('32720000-0000-0000-0000-00000000000' || p_org)::uuid $$;
create function pg_temp.october() returns integer language sql as $$
  select max(working_days_in_month) from org_working_days('32720000-0000-0000-0000-00000000000a', '2026-10-01', '2026-10-31') $$;

-- ── the plan is off and no settings row exists ──────────────────────────────────────────────────────
select is(pg_temp.settings(), null, 'the organisation has no settings row, so its plan is off');
select is(pg_temp.october(), 22, 'REQ-10 October 2026 has 22 working days from Monday to Friday');
select is(pg_temp.call('a1', $$select public.set_work_weekdays('{1,2,3,4,5,6}')$$), 'ok', 'REQ-10 an Admin sets the weekdays while the plan is off');
select is(pg_temp.settings(), 'false {1,2,3,4,5,6}', 'REQ-10 the new settings row keeps the plan off');
select is(pg_temp.october(), 27, 'REQ-10 October 2026 has 27 working days with Saturday');
select is(pg_temp.call('a1', $$select public.non_working_date_add('2026-10-14', 'Closure')$$), 'ok', 'REQ-10 an Admin adds a date while the plan is off');
select is(pg_temp.october(), 26, 'REQ-10 the listed date is no working day');
select is(pg_temp.dates('a1'), '2026-10-14 Closure', 'REQ-10 the Admin reads the list while the plan is off');
select is(pg_temp.call('a1', $$select public.non_working_date_relabel('2026-10-14', 'Closure', (select created_at from public.org_non_working_dates), 'Site closed')$$), 'ok', 'REQ-10 an Admin renames a date while the plan is off');
select is(pg_temp.dates('a5'), '2026-10-14 Site closed', 'any active member reads the list');
select is(pg_temp.dates('b4'), 'none', 'a field account reads no date');
select is(pg_temp.dates('b5'), 'none', 'a person who left reads no date');

-- ── who may write ───────────────────────────────────────────────────────────────────────────────────
create temp table writes (fn text primary key, call text, refusal text);
insert into writes values
  ('weekdays', $$select public.set_work_weekdays('{1}')$$, '42501 DP_ROLE'),
  ('add',      $$select public.non_working_date_add('2026-10-15', 'x')$$, '42501 WDT_ROLE'),
  ('remove',   $$select public.non_working_date_remove('2026-10-14')$$, '42501 WDT_ROLE'),
  ('relabel',  $$select public.non_working_date_relabel('2026-10-14', 'Site closed', (select created_at from public.org_non_working_dates), 'x')$$, '42501 WDT_ROLE'),
  ('remove if unchanged', $$select public.non_working_date_remove_if_unchanged('2026-10-14', 'Site closed', (select created_at from public.org_non_working_dates))$$, '42501 WDT_ROLE');
select is((select string_agg(k || ' ' || fn || ': ' || pg_temp.call(k, call), E'\n') from writes, who where k in ('a2', 'a3', 'a4', 'a5', 'a6') and pg_temp.call(k, call) <> refusal), null,
  'REQ-10 only an Admin writes the calendar');
select is((select string_agg(distinct pg_temp.call('b4', call), ', ') from writes), '42501 LIGHT_ACCOUNT', 'a field account is refused by every write');
select is((select string_agg(fn, ', ') from writes where pg_temp.call('b5', call) not like '42501 %'), null, 'an Admin who left is refused by every write');
select is(pg_temp.settings() || ' ' || pg_temp.dates('a1'), 'false {1,2,3,4,5,6} 2026-10-14 Site closed', 'the refused writes changed nothing');
select is((select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('set_work_weekdays', 'non_working_date_add', 'non_working_date_remove', 'non_working_date_relabel', 'non_working_date_remove_if_unchanged')
            and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), null, 'a signed-in person calls the writes and nobody else');

-- ── another organisation ────────────────────────────────────────────────────────────────────────────
select is(pg_temp.dates('c1'), 'none', 'INV-2 an Admin of another organisation sees no date');
select is(pg_temp.call('c1', $$select public.non_working_date_remove('2026-10-14')$$), 'ok', 'INV-2 a removal there touches the own list only');
select is(pg_temp.call('c1', $$select public.non_working_date_relabel('2026-10-14', 'Site closed', now(), 'x')$$), '40001 WDT_STALE', 'INV-2 nothing to rename there');
select is(pg_temp.call('c1', $$select public.set_work_weekdays('{7}')$$), 'ok', 'an Admin of another organisation sets the own weekdays');
select is(pg_temp.settings() || ' ' || pg_temp.dates('a1') || ' / ' || pg_temp.settings('b'), 'false {1,2,3,4,5,6} 2026-10-14 Site closed / false {7}', 'INV-2 each organisation keeps its own calendar');

-- ── the values that are refused ─────────────────────────────────────────────────────────────────────
select is((select string_agg(distinct pg_temp.call('a1', format('select public.set_work_weekdays(%L)', v)), ', ') from unnest(array['{}', '{0}', '{8}', '{1,1}', '{1,null}', null]) v), '23514 WRP_SETTINGS', 'an empty list, another number and a double weekday are refused');
select is(pg_temp.call('a1', $$select public.non_working_date_add('1999-12-31', null)$$) || ', ' || pg_temp.call('a1', $$select public.non_working_date_add('2026-10-16', repeat('x', 81))$$), '23514 WDT_DATE, 23514 WDT_LABEL', 'a wrong date and a long label are refused');

-- ── the plan is on ──────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.call('a1', $$select public.set_revenue_plan_settings(true, '{1,2,3,4,5}')$$), 'ok', 'an Admin switches the plan on');
select is(pg_temp.call('a1', $$select public.set_work_weekdays('{1,2,3}')$$), 'ok', 'an Admin sets the weekdays while the plan is on');
select is(pg_temp.settings(), 'true {1,2,3}', 'REQ-10 the switch of the revenue plan stays on');
select is(pg_temp.dates('a5'), '2026-10-14 Site closed', 'the list reads the same with the plan on');
select is(pg_temp.call('a1', $$select public.non_working_date_remove_if_unchanged('2026-10-14', 'Site closed', (select created_at from public.org_non_working_dates))$$), 'ok', 'an Admin removes the date');
select is(pg_temp.dates('a1'), 'none', 'the list is empty again');

-- ── the audit ───────────────────────────────────────────────────────────────────────────────────────
select is((select string_agg(action, ', ' order by action collate "C") from audit_events where org_id = '32720000-0000-0000-0000-00000000000a' and action like 'non_working_date.%'),
  'non_working_date.add, non_working_date.relabel, non_working_date.remove', 'each change of the list leaves one audit event');
select ok((select count(*) from audit_events where org_id = '32720000-0000-0000-0000-00000000000a' and actor_id = '32720000-0000-0000-0000-0000000000a1' and detail::text like '%working_weekdays%' and action not like 'revenue_plan%') >= 2, 'each change of the weekdays leaves an audit event with the person');
select is((select updated_by from org_revenue_plan_settings where org_id = '32720000-0000-0000-0000-00000000000a'), '32720000-0000-0000-0000-0000000000a1'::uuid, 'the settings row names the person who changed it');
select * from finish();
rollback;
