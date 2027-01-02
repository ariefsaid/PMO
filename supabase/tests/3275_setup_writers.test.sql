-- 3275_setup_writers.test.sql — the set-up data of daily profit. Migrations under test: 3275 (monthly cost of a machine), 3276 (home
-- projects), 3277 (settings, fuel prices, cost groups), 3278 (days that a bill covers), 3279 (home project in the two imports).
-- Every write is called as every role, allowed and refused, with a record of the own and of another organisation. A refusal for a record
-- of another organisation has the same words as a refusal for a record that does not exist.
-- MUTATION NOTES (break the rule in the migration; the named assertion must go red; restore):
--   mut:dp_monthly_ends_before ... 'REQ-05 a new start ends the current cost the day before'
--   mut:dp_monthly_before_later .. 'REQ-05 a start before a later row ends the day before that row'
--   mut:dp_monthly_owned ......... 'REQ-06 a rented machine takes no monthly cost'
--   mut:dp_home_vendor ........... 'REQ-07 a vendor worker has no home project'
--   mut:dp_home_closed ........... 'REQ-07 an archived, lost or declined project is no home project'
--   mut:dp_home_after ............ 'REQ-07 a start not after the latest home project is refused with the first allowed date'
--   mut:dp_cancel_future ......... 'REQ-08 a move that has started cannot be cancelled'
--   mut:dp_home_read ............. 'INV-4 the home projects of a person follow the rule of reading the person'
--   mut:dp_fuel_prices_shown ..... 'a reader whose prices are hidden gets no fuel price'
--   mut:dp_fuel_no_overwrite ..... 'REQ-24 an active fuel price on the same start is never overwritten'
--   mut:dp_bill_pa_project ....... 'REQ-26 the people who state the days of a bill are the people who may record it'
--   mut:dp_bill_opm_spend ........ 'an Operational Manager reads no cover of a purchase without a project'
--   mut:dp_stale_cost, mut:dp_stale_cover .. 'a save that would replace a row which the form did not show is refused as changed'
--   mut:dp_list_items, mut:dp_list_accounts .. 'two people who change one list both keep their change'
--   mut:dp_bill_one_machine ...... 'REQ-26 another group does not add a second row of the machine'
--   mut:dp_import_right .......... 'INV-4 a Project Manager imports people and no home project, in the check'
--   mut:dp_import_after .......... 'REQ-09 each import reason'
begin;
create extension if not exists pgtap;
select plan(133);

-- ── fixture: two organisations, one person for each right ───────────────────────────────────────────
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) values
  ('32750000-0000-0000-0000-00000000000a', 'DP Org', 'IDR', 'Asia/Jakarta', true),
  ('32750000-0000-0000-0000-00000000000b', 'DP Other', 'IDR', 'Asia/Jakarta', true);
create temp table who (k text primary key, label text, role text, job text, org text, status text);
insert into who values
  ('a1', 'Admin', 'Admin', null, 'a', 'active'), ('a2', 'Finance', 'Finance', null, 'a', 'active'), ('a3', 'Executive', 'Executive', null, 'a', 'active'),
  ('a4', 'PM', 'Project Manager', null, 'a', 'active'),
  ('a6', 'PCM', 'Project Manager', 'project_control_manager', 'a', 'active'), ('a7', 'OM', 'Project Manager', 'operational_manager', 'a', 'active'),
  ('a8', 'HR Officer', 'Engineer', 'hr_officer', 'a', 'active'), ('a9', 'Engineer', 'Engineer', null, 'a', 'active'),
  ('b1', 'Equipment Manager', 'Project Manager', 'equipment_manager', 'a', 'active'), ('b2', 'Equipment Officer', 'Engineer', 'equipment_officer', 'a', 'active'),
  ('b3', 'Project Administrator', 'Engineer', 'project_administrator', 'a', 'active'), ('b4', 'Field', 'Engineer', 'field_user', 'a', 'active'),
  ('b5', 'Left Finance', 'Finance', null, 'a', 'disabled'), ('c1', 'Other Admin', 'Admin', null, 'b', 'active');
grant select on who to authenticated;
insert into auth.users (id, email) select ('32750000-0000-0000-0000-0000000000' || k)::uuid, 'dps-' || k || '@example.com' from who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select ('32750000-0000-0000-0000-0000000000' || k)::uuid, ('32750000-0000-0000-0000-00000000000' || org)::uuid, label, 'dps-' || k || '@example.com', role::user_role, status::profile_status, job from who;
insert into projects (id, org_id, code, name, status, currency, archived_at) values
  ('32750000-0000-0000-0000-000000000c01', '32750000-0000-0000-0000-00000000000a', 'DPS-1', 'Warehouse South', 'Ongoing Project', 'IDR', null),
  ('32750000-0000-0000-0000-000000000c02', '32750000-0000-0000-0000-00000000000a', 'DPS-2', 'Harbour Road', 'Close Out', 'IDR', null),
  ('32750000-0000-0000-0000-000000000c03', '32750000-0000-0000-0000-00000000000a', 'DPS-3', 'Old Mill', 'Ongoing Project', 'IDR', now()),
  ('32750000-0000-0000-0000-000000000c04', '32750000-0000-0000-0000-00000000000a', 'DPS-4', 'Lost Bridge', 'Loss Tender', 'IDR', null),
  ('32750000-0000-0000-0000-000000000c05', '32750000-0000-0000-0000-00000000000a', 'DPS-5', 'Declined Pier', 'Declined', 'IDR', null),
  ('32750000-0000-0000-0000-000000000c09', '32750000-0000-0000-0000-00000000000b', 'DPS-9', 'Other site', 'Ongoing Project', 'IDR', null);
insert into companies (id, org_id, name, type) values ('32750000-0000-0000-0000-000000000701', '32750000-0000-0000-0000-00000000000a', 'DPS Vendor', 'Vendor');
insert into people (id, org_id, kind, code, name, vendor_company_id, profile_id) values
  ('32750000-0000-0000-0000-000000000f01', '32750000-0000-0000-0000-00000000000a', 'own', 'DPS-W1', 'Worker one', null, '32750000-0000-0000-0000-0000000000a9'),
  ('32750000-0000-0000-0000-000000000f02', '32750000-0000-0000-0000-00000000000a', 'own', 'DPS-W2', 'Worker two', null, null),
  ('32750000-0000-0000-0000-000000000f03', '32750000-0000-0000-0000-00000000000a', 'vendor', 'DPS-V1', 'Vendor worker', '32750000-0000-0000-0000-000000000701', null),
  ('32750000-0000-0000-0000-000000000f09', '32750000-0000-0000-0000-00000000000b', 'own', 'DPS-W9', 'Worker nine', null, null);
insert into equipment_assets (id, org_id, code, name, ownership) values
  ('32750000-0000-0000-0000-000000000e01', '32750000-0000-0000-0000-00000000000a', 'DPS-M1', 'Crane', 'owned'),
  ('32750000-0000-0000-0000-000000000e02', '32750000-0000-0000-0000-00000000000a', 'DPS-M2', 'Rented roller', 'rented'),
  ('32750000-0000-0000-0000-000000000e09', '32750000-0000-0000-0000-00000000000b', 'DPS-M9', 'Other crane', 'owned');
set local session_replication_role = replica;
insert into stock_items (id, org_id, code, name, unit_id) values
  ('32750000-0000-0000-0000-000000000601', '32750000-0000-0000-0000-00000000000a', 'DPS-F1', 'Diesel', gen_random_uuid()),
  ('32750000-0000-0000-0000-000000000609', '32750000-0000-0000-0000-00000000000b', 'DPS-F9', 'Other diesel', gen_random_uuid());
insert into purchase_types (id, org_id, name, is_rental) values ('32750000-0000-0000-0000-000000000d01', '32750000-0000-0000-0000-00000000000a', 'DPS rental', true);
insert into procurements (id, org_id, project_id, title, status, currency, requested_by_id, approved_by_id, purchase_type_id) values
  ('32750000-0000-0000-0000-000000000a01', '32750000-0000-0000-0000-00000000000a', '32750000-0000-0000-0000-000000000c01', 'Rental, approved', 'Ordered', 'IDR', '32750000-0000-0000-0000-0000000000a4', '32750000-0000-0000-0000-0000000000a3', '32750000-0000-0000-0000-000000000d01'),
  ('32750000-0000-0000-0000-000000000a02', '32750000-0000-0000-0000-00000000000a', '32750000-0000-0000-0000-000000000c01', 'Fuel, not approved', 'Requested', 'IDR', '32750000-0000-0000-0000-0000000000a4', null, null),
  ('32750000-0000-0000-0000-000000000a03', '32750000-0000-0000-0000-00000000000a', null, 'Head office', 'Ordered', 'IDR', '32750000-0000-0000-0000-0000000000a4', '32750000-0000-0000-0000-0000000000a3', null),
  ('32750000-0000-0000-0000-000000000a09', '32750000-0000-0000-0000-00000000000b', '32750000-0000-0000-0000-000000000c09', 'Other', 'Ordered', 'IDR', '32750000-0000-0000-0000-0000000000c1', null, null);
insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, vi_number, amount, currency, tax_treatment, tax_amount)
  select ('32750000-0000-0000-0000-000000000b0' || n)::uuid, ('32750000-0000-0000-0000-00000000000' || case when n = 9 then 'b' else 'a' end)::uuid,
         ('32750000-0000-0000-0000-000000000a0' || n)::uuid, 'Received', '2026-10-31', 'DPS-VI-' || n, 100, 'IDR', 'exclusive', 0 from unnest('{1,2,3,9}'::int[]) n;
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, fuel_litres, status, author_id, approver_id, approved_at, archived_at, kind) 
  select '32750000-0000-0000-0000-00000000000a', '32750000-0000-0000-0000-000000000e01', '32750000-0000-0000-0000-000000000c01', d::date, 5, 'hours', l, s,
         '32750000-0000-0000-0000-0000000000a9', case when s = 'Approved' then '32750000-0000-0000-0000-0000000000a1'::uuid end, case when s = 'Approved' then now() end,
         case when gone then now() end, k
    from (values ('2026-10-05', 20, 'Approved', false, 'work'), ('2026-10-05', 5, 'Approved', false, 'standby'), ('2026-10-06', null, 'Approved', false, 'work'),
                 ('2026-10-07', 20, 'Submitted', false, 'work'), ('2026-10-08', 20, 'Approved', true, 'work'), ('2026-10-20', 20, 'Approved', false, 'work'), ('2026-11-03', 20, 'Approved', false, 'work')) u(d, l, s, gone, k);
insert into erp_account_mirror (org_id, erp_name, company, account_name, root_type, report_type, is_group, account_currency, lft, rgt, refresh_id) values
  ('32750000-0000-0000-0000-00000000000a', '5100 - Site cost', 'DPS', 'Site cost', 'Expense', 'Profit and Loss', false, 'IDR', 1, 2, gen_random_uuid()),
  ('32750000-0000-0000-0000-00000000000b', '5900 - Other cost', 'DPS', 'Other cost', 'Expense', 'Profit and Loss', false, 'IDR', 1, 2, gen_random_uuid());
set local session_replication_role = origin;

create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"32750000-0000-0000-0000-0000000000' || p_user || '","role":"authenticated"}', true) $$;
-- one call as the signed-in role: 'ok', or the refusal as "sqlstate code". p_keep false takes the write back.
create function pg_temp.call(p_user text, p_sql text, p_keep boolean default true, p_words boolean default false) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  if not p_keep then raise exception 'taken back' using errcode = 'ZZ001'; end if;
  return 'ok';
exception when sqlstate 'ZZ001' then return 'ok';
when others then
  execute 'reset role';
  return sqlstate || ' ' || case when p_words then sqlerrm else split_part(sqlerrm, ':', 1) end;
end $$;
create function pg_temp.call_detail(p_user text, p_sql text) returns text language plpgsql as $$
declare v_detail text;
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  execute 'reset role';
  return sqlstate || ' ' || split_part(sqlerrm, ':', 1) || coalesce(' ' || (nullif(v_detail, '')::jsonb ->> 'date'), '');
end $$;
create function pg_temp.val(p_user text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  return v;
end $$;
-- the ids of this file: id('e01') is the machine, id('f01') the person
create function pg_temp.id(p text) returns text language sql immutable as $$ select '32750000-0000-0000-0000-' || lpad(p, 12, '0') $$;
-- the rows of one machine: start, end, amount
create function pg_temp.costs() returns text language sql as $$
  select string_agg(starts_on || '..' || coalesce(ends_on::text, '') || ' ' || amount, ', ' order by starts_on) from equipment_monthly_costs
   where asset_id = pg_temp.id('e01')::uuid and archived_at is null $$;
create function pg_temp.cost(p_user text, p_start text, p_amount text, p_asset text default 'e01', p_currency text default 'IDR') returns text language sql as $$
  select pg_temp.call(p_user, format('select public.save_equipment_monthly_cost(%L)', jsonb_build_object('asset_id', pg_temp.id(p_asset), 'starts_on', p_start, 'amount', p_amount, 'currency', p_currency))) $$;
create function pg_temp.home(p_user text, p_kind text, p_subject text, p_project text, p_start text) returns text language sql as $$
  select pg_temp.call(p_user, format('select public.save_%s_home_project(%L)', p_kind,
    jsonb_build_object(case p_kind when 'people' then 'worker_id' else 'asset_id' end, pg_temp.id(p_subject), 'project_id', pg_temp.id(p_project), 'starts_on', p_start))) $$;
create function pg_temp.home_detail(p_user text, p_kind text, p_subject text, p_project text, p_start text) returns text language sql as $$
  select pg_temp.call_detail(p_user, format('select public.save_%s_home_project(%L)', p_kind,
    jsonb_build_object(case p_kind when 'people' then 'worker_id' else 'asset_id' end, pg_temp.id(p_subject), 'project_id', pg_temp.id(p_project), 'starts_on', p_start))) $$;
create function pg_temp.home_id(p_user text, p_kind text, p_subject text, p_project text, p_start text) returns text language sql as $$
  select pg_temp.val(p_user, format('select public.save_%s_home_project(%L) ->> ''id''', p_kind,
    jsonb_build_object(case p_kind when 'people' then 'worker_id' else 'asset_id' end, pg_temp.id(p_subject), 'project_id', pg_temp.id(p_project), 'starts_on', p_start))) $$;

-- ── who may write, for every write function ─────────────────────────────────────────────────────────
-- %s is the record that the call names. own: of the caller's organisation. other: of another organisation. Each write is taken back.
insert into equipment_monthly_costs (id, org_id, asset_id, starts_on, amount, currency) values
  (pg_temp.id('101')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e01')::uuid, '2025-01-01', 1, 'IDR'), (pg_temp.id('109')::uuid, pg_temp.id('00b')::uuid, pg_temp.id('e09')::uuid, '2025-01-01', 1, 'IDR');
insert into people_home_projects (id, org_id, worker_id, project_id, starts_on) values
  (pg_temp.id('201')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('f02')::uuid, null, '2100-01-01'), (pg_temp.id('209')::uuid, pg_temp.id('00b')::uuid, pg_temp.id('f09')::uuid, null, '2100-01-01');
insert into equipment_home_projects (id, org_id, asset_id, project_id, starts_on) values
  (pg_temp.id('301')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, null, '2100-01-01'), (pg_temp.id('309')::uuid, pg_temp.id('00b')::uuid, pg_temp.id('e09')::uuid, null, '2100-01-01');
insert into fuel_prices (id, org_id, starts_on, price_per_litre, currency) values
  (pg_temp.id('401')::uuid, pg_temp.id('00a')::uuid, '2025-01-01', 1, 'IDR'), (pg_temp.id('409')::uuid, pg_temp.id('00b')::uuid, '2025-01-01', 1, 'IDR');
insert into dp_bill_covers (id, org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values
  (pg_temp.id('501')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('b01')::uuid, 'machines_day_hour', pg_temp.id('e02')::uuid, '2026-01-01', '2026-01-31'),
  (pg_temp.id('509')::uuid, pg_temp.id('00b')::uuid, pg_temp.id('b09')::uuid, 'fuel', null, '2026-01-01', '2026-01-31');
create temp table writes (fn text primary key, call text, own text, other text, who text);
insert into writes values
  ('save monthly cost', $$select public.save_equipment_monthly_cost('{"asset_id":"%s","starts_on":"2026-10-01","amount":5,"currency":"IDR"}')$$, 'e01', 'e09', 'Admin, Finance, PM, Equipment Manager, Equipment Officer'),
  ('end monthly cost', $$select public.end_equipment_monthly_cost('%s', '2026-10-01')$$, '101', '109', 'Admin, Finance, PM, Equipment Manager, Equipment Officer'),
  ('save home of a person', $$select public.save_people_home_project('{"worker_id":"%s","project_id":null,"starts_on":"2026-10-01"}')$$, 'f01', 'f09', 'Admin, Finance, HR Officer'),
  ('save project of a person', $$select public.save_people_home_project('{"worker_id":"32750000-0000-0000-0000-000000000f01","project_id":"%s","starts_on":"2026-10-01"}')$$, 'c01', 'c09', 'Admin, Finance, HR Officer'),
  ('cancel home of a person', $$select public.cancel_people_home_project('%s')$$, '201', '209', 'Admin, Finance, HR Officer'),
  ('save home of a machine', $$select public.save_equipment_home_project('{"asset_id":"%s","project_id":null,"starts_on":"2026-10-01"}')$$, 'e01', 'e09', 'Admin, PM, Equipment Manager'),
  ('save project of a machine', $$select public.save_equipment_home_project('{"asset_id":"32750000-0000-0000-0000-000000000e01","project_id":"%s","starts_on":"2026-10-01"}')$$, 'c01', 'c09', 'Admin, PM, Equipment Manager'),
  ('cancel home of a machine', $$select public.cancel_equipment_home_project('%s')$$, '301', '309', 'Admin, PM, Equipment Manager'),
  ('save fuel price', $$select public.save_fuel_price('{"starts_on":"2026-10-01","price_per_litre":5,"currency":"IDR"}')$$, null, null, 'Admin, Finance'),
  ('archive fuel price', $$select public.archive_fuel_price('%s')$$, '401', '409', 'Admin, Finance'),
  ('save settings', $$select public.save_daily_profit_settings('{"fuel_method":"price","fuel_item_ids":["%s"]}')$$, '601', '609', 'Admin, Finance'),
  ('save ledger accounts', $$select public.save_daily_profit_settings('{"erp_only_accounts":["5100 - Site cost"]}')$$, null, null, 'Admin'),
  ('save cost group', $$select public.save_daily_cost_group('{"group_key":"fuel","name":"Diesel","mark":"fixed"}')$$, null, null, 'Admin'),
  ('save cover', $$select public.save_dp_bill_cover('{"invoice_id":"%s","group_key":"fuel","asset_id":null,"cover_from":"2026-10-01","cover_to":"2026-10-31"}')$$, 'b01', 'b09',
    'Admin, Finance, Executive, PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator'),
  ('save cover of a machine', $$select public.save_dp_bill_cover('{"invoice_id":"32750000-0000-0000-0000-000000000b01","group_key":"machines_monthly","asset_id":"%s","cover_from":"2026-10-01","cover_to":"2026-10-31"}')$$, 'e02', 'e09',
    'Admin, Finance, Executive, PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator'),
  ('remove cover', $$select public.remove_dp_bill_cover('%s')$$, '501', '509', 'Admin, Finance, Executive, PM, PCM, OM, Equipment Manager, Equipment Officer, Project Administrator');
create function pg_temp.sql_of(p_call text, p_id text) returns text language sql immutable as $$ select replace(p_call, '%s', coalesce(pg_temp.id(p_id), '')) $$;
create temp table outcome as select w.fn, p.k, p.label, w.who, pg_temp.call(p.k, pg_temp.sql_of(w.call, w.own), false) as got from writes w, who p where p.org = 'a';
select is((select string_agg(fn || ': ' || admitted, E'\n') from (select fn, who, coalesce(string_agg(label, ', ' order by k) filter (where got = 'ok'), 'nobody') as admitted from outcome group by fn, who) o where admitted <> who), null,
  'each write admits exactly the people of its right');
select is((select string_agg(distinct got, ', ') from outcome where got <> 'ok' and k not in ('b4', 'b5')), '42501 DP_ROLE', 'a person without the right gets the coded refusal from every write');
select is((select string_agg(distinct got, ', ') from outcome where k = 'b4'), '42501 LIGHT_ACCOUNT', 'a field account is refused by every write');
select is((select string_agg(fn, ', ') from outcome where k = 'b5' and got not like '42501 %'), null, 'a person who left is refused by every write');
-- a record of another organisation, asked by everyone who holds the right: the words of a record that does not exist
select is((select string_agg(w.fn || ' ' || p.label || ': ' || x.got, E'\n') from writes w join who p on p.org = 'a' and p.label = any (string_to_array(w.who, ', '))
            cross join lateral (select pg_temp.call(p.k, pg_temp.sql_of(w.call, w.other), false, true) as got, pg_temp.call(p.k, pg_temp.sql_of(w.call, 'fff'), false, true) as unknown) x
            where w.other is not null and (x.got not like 'P0002 DP_NOT_FOUND: %' or x.got <> x.unknown)), null, 'INV-2 no write tells that a record of another organisation exists');
select is((select string_agg(w.fn || ': ' || x.got, E'\n') from writes w cross join lateral (select pg_temp.call('c1', pg_temp.sql_of(w.call, w.own), false) as got) x
            where w.own is not null and x.got <> 'P0002 DP_NOT_FOUND'), null, 'INV-2 an Admin of another organisation finds none of the records');
select is((select string_agg(w.fn || ': ' || x.got, E'\n') from writes w cross join lateral (select pg_temp.call('a9', pg_temp.sql_of(w.call, w.other), false) as got) x
            where w.other is not null and w.fn not like '%cover%' and x.got <> '42501 DP_ROLE'), null, 'a person without the right gets the same refusal for any record');
select is((select count(*) from equipment_monthly_costs where starts_on = '2026-10-01') + (select count(*) from daily_profit_settings), 0::bigint, 'the calls above left nothing behind');
select is((select string_agg(has_function_privilege('anon', f, 'execute') || ' ' || has_function_privilege('authenticated', f, 'execute'), ', ') from unnest(array['public.cancel_people_home_project(uuid)', 'public.cancel_equipment_home_project(uuid)']) f),
  'false true, false true', 'the two cancel functions are for a signed-in person');

-- ── monthly cost of an owned machine ────────────────────────────────────────────────────────────────
delete from equipment_monthly_costs;
select is(pg_temp.cost('b1', '2026-10-01', '22000000'), 'ok', 'REQ-05 the Equipment Manager enters a monthly cost');
select is(pg_temp.cost('b1', '2026-12-01', '26000000'), 'ok', 'REQ-05 a later cost');
select is(pg_temp.costs(), '2026-10-01..2026-11-30 22000000.00, 2026-12-01.. 26000000.00', 'REQ-05 a new start ends the current cost the day before');
select is(pg_temp.cost('a2', '2026-11-01', '24000000.50'), 'ok', 'REQ-05 Finance enters a cost between two');
select is(pg_temp.costs(), '2026-10-01..2026-10-31 22000000.00, 2026-11-01..2026-11-30 24000000.50, 2026-12-01.. 26000000.00', 'REQ-05 a start before a later row ends the day before that row');
select is(pg_temp.cost('b1', '2026-09-01', '20000000'), 'ok', 'REQ-05 a cost before the first');
select is(pg_temp.costs(), '2026-09-01..2026-09-30 20000000.00, 2026-10-01..2026-10-31 22000000.00, 2026-11-01..2026-11-30 24000000.50, 2026-12-01.. 26000000.00', 'REQ-05 an earlier start leaves the rows after it as they are');
create temp table kept as select id from equipment_monthly_costs where starts_on = '2026-11-01';
select is(pg_temp.cost('b1', '2026-11-01', '25000000'), 'ok', 'REQ-05 the same start again');
select is((select e.id::text || ' ' || e.amount || ' ' || e.ends_on from equipment_monthly_costs e where e.starts_on = '2026-11-01'), (select id || ' 25000000.00 2026-11-30' from kept), 'REQ-05 the same start replaces the amount on the same row');
create function pg_temp.end_cost(p_start date, p_end text) returns text language sql as $$
  select pg_temp.call('b1', format('select public.end_equipment_monthly_cost(%L, %L)', (select id from equipment_monthly_costs where starts_on = p_start), p_end)) $$;
select is(pg_temp.end_cost('2026-12-01', '2026-12-31'), 'ok', 'REQ-05 a cost ends on its last day');
select is(pg_temp.end_cost('2026-12-01', '2026-11-30') || ', ' || pg_temp.end_cost('2026-12-01', null) || ', ' || pg_temp.end_cost('2026-10-01', '2026-11-01') || ', ' || pg_temp.end_cost('2026-12-01', '2101-01-01'),
  '23514 DP_BAD_DATE, 23514 DP_BAD_DATE, 23514 DP_BAD_DATE, 23514 DP_BAD_DATE', 'REQ-05 an end before the start, without a date, over the next cost or after 2100 is refused');
select is(pg_temp.cost('b1', '2027-02-01', '27000000'), 'ok', 'REQ-05 a cost after a gap');
select is((select string_agg(starts_on || '..' || coalesce(ends_on::text, ''), ', ' order by starts_on) from equipment_monthly_costs where starts_on >= '2026-12-01'), '2026-12-01..2026-12-31, 2027-02-01..', 'REQ-05 an end that was set stays');
select is((select count(*) from equipment_monthly_costs a join equipment_monthly_costs b on a.asset_id = b.asset_id and a.id < b.id
            and daterange(a.starts_on, a.ends_on, '[]') && daterange(b.starts_on, b.ends_on, '[]')), 0::bigint, 'REQ-05 no two costs of a machine share a day');
select is(pg_temp.cost('b1', '2026-10-01', '5', 'e02'), '23514 DP_NOT_OWNED', 'REQ-06 a rented machine takes no monthly cost');
select is((select string_agg(distinct pg_temp.cost('b1', '2026-10-01', a), ', ') from unnest(array['0', '-5', '1000000000000', '5.001', 'NaN', 'Infinity', 'five', '', null]) a), '23514 DP_BAD_AMOUNT', 'REQ-05 an amount is above 0, below 1e12 and has at most 2 decimals');
select is((select string_agg(distinct pg_temp.cost('b1', d, '5'), ', ') from unnest(array['1999-12-31', '2101-01-01', '2026-02-30', '01/10/2026', 'today', 'infinity', '', null]) d), '23514 DP_BAD_DATE', 'REQ-05 a start is a real date from 2000 to 2100');
select is(pg_temp.cost('b1', '2026-10-01', '5', 'e01', 'XX') || ', ' || pg_temp.cost('b1', '2026-10-01', '5', 'e01', null), '22023 currency must be a current ISO 4217 code, 22023 currency must be a current ISO 4217 code', 'REQ-05 a cost names its currency');
select is(pg_temp.val('b1', $$select string_agg(x ->> 'startsOn' || ' ' || coalesce(x ->> 'endsOn', '-') || ' ' || (x ->> 'amount') || ' ' || (x ->> 'currency'), ', ' order by n) from jsonb_array_elements(public.get_equipment_monthly_costs('32750000-0000-0000-0000-000000000e01')) with ordinality j(x, n) where n <= 2$$),
  '2027-02-01 - 27000000.00 IDR, 2026-12-01 2026-12-31 26000000.00 IDR', 'REQ-05 the costs come back newest first');
create function pg_temp.readers(p_sql text) returns text language sql as $$
  select string_agg(label, ', ' order by k) from who where status = 'active' and k <> 'b4' and pg_temp.val(k, p_sql) <> '[]' $$;
select is(pg_temp.readers($$select public.get_equipment_monthly_costs('32750000-0000-0000-0000-000000000e01')$$), 'Admin, Finance, Executive, PM, PCM, OM, Equipment Manager, Equipment Officer', 'REQ-05 who reads the monthly cost: the readers of the rental terms');
select is((select string_agg(distinct a.action || ' ' || (select string_agg(k, ',' order by k) from jsonb_object_keys(a.detail) k), '; ') from audit_events a where a.org_id = pg_temp.id('00a')::uuid and a.action like 'equipment_monthly_cost.%'),
  'equipment_monthly_cost.end asset_id,ends_on,starts_on; equipment_monthly_cost.save asset_id,ends_on,starts_on', 'each write is in the audit log, without an amount');

-- ── home projects ───────────────────────────────────────────────────────────────────────────────────
delete from people_home_projects; delete from equipment_home_projects;
select is(has_function_privilege('anon', 'public.dp_home_start_check(uuid, text, uuid, uuid, date, jsonb)', 'execute') || ' ' ||
          has_function_privilege('authenticated', 'public.dp_home_start_check(uuid, text, uuid, uuid, date, jsonb)', 'execute'),
  'false false', 'dp_home_start_check is internal');
select is(pg_temp.home('a8', 'people', 'f01', 'c01', '2026-10-01') || ' ' || pg_temp.home('a8', 'people', 'f01', 'c02', '2026-11-01') || ' ' || pg_temp.home('a2', 'people', 'f01', null, '2026-12-01'), 'ok ok ok', 'REQ-07 the HR Officer and Finance set the home project of a person');
select is((select string_agg(h.starts_on || ' ' || coalesce(p.code, '-'), ', ' order by h.starts_on) from people_home_projects h left join projects p on p.id = h.project_id where h.worker_id = pg_temp.id('f01')::uuid),
  '2026-10-01 DPS-1, 2026-11-01 DPS-2, 2026-12-01 -', 'REQ-08 a move keeps the earlier home project, and a move to no project ends it');
select is(
  pg_temp.home_detail('a1', 'people', 'f01', 'c01', '2026-12-01') || ', ' ||
  pg_temp.home_detail('a1', 'people', 'f01', 'c02', '2026-10-01') || ', ' ||
  pg_temp.home_detail('a1', 'people', 'f01', 'c01', '2026-11-15'),
  '23514 DP_HOME_NOT_AFTER 2026-12-02, 23514 DP_HOME_NOT_AFTER 2026-12-02, 23514 DP_HOME_NOT_AFTER 2026-12-02',
  'REQ-07 a start not after the latest home project is refused with the first allowed date');
create temp table before_repeat_home as select count(*) as a from audit_events;
select is(
  (pg_temp.home_id('a1', 'people', 'f01', null, '2026-12-01') = (select id::text from people_home_projects where worker_id = pg_temp.id('f01')::uuid and starts_on = '2026-12-01'))::text || ' ' ||
  (pg_temp.home_id('a1', 'people', 'f01', 'c01', '2026-10-01') = (select id::text from people_home_projects where worker_id = pg_temp.id('f01')::uuid and starts_on = '2026-10-01'))::text || ' ' ||
  ((select count(*) from audit_events) = (select a from before_repeat_home))::text,
  'true true true',
  'REQ-07 the same project and start as any saved row is accepted and changes nothing');
select is(pg_temp.home('a1', 'people', 'f01', 'c01', '2026-12-02'), 'ok', 'REQ-07 a move on the first allowed date is accepted');
select is(pg_temp.val('a8', $$select string_agg(concat_ws(' ', x ->> 'startsOn', coalesce(x ->> 'projectName', '-'), x ->> 'changedBy', (x ? 'id')::text, (x ? 'changedAt')::text, (x ->> 'projectId') is not null), ', ' order by n)
    from jsonb_array_elements(public.get_people_home_projects('32750000-0000-0000-0000-000000000f01')) with ordinality j(x, n)$$),
  '2026-12-02 Warehouse South Admin true true t, 2026-12-01 - Finance true true f, 2026-11-01 Harbour Road HR Officer true true t, 2026-10-01 Warehouse South HR Officer true true t', 'REQ-07 the rows come back newest first with who changed them');
select is(pg_temp.home('a8', 'people', 'f03', 'c01', '2026-10-01'), '23514 DP_VENDOR_WORKER', 'REQ-07 a vendor worker has no home project');
select is((select string_agg(pg_temp.home('a1', k, s, p, '2026-10-01'), ', ') from (values ('people', 'f02'), ('equipment', 'e01')) x(k, s), unnest(array['c03', 'c04', 'c05']) p),
  'P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND', 'REQ-07 an archived, lost or declined project is no home project');
select is((select string_agg(distinct pg_temp.home('a1', k, s, 'c01', d), ', ') from (values ('people', 'f02'), ('equipment', 'e01')) x(k, s), unnest(array['1999-12-31', '2101-01-01', '2026-02-30', '', null]) d), '23514 DP_BAD_DATE', 'REQ-07 a start is a real date from 2000 to 2100');
select is(pg_temp.home('b1', 'equipment', 'e01', 'c01', '2026-10-01') || ' ' || pg_temp.home('a4', 'equipment', 'e01', 'c02', '2026-11-01') || ' ' || pg_temp.home('b1', 'equipment', 'e02', 'c01', '2026-10-01'), 'ok ok ok', 'REQ-07 the Equipment Manager and a Project Manager without a job role set the home project of a machine, owned or rented');
select is(
  pg_temp.home_detail('b1', 'equipment', 'e01', 'c01', '2026-11-01') || ', ' ||
  pg_temp.home_detail('b1', 'equipment', 'e01', 'c02', '2026-10-15') || ', ' ||
  (pg_temp.home_id('b1', 'equipment', 'e01', 'c01', '2026-10-01') = (select id::text from equipment_home_projects where asset_id = pg_temp.id('e01')::uuid and starts_on = '2026-10-01'))::text,
  '23514 DP_HOME_NOT_AFTER 2026-11-02, 23514 DP_HOME_NOT_AFTER 2026-11-02, true',
  'REQ-07 the same start-date rule holds for a machine');
select is(pg_temp.val('a9', $$select string_agg(x ->> 'startsOn' || ' ' || (x ->> 'projectName'), ', ' order by n) from jsonb_array_elements(public.get_equipment_home_projects('32750000-0000-0000-0000-000000000e01')) with ordinality j(x, n)$$),
  '2026-11-01 Harbour Road, 2026-10-01 Warehouse South', 'REQ-08 every member reads the home projects of a machine');
-- a statement reads the rows from before its own saves, so the save is a statement of its own
create temp table machine_to_none as select pg_temp.home('b1', 'equipment', 'e01', null, '2026-12-01') || ', ' ||
  pg_temp.home_detail('b1', 'equipment', 'e01', 'c01', '2026-12-01') as saved;
select is(
  (select saved from machine_to_none) || ', ' ||
  (pg_temp.home_id('b1', 'equipment', 'e01', null, '2026-12-01') = (select id::text from equipment_home_projects where asset_id = pg_temp.id('e01')::uuid and starts_on = '2026-12-01'))::text || ', ' ||
  pg_temp.val('a9', $$select string_agg(x ->> 'startsOn' || ' ' || coalesce(x ->> 'projectName', '-'), ', ' order by n) from jsonb_array_elements(public.get_equipment_home_projects('32750000-0000-0000-0000-000000000e01')) with ordinality j(x, n)$$),
  'ok, 23514 DP_HOME_NOT_AFTER 2026-12-02, true, 2026-12-01 -, 2026-11-01 Harbour Road, 2026-10-01 Warehouse South',
  'REQ-08 a machine can move to no home project from a date under the same start rule');
select is(pg_temp.readers($$select public.get_equipment_home_projects('32750000-0000-0000-0000-000000000e01')$$), 'Admin, Finance, Executive, PM, PCM, OM, HR Officer, Engineer, Equipment Manager, Equipment Officer, Project Administrator', 'INV-2 who reads the home projects of a machine');
-- worker one is the Engineer. Worker two is nobody's own row.
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values (pg_temp.id('00a')::uuid, pg_temp.id('f02')::uuid, pg_temp.id('c01')::uuid, '2026-10-01');
select is((select string_agg(distinct w.label || ' ' || f, ', ') from who w, unnest(array['f01', 'f02']) f where w.status = 'active' and w.k <> 'b4'
            and (pg_temp.val(w.k, format('select public.get_people_home_projects(%L)', pg_temp.id(f))) <> '[]') is distinct from (pg_temp.val(w.k, format('select count(*) from public.people where id = %L', pg_temp.id(f))) = '1')), null,
  'INV-4 the home projects of a person follow the rule of reading the person');
select is(pg_temp.readers($$select public.get_people_home_projects('32750000-0000-0000-0000-000000000f01')$$) like '%Engineer%' and pg_temp.readers($$select public.get_people_home_projects('32750000-0000-0000-0000-000000000f02')$$) not like '%Engineer%', true,
  'INV-4 a person without the right reads their own home project and no other');
select is((select string_agg(distinct a.action, ', ') from audit_events a where a.org_id = pg_temp.id('00a')::uuid and a.action like '%home_project.save'), 'equipment_home_project.save, people_home_project.save', 'each home project is in the audit log');

-- cancel: only a move that starts after the local day of the organisation
insert into people_home_projects (id, org_id, worker_id, project_id, starts_on)
  select pg_temp.id('21' || n)::uuid, pg_temp.id('00a')::uuid, pg_temp.id('f02')::uuid, pg_temp.id('c02')::uuid, org_today(pg_temp.id('00a')::uuid) + n from generate_series(0, 1) n;
insert into equipment_home_projects (id, org_id, asset_id, project_id, starts_on)
  select pg_temp.id('31' || n)::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, pg_temp.id('c02')::uuid, org_today(pg_temp.id('00a')::uuid) + n from generate_series(0, 1) n;
select is(pg_temp.call('a8', $$select public.cancel_people_home_project('32750000-0000-0000-0000-000000000210')$$, true, true) || ' | ' || pg_temp.call('b1', $$select public.cancel_equipment_home_project('32750000-0000-0000-0000-000000000310')$$, true, true),
  '23514 DP_NOT_FUTURE: only a move that has not started can be cancelled | 23514 DP_NOT_FUTURE: only a move that has not started can be cancelled', 'REQ-08 a move that has started cannot be cancelled');
select is(pg_temp.call('a8', $$select public.cancel_people_home_project('32750000-0000-0000-0000-000000000211')$$) || ' ' || pg_temp.call('b1', $$select public.cancel_equipment_home_project('32750000-0000-0000-0000-000000000311')$$), 'ok ok', 'REQ-08 a move that starts tomorrow is cancelled');
select is((select count(*) filter (where id = pg_temp.id('211')::uuid) || ' ' || count(*) filter (where id = pg_temp.id('210')::uuid) from people_home_projects) || ' ' ||
          (select count(*) filter (where id = pg_temp.id('311')::uuid) || ' ' || count(*) filter (where id = pg_temp.id('310')::uuid) from equipment_home_projects), '0 1 0 1', 'REQ-08 a cancel removes that one row');
select is((select string_agg(a.action, ', ' order by a.action) from audit_events a where a.org_id = pg_temp.id('00a')::uuid and a.action like '%home_project.cancel'), 'equipment_home_project.cancel, people_home_project.cancel', 'a cancel is in the audit log');

-- ── settings, fuel prices and cost groups ───────────────────────────────────────────────────────────
delete from fuel_prices;
create function pg_temp.fuel(p_start text, p_price text, p_user text default 'a2', p_currency text default 'IDR') returns text language sql as $$
  select pg_temp.call(p_user, format('select public.save_fuel_price(%L)', jsonb_build_object('starts_on', p_start, 'price_per_litre', p_price, 'currency', p_currency))) $$;
create function pg_temp.fuel_detail(p_start text, p_price text, p_user text default 'a2', p_currency text default 'IDR') returns text language sql as $$
  select pg_temp.call_detail(p_user, format('select public.save_fuel_price(%L)', jsonb_build_object('starts_on', p_start, 'price_per_litre', p_price, 'currency', p_currency))) $$;
create function pg_temp.fuel_id(p_start text, p_price text, p_user text default 'a2', p_currency text default 'IDR') returns text language sql as $$
  select pg_temp.val(p_user, format('select public.save_fuel_price(%L) ->> ''id''', jsonb_build_object('starts_on', p_start, 'price_per_litre', p_price, 'currency', p_currency))) $$;
select is(pg_temp.fuel('2026-10-01', '14000') || ' ' || pg_temp.fuel('2026-11-01', '14500.1234') || ' ' || pg_temp.fuel('2026-10-01', '9', 'c1'), 'ok ok ok', 'REQ-24 Finance enters a price per litre by start date');
select is(pg_temp.fuel_detail('2026-10-01', '13900') || ', ' || pg_temp.fuel_detail('2026-10-01', '14000', 'a2', 'USD'),
  '23505 DP_FUEL_PRICE_EXISTS 2026-10-01, 23505 DP_FUEL_PRICE_EXISTS 2026-10-01',
  'REQ-24 an active fuel price on the same start is never overwritten');
create temp table before_repeat_fuel as select count(*) as a from audit_events;
select is(
  (pg_temp.fuel_id('2026-10-01', '14000') = (select id::text from fuel_prices where org_id = pg_temp.id('00a')::uuid and starts_on = '2026-10-01' and archived_at is null))::text || ' ' ||
  ((select count(*) from audit_events) = (select a from before_repeat_fuel))::text,
  'true true', 'REQ-24 saving the same fuel price and currency on the same start changes nothing');
select is(pg_temp.val('a3', $$select string_agg(x ->> 'startsOn' || ' ' || (x ->> 'pricePerLitre') || ' ' || (x ->> 'currency') || ' ' || (x ->> 'daysUsed'), ', ' order by n) from jsonb_array_elements(public.get_daily_profit_setup() -> 'fuelPrices') with ordinality j(x, n)$$),
  '2026-11-01 14500.1234 IDR 1, 2026-10-01 14000.0000 IDR 2', 'REQ-24 the earlier price stays intact, and each price states the days with approved litres that it prices');
select is((select string_agg(distinct pg_temp.fuel('2026-10-01', a), ', ') from unnest(array['0', '-1', '1.00001', 'NaN', '10000000000', 'x', null]) a) || ', ' || pg_temp.fuel('2026-13-01', '5'), '23514 DP_BAD_AMOUNT, 23514 DP_BAD_DATE', 'REQ-24 a price is above 0 with at most 4 decimals, from a real date');
select is((select string_agg(pg_temp.call('a2', format('select public.archive_fuel_price(%L)', id)), ' ') from fuel_prices where starts_on = '2026-11-01'), 'ok', 'REQ-24 Finance archives a price');
select is((select pg_temp.call('a2', format('select public.archive_fuel_price(%L)', id)) from fuel_prices where starts_on = '2026-11-01'), 'P0002 DP_NOT_FOUND', 'REQ-24 an archived price is gone');
-- a statement reads the rows from before its own saves, so each save is a statement of its own
create temp table fuel_again as select pg_temp.fuel('2026-11-01', '14800') as saved;
select is(
  (select saved from fuel_again) || ' ' ||
  (select count(*) from fuel_prices where org_id = pg_temp.id('00a')::uuid and starts_on = '2026-11-01') || ' ' ||
  (select string_agg(pg_temp.call('a2', format('select public.archive_fuel_price(%L)', id)), ' ') from fuel_prices where org_id = pg_temp.id('00a')::uuid and starts_on = '2026-11-01' and archived_at is null),
  'ok 2 ok', 'REQ-24 after archiving an earlier price, a new price can be added on that start date');
select is(pg_temp.val('a1', $$select string_agg(x ->> 'startsOn' || ' ' || (x ->> 'daysUsed'), ', ') from jsonb_array_elements(public.get_daily_profit_setup() -> 'fuelPrices') x$$), '2026-10-01 3', 'REQ-24 the earlier price then prices the later days');

create function pg_temp.settings(p_user text, p jsonb) returns text language sql as $$ select pg_temp.call(p_user, format('select public.save_daily_profit_settings(%L)', p)) $$;
select is(pg_temp.settings('a2', '{"fuel_item_ids":["32750000-0000-0000-0000-000000000601","32750000-0000-0000-0000-000000000601"]}') || ' ' || pg_temp.settings('a1', '{"erp_only_accounts":[" 5100 - Site cost ","5100 - Site cost"]}') || ' ' || pg_temp.settings('a2', '{"fuel_method":"price"}'), 'ok ok ok', 'REQ-24 the settings are saved one by one');
select is((select fuel_method || ' ' || fuel_item_ids::text || ' ' || erp_only_accounts::text || ' ' || updated_by from daily_profit_settings where org_id = pg_temp.id('00a')::uuid), 'price {32750000-0000-0000-0000-000000000601} {"5100 - Site cost"} ' || pg_temp.id('0a2'), 'a key that is absent keeps its value');
select is(pg_temp.settings('a1', '{"erp_only_accounts":["5900 - Other cost"]}') || ', ' || pg_temp.settings('a1', '{"erp_only_accounts":["none"]}') || ', ' || pg_temp.settings('a1', '{"fuel_item_ids":["32750000-0000-0000-0000-000000000609"]}'), 'P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND', 'INV-2 an account or item of another organisation is not found');
delete from erp_account_mirror where org_id = pg_temp.id('00a')::uuid;
select is(pg_temp.settings('a1', '{"erp_only_accounts":["5100 - Site cost"]}'), 'ok', 'REQ-44 an account that is already on the list stays when it left the chart');
select is((select string_agg(distinct pg_temp.settings('a1', s), ', ') from unnest(array['{"fuel_method":"gas"}', '{"fuel_method":null}', '{"fuel_item_ids":null}', '{"fuel_item_ids":"x"}', '{"erp_only_accounts":{}}', '[]']::jsonb[]) s), '22023 the daily profit settings are malformed', 'a malformed setting is refused');
select is(pg_temp.val('a1', $$select (public.get_daily_profit_setup() -> 'settings')::text$$)::jsonb, '{"fuelMethod":"price","fuelItemIds":["32750000-0000-0000-0000-000000000601"],"erpOnlyAccounts":["5100 - Site cost"],"canEdit":true,"erpConnected":false}'::jsonb, 'the Admin reads the settings');
select is(pg_temp.val('a3', $$select (public.get_daily_profit_setup() -> 'settings')::text$$)::jsonb, '{"fuelMethod":"price","fuelItemIds":["32750000-0000-0000-0000-000000000601"],"erpOnlyAccounts":[],"canEdit":false,"erpConnected":false}'::jsonb, 'REQ-44 a reader who is not an Admin gets no ledger account');
select is(pg_temp.val('c1', $$select (public.get_daily_profit_setup() -> 'settings')::text$$)::jsonb, '{"fuelMethod":"stock","fuelItemIds":[],"erpOnlyAccounts":[],"canEdit":true,"erpConnected":false}'::jsonb, 'INV-1 an organisation without a settings row has the start values');
select is(pg_temp.val('c1', $$select string_agg(x ->> 'pricePerLitre', ', ') from jsonb_array_elements(public.get_daily_profit_setup() -> 'fuelPrices') x$$), '9.0000', 'INV-2 each organisation reads its own fuel price');
set local session_replication_role = replica;
insert into external_org_bindings (org_id, external_tier, status, site_url, secret_ref) values (pg_temp.id('00a')::uuid, 'erpnext', 'active', 'https://erp.example.com', 'none');
set local session_replication_role = origin;
select is(pg_temp.val('a1', $$select public.get_daily_profit_setup() -> 'settings' ->> 'erpConnected'$$), 'true', 'REQ-44 a connected accounting system shows as connected');
select is((select string_agg(label, ', ' order by k) from who where pg_temp.call(k, 'select public.get_daily_profit_setup()') = 'ok'), 'Admin, Finance, Executive, PM, PCM, OM, Equipment Manager, Other Admin', 'who reads the set-up');
update profiles set built_in_role = 'project_manager' where id = pg_temp.id('0a4')::uuid;
delete from built_in_role_capabilities where role_key = 'project_manager' and capability = 'sees_prices';
select isnt(pg_temp.val('a4', $$select public.get_daily_profit_setup() ->> 'fuelPrices'$$), '[]', 'a Project Manager reads the fuel price while the organisation shows prices');
update organizations set hide_prices_from_requesters = true where id = pg_temp.id('00a')::uuid;
select is(pg_temp.val('a4', $$select public.get_daily_profit_setup() ->> 'fuelPrices'$$) || pg_temp.val('a4', $$select public.get_equipment_monthly_costs('32750000-0000-0000-0000-000000000e01')$$), '[][]', 'a reader whose prices are hidden gets no fuel price and no monthly cost');
update organizations set hide_prices_from_requesters = false where id = pg_temp.id('00a')::uuid;
select pg_temp.as_user('a1');
update profiles set built_in_role = null where id = pg_temp.id('0a4')::uuid;

create function pg_temp.grp(p jsonb) returns text language sql as $$ select pg_temp.call('a1', format('select public.save_daily_cost_group(%L)', p)) $$;
select is(pg_temp.grp('{"group_key":"fuel","name":" Diesel ","mark":"fixed"}'), 'ok', 'REQ-38 the Admin names and marks a cost group');
select is((select name || ' ' || mark from dp_cost_groups(pg_temp.id('00a')::uuid) where group_key = 'fuel') || ', ' || (select mark from dp_cost_groups(pg_temp.id('00b')::uuid) where group_key = 'fuel'), 'Diesel fixed, variable', 'REQ-38 the change holds for that organisation only');
select is(pg_temp.grp('{"group_key":"fuel","name":"","mark":"variable"}'), 'ok', 'REQ-38 the Admin empties the name');
select is((select coalesce(name, 'app name') || ' ' || mark from dp_cost_groups(pg_temp.id('00a')::uuid) where group_key = 'fuel'), 'app name variable', 'REQ-38 an empty name gives back the name of the app');
select is(pg_temp.grp('{"group_key":"lunch","name":null,"mark":"fixed"}') || ', ' || pg_temp.grp('{"group_key":"fuel","name":null,"mark":"red"}') || ', ' || pg_temp.grp(jsonb_build_object('group_key', 'fuel', 'name', repeat('x', 61), 'mark', 'fixed')),
  'P0002 DP_NOT_FOUND, 22023 a cost group is fixed or variable, 22023 the name of a cost group has at most 60 characters', 'REQ-38 another key, mark or a long name is refused');
select is((select string_agg(distinct action, ', ') from audit_events where org_id = pg_temp.id('00a')::uuid and action ~ '^(fuel_price|daily_)'), 'daily_cost_group.save, daily_profit_settings.save, fuel_price.archive, fuel_price.save', 'each setting is in the audit log');
select is(pg_temp.call('c1', $$select public.save_daily_cost_group('{"group_key":"fuel","name":"Other fuel","mark":"fixed"}')$$), 'ok', 'INV-2 the Admin of another organisation saves a cost group');
select is((select coalesce(name, 'app name') || ' ' || mark from dp_cost_groups(pg_temp.id('00a')::uuid) where group_key = 'fuel') || ', ' || (select name || ' ' || mark from dp_cost_groups(pg_temp.id('00b')::uuid) where group_key = 'fuel'), 'app name variable, Other fuel fixed', 'INV-2 that save changes the cost group of its own organisation only');

-- ── the days that a bill covers ─────────────────────────────────────────────────────────────────────
delete from dp_bill_covers;
create function pg_temp.cover(p_user text, p_bill text, p_group text, p_asset text, p_from text, p_to text) returns text language sql as $$
  select pg_temp.call(p_user, format('select public.save_dp_bill_cover(%L)', jsonb_build_object('invoice_id', pg_temp.id(p_bill), 'group_key', p_group, 'asset_id', pg_temp.id(p_asset), 'cover_from', p_from, 'cover_to', p_to))) $$;
select is(pg_temp.cover('a2', 'b01', 'fuel', null, '2026-10-01', '2026-10-31') || ' ' || pg_temp.cover('a2', 'b01', 'machines_monthly', 'e02', '2026-09-01', '2026-09-30') || ' ' || pg_temp.cover('a2', 'b01', 'fuel', null, '2026-10-01', '2026-10-15'), 'ok ok ok', 'REQ-26 Finance states the days of a bill');
select is(pg_temp.val('a2', $$select string_agg(concat_ws(' ', x ->> 'groupKey', right(x ->> 'assetId', 3), x ->> 'coverFrom', x ->> 'coverTo', x ? 'id'), ', ' order by n) from jsonb_array_elements(public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a01') -> 'covers') with ordinality j(x, n)$$),
  'machines_monthly e02 2026-09-01 2026-09-30 t, fuel 2026-10-01 2026-10-15 t', 'REQ-26 the same bill, group and machine replaces the days, and the earliest day comes first');
select is(pg_temp.cover('a2', 'b01', 'machines_monthly', null, '2026-10-01', '2026-10-31') || ', ' || pg_temp.cover('a2', 'b01', 'fuel', 'e02', '2026-10-01', '2026-10-31') || ', ' || pg_temp.cover('a2', 'b01', 'lunch', null, '2026-10-01', '2026-10-31'),
  'P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND, P0002 DP_NOT_FOUND', 'REQ-26 a rent bill names a machine, a fuel bill names none, and there is no other group');
select is(pg_temp.cover('a2', 'b01', 'fuel', null, '2026-10-31', '2026-10-01') || ', ' || pg_temp.cover('a2', 'b01', 'fuel', null, '2026-01-01', '2027-01-02') || ', ' || pg_temp.cover('a2', 'b01', 'fuel', null, '2026-01-01', '2027-01-01') || ', ' || pg_temp.cover('a2', 'b01', 'fuel', null, '2026-10-01', null),
  '22023 DP_PERIOD, 22023 DP_PERIOD, ok, 23514 DP_BAD_DATE', 'REQ-26 a cover has its start before its end and at most 366 days');
-- the right equals the right to record a bill (a purchase that waits for approval takes no bill from anyone, which is no matter of rights), on an approved purchase, one that waits and one of no project
create function pg_temp.bill(p_user text, p_purchase text) returns text language sql as $$
  select pg_temp.call(p_user, format($q$select public.create_procurement_invoice(p_procurement_id => %L, p_status => 'Received', p_invoice_date => '2026-10-31', p_amount => 10, p_tax_treatment => 'exclusive', p_tax_amount => 0)$q$, pg_temp.id(p_purchase)), false) $$;
create temp table bill_rights as select w.label, n, pg_temp.bill(w.k, 'a0' || n) not like '42501 %' as bill, pg_temp.call(w.k, pg_temp.sql_of((select call from writes where fn = 'save cover'), 'b0' || n), false) = 'ok' as cover from who w, unnest('{1,2,3,9}'::int[]) n;
select is((select string_agg(label || ' ' || n || ' bill ' || bill || ' cover ' || cover, ', ') from bill_rights where bill <> cover), null, 'REQ-26 the people who state the days of a bill are the people who may record it');
select is((select string_agg(distinct bill::text, ',') from bill_rights where n = 1) || ' ' || (select string_agg(distinct bill::text, ',') from bill_rights where n = 2), 'false,true false,true', 'REQ-26 the comparison saw both answers');
select is(pg_temp.call('a7', $$select public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a03')$$) || ', ' || pg_temp.call('a4', $$select public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a03')$$), '42501 DP_ROLE, ok', 'an Operational Manager reads no cover of a purchase without a project');
select is((select string_agg(label, ', ' order by label) from bill_rights where n = 3 and cover), 'Admin, Equipment Manager, Executive, Finance, PCM, PM', 'REQ-26 a purchase without a project takes no cover from a Project Administrator or an Operational Manager');
select is((select string_agg(pg_temp.call('a2', format('select public.remove_dp_bill_cover(%L)', id)), ' ') from dp_bill_covers), 'ok ok', 'REQ-26 Finance removes a cover');
select is((select count(*) from dp_bill_covers), 0::bigint, 'REQ-26 a removed cover is gone');
select is((select string_agg(distinct action, ', ') from audit_events where org_id = pg_temp.id('00a')::uuid and action like 'dp_bill_cover.%'), 'dp_bill_cover.remove, dp_bill_cover.save', 'each cover is in the audit log');

-- ── the home project in the two imports ─────────────────────────────────────────────────────────────
delete from people_home_projects; delete from equipment_home_projects;
insert into people_home_projects (org_id, worker_id, project_id, starts_on) values
  (pg_temp.id('00a')::uuid, pg_temp.id('f01')::uuid, pg_temp.id('c01')::uuid, '2026-10-01'), (pg_temp.id('00a')::uuid, pg_temp.id('f01')::uuid, pg_temp.id('c02')::uuid, '2026-11-01');
insert into equipment_home_projects (org_id, asset_id, project_id, starts_on) values
  (pg_temp.id('00a')::uuid, pg_temp.id('e01')::uuid, pg_temp.id('c01')::uuid, '2026-10-01'), (pg_temp.id('00a')::uuid, pg_temp.id('e01')::uuid, pg_temp.id('c02')::uuid, '2026-11-01');
-- rows: code, project, start, new person. Answer: "index case reason earlier ends_on first_allowed", a dash for null
create function pg_temp.import(p_user text, p_fn text, p_rows text[]) returns text language plpgsql as $$
declare v jsonb;
begin
  select jsonb_agg(jsonb_build_object('index', n + 9, 'code', r[1], 'project_code', nullif(r[2], '-'), 'starts_on', nullif(r[3], '-'), 'new_person', coalesce(r[4] = 'new', false)) order by n)
    into v from (select n, string_to_array(t, '|') r from unnest(p_rows) with ordinality u(t, n)) x;
  return pg_temp.val(p_user, format($q$select string_agg(concat_ws(' ', x ->> 'index', x ->> 'case', coalesce(x ->> 'reason', '-'), coalesce(x ->> 'earlier_project', '-'), coalesce(x ->> 'ends_on', '-'), coalesce(x ->> 'first_allowed', '-'),
    case when (select count(*) from jsonb_object_keys(x)) <> 6 then 'keys' end), E'\n' order by n) from jsonb_array_elements(public.%s(%L)) with ordinality j(x, n)$q$, p_fn, v));
end $$;
-- the same file for people and machines: only the codes differ
create temp table reasons (n int, code text, project text, start text, want text);
insert into reasons values
  (1, 'W2', 'DPS-1', '2026-10-01', 'new - - - -'), (2, ' w1 ', 'dps-1', '2027-01-15', 'changed - Harbour Road 2027-01-14 -'), (3, 'W1', 'DPS-1', '2026-10-01', 'unchanged - - - -'),
  (4, 'W1', '-', '-', 'unchanged - - - -'), (5, 'NONE', '-', '-', 'unchanged - - - -'), (6, 'NONE', 'DPS-1', '2026-10-01', 'refused unknown_person - - -'), (7, 'W9', 'DPS-1', '2026-10-01', 'refused unknown_person - - -'),
  (8, 'W1', '-', '2027-02-01', 'refused project_missing - - -'), (9, 'W1', 'DPS-1', '-', 'refused start_missing - - -'), (10, 'W1', 'NOPE', '2027-02-01', 'refused unknown_project - - -'),
  (11, 'W1', 'DPS-9', '2027-02-01', 'refused unknown_project - - -'), (12, 'W1', 'DPS-3', '2027-02-01', 'refused project_closed - - -'), (13, 'W1', 'DPS-4', '2027-02-01', 'refused project_closed - - -'),
  (14, 'W1', 'DPS-1', '2027-02-30', 'refused bad_start - - -'), (15, 'W1', 'DPS-1', '2101-01-01', 'refused bad_start - - -'), (16, 'W1', 'DPS-1', '2027-01-15', 'unchanged - - - -'),
  (17, 'W1', 'DPS-2', '2027-01-15', 'refused not_after_current - - 2027-01-16'), (18, 'W1', 'DPS-1', '2026-12-01', 'refused not_after_current - - 2027-01-16'), (19, 'W1', 'DPS-1', '2027-03-01', 'changed - Warehouse South 2027-02-28 -');
create function pg_temp.file(p_kind text) returns text[] language sql as $$
  select array_agg(case when trim(code) = 'NONE' then code else regexp_replace(case p_kind when 'people' then code else regexp_replace(code, '[wW]', case when code ~ 'w' then 'm' else 'M' end) end, '([a-zA-Z]\d)', 'DPS-\1') end || '|' || project || '|' || start order by n) from reasons $$;
insert into equipment_assets (id, org_id, code, name) values (pg_temp.id('e03')::uuid, pg_temp.id('00a')::uuid, 'DPS-M3', 'Spare');
create temp table before_check as select (select count(*) from people_home_projects) + (select count(*) from equipment_home_projects) as n, (select count(*) from audit_events) as a;
select is(pg_temp.import('a8', 'people_home_project_check', pg_temp.file('people')), (select string_agg((n + 9) || ' ' || want, E'\n' order by n) from reasons), 'REQ-09 each import reason, and two starts of one person in order');
select is(pg_temp.import('b1', 'equipment_home_project_check', pg_temp.file('equipment')), (select string_agg((n + 9) || ' ' || want, E'\n' order by n) from reasons), 'REQ-09 each import reason for a machine');
select is((select (select count(*) from people_home_projects) + (select count(*) from equipment_home_projects) || ' ' || (select count(*) from audit_events)), (select n || ' ' || a from before_check), 'REQ-09 a check writes nothing');
select is(pg_temp.import('a8', 'people_home_project_check', '{DPS-V1|DPS-1|2026-10-01,DPS-V1|-|-,DPS-NEW|DPS-1|2026-10-01|new,DPS-NEW|DPS-2|2026-11-01|new}'), E'10 refused vendor_worker - - -\n11 unchanged - - - -\n12 new - - - -\n13 changed - Warehouse South 2026-10-31 -',
  'REQ-09 a vendor worker is refused, and a person that the same file adds is new');
select is(pg_temp.import('a8', 'people_home_project_apply', '{DPS-NEW|DPS-1|2026-10-01|new}'), '10 refused unknown_person - - -', 'REQ-09 a save needs the person to exist');
-- save: the same answers, then the same file again changes nothing
select is(pg_temp.import('a8', 'people_home_project_apply', pg_temp.file('people')), (select string_agg((n + 9) || ' ' || want, E'\n' order by n) from reasons), 'REQ-09 a save answers as the check did');
select is(pg_temp.import('b1', 'equipment_home_project_apply', pg_temp.file('equipment')), (select string_agg((n + 9) || ' ' || want, E'\n' order by n) from reasons), 'REQ-09 a save of machines answers as the check did');
create function pg_temp.homes(p_kind text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select string_agg(s.code || '' '' || h.starts_on || '' '' || p.code, '', '' order by s.code, h.starts_on) from %I_home_projects h join %s s on s.id = h.%s join projects p on p.id = h.project_id', p_kind,
    case p_kind when 'people' then 'people' else 'equipment_assets' end, case p_kind when 'people' then 'worker_id' else 'asset_id' end) into v;
  return v;
end $$;
select is(pg_temp.homes('people'), 'DPS-W1 2026-10-01 DPS-1, DPS-W1 2026-11-01 DPS-2, DPS-W1 2027-01-15 DPS-1, DPS-W1 2027-03-01 DPS-1, DPS-W2 2026-10-01 DPS-1', 'REQ-09 only the new and changed rows are saved');
select is(pg_temp.homes('equipment'), replace(pg_temp.homes('people'), 'DPS-W', 'DPS-M'), 'REQ-09 the same file gives a machine the same rows');
create temp table after_save as select count(*) as a from audit_events;
select is((select string_agg(distinct split_part(l, ' ', 2), ', ') from unnest(string_to_array(pg_temp.import('a8', 'people_home_project_apply', '{DPS-W2|DPS-1|2026-10-01,DPS-W1|DPS-1|2027-01-15,DPS-W1|DPS-1|2027-03-01}'), E'\n')) l), 'unchanged', 'REQ-09 a repeated save answers unchanged');
select is((select count(*) from audit_events), (select a from after_save), 'REQ-09 a repeated save writes nothing');
-- rights
select is(pg_temp.import('a4', 'people_home_project_check', '{DPS-W2|DPS-2|2027-05-01,DPS-W2|-|-,DPS-W9|DPS-9|-}'), E'10 refused no_right - - -\n11 unchanged - - - -\n12 refused no_right - - -', 'INV-4 a Project Manager imports people and no home project, in the check');
select is(pg_temp.import('a4', 'people_home_project_apply', '{DPS-W2|DPS-2|2027-05-01,DPS-W2|-|-,DPS-W9|DPS-9|-}'), E'10 refused no_right - - -\n11 unchanged - - - -\n12 refused no_right - - -', 'INV-4 a Project Manager imports people and no home project');
create temp table import_rights as select w.k, w.label, f.fn, pg_temp.call(w.k, format('select public.%s(%L)', f.fn, '[{"index":0,"code":"DPS-W2","project_code":"DPS-2","starts_on":"2027-05-01"}]'), false) as got
  from who w, unnest(array['people_home_project_check', 'people_home_project_apply', 'equipment_home_project_check', 'equipment_home_project_apply']) f(fn);
select is((select string_agg(line, E'\n' order by line) from (select fn || ': ' || string_agg(label, ', ' order by k) as line from import_rights where got = 'ok' group by fn) x),
  E'equipment_home_project_apply: Admin, PM, Equipment Manager, Other Admin\nequipment_home_project_check: Admin, PM, Equipment Manager, Other Admin\npeople_home_project_apply: Admin, Finance, PM, PCM, OM, HR Officer, Equipment Manager, Other Admin\npeople_home_project_check: Admin, Finance, PM, PCM, OM, HR Officer, Equipment Manager, Other Admin',
  'REQ-09 who imports home projects');
select is((select string_agg(distinct got, ', ') from import_rights where got <> 'ok' and k not in ('b4', 'b5')), '42501 DP_ROLE', 'REQ-09 anyone else gets the coded refusal');
select is(pg_temp.import('c1', 'people_home_project_check', '{DPS-W2|DPS-9|2027-05-01,DPS-W9|DPS-1|2027-05-01}'), E'10 refused unknown_person - - -\n11 refused unknown_project - - -', 'INV-2 the import of another organisation finds neither the person nor the project');
select is((select string_agg(distinct pg_temp.call('a1', format('select public.%s(%L)', f, b)), ', ') from unnest(array['people_home_project_check', 'people_home_project_apply', 'equipment_home_project_check', 'equipment_home_project_apply']) f,
            unnest(array['{}', 'null', (select jsonb_agg('{}'::jsonb) from generate_series(1, 501))::text]) b), '22023 an import call holds an array of at most 500 rows', 'REQ-09 a call holds at most 500 rows');

-- ── two people save at the same time ─────────────────────────────────────────────────────────────────
-- id in a save names the row that the form was opened on, null for a new one. A save without the key replaces, as an import does.
delete from people_home_projects; delete from equipment_home_projects; delete from equipment_monthly_costs; delete from fuel_prices; delete from dp_bill_covers; delete from daily_profit_settings; delete from daily_cost_groups;
create temp table forms (fn text primary key, p jsonb, tbl text, shown text);
insert into forms values
  ('save_equipment_monthly_cost', jsonb_build_object('asset_id', pg_temp.id('e01'), 'starts_on', '2027-04-01', 'amount', 5, 'currency', 'IDR'), 'equipment_monthly_costs', 'amount'),
  ('save_dp_bill_cover', jsonb_build_object('invoice_id', pg_temp.id('b01'), 'group_key', 'machines_monthly', 'asset_id', pg_temp.id('e02'), 'cover_from', '2026-09-01', 'cover_to', '2026-09-30'), 'dp_bill_covers', 'cover_to');
create function pg_temp.form(p_fn text, p_more jsonb) returns text language sql as $$ select pg_temp.call('a1', format('select public.%I(%L)', p_fn, (select p from forms where fn = p_fn) || p_more)) $$;
create function pg_temp.saved(p_fn text, p_column text) returns text language plpgsql as $$
declare v text;
begin execute format('select string_agg(%I::text, %L) from %I', p_column, ',', (select tbl from forms where fn = p_fn)) into v; return v; end $$;
-- what the second person sends for the same start, machine or bill
create function pg_temp.second(p_fn text) returns jsonb language sql as $$
  select case when p_fn like '%home%' then jsonb_build_object('project_id', pg_temp.id('c02')) when p_fn like '%cost' then '{"amount":9}' when p_fn like '%price' then '{"price_per_litre":9}' else '{"cover_to":"2026-09-20"}' end $$;
select is((select string_agg(distinct pg_temp.form(fn, '{"id":null}'), ', ') from forms), 'ok', 'a form opened without a row saves a new one');
create temp table first_saved as select fn, pg_temp.saved(fn, shown) as v, pg_temp.saved(fn, 'id') as id from forms;
select is((select string_agg(fn || ' ' || got, ', ') from (select fn, pg_temp.form(fn, '{"id":null}' || pg_temp.second(fn)) as got from forms) x where got <> '40001 DP_STALE'), null, 'a save that would replace a row which the form did not show is refused as changed');
select is((select string_agg(f.fn || ' ' || pg_temp.saved(f.fn, f.shown), ', ') from forms f join first_saved s using (fn) where pg_temp.saved(f.fn, f.shown) <> s.v), null, 'the row of the first person stays as it is');
select is((select string_agg(distinct pg_temp.form(fn, jsonb_build_object('id', pg_temp.id('fff')) || pg_temp.second(fn)), ', ') from forms), '40001 DP_STALE', 'a save on another row than the one shown is refused as changed');
select is((select string_agg(distinct pg_temp.form(f.fn, jsonb_build_object('id', s.id) || pg_temp.second(f.fn)), ', ') from forms f join first_saved s using (fn)), 'ok', 'a save on the row that the form shows is taken');
select is((select string_agg(f.fn, ', ') from forms f join first_saved s using (fn) where pg_temp.saved(f.fn, f.shown) = s.v or pg_temp.saved(f.fn, 'id') <> s.id), null, 'it changes that row and adds none');
-- home projects never replace a saved row: a second save on the same start with another project gets DP_HOME_NOT_AFTER
create temp table home_twice as select pg_temp.home('a1', 'people', 'f01', 'c01', '2027-04-01') || ' ' || pg_temp.home('a1', 'equipment', 'e01', 'c01', '2027-04-01') || ', ' ||
  pg_temp.home_detail('a1', 'people', 'f01', 'c02', '2027-04-01') || ', ' || pg_temp.home_detail('a1', 'equipment', 'e01', 'c02', '2027-04-01') as saved;
select is(
  (select saved from home_twice) || ', ' ||
  (select count(*) from people_home_projects where project_id = pg_temp.id('c01')::uuid) || ' ' || (select count(*) from equipment_home_projects where project_id = pg_temp.id('c01')::uuid),
  'ok ok, 23514 DP_HOME_NOT_AFTER 2027-04-02, 23514 DP_HOME_NOT_AFTER 2027-04-02, 1 1',
  'a second home project save on the same start with another project is refused and leaves the first row intact');
-- a fuel price never overwrites an active row on the same start: a second save with another price gets DP_FUEL_PRICE_EXISTS
create temp table fuel_twice as select pg_temp.fuel('2027-04-01', '5', 'a1') || ', ' || pg_temp.fuel_detail('2027-04-01', '9', 'a1') as saved;
select is(
  (select saved from fuel_twice) || ', ' ||
  (select string_agg(price_per_litre::text, ',') from fuel_prices where org_id = pg_temp.id('00a')::uuid and archived_at is null),
  'ok, 23505 DP_FUEL_PRICE_EXISTS 2027-04-01, 5.0000',
  'a second fuel price on the same start with another amount is refused and leaves the first price intact');
-- a list: each person sends the list that the card showed, so both changes stay
set local session_replication_role = replica;
insert into stock_items (id, org_id, code, name, unit_id) select pg_temp.id('61' || n)::uuid, pg_temp.id('00a')::uuid, 'DPS-G' || n, 'Fuel ' || n, gen_random_uuid() from generate_series(1, 3) n;
insert into erp_account_mirror (org_id, erp_name, company, account_name, root_type, report_type, is_group, account_currency, lft, rgt, refresh_id)
  select pg_temp.id('00a')::uuid, 'L' || n, 'DPS', 'L' || n, 'Expense', 'Profit and Loss', false, 'IDR', 1, 2, gen_random_uuid() from generate_series(1, 3) n;
set local session_replication_role = origin;
create function pg_temp.items(variadic p text[]) returns jsonb language sql as $$ select coalesce(jsonb_agg(pg_temp.id(x)), '[]'::jsonb) from unnest(p) x where x <> '' $$;
select is(pg_temp.settings('a2', jsonb_build_object('fuel_item_ids', pg_temp.items('611', '612'), 'fuel_item_ids_before', pg_temp.items(''))) || ' '
  || pg_temp.settings('a1', jsonb_build_object('fuel_item_ids', pg_temp.items('613'), 'fuel_item_ids_before', pg_temp.items(''))) || ' '
  || pg_temp.settings('a2', jsonb_build_object('fuel_item_ids', pg_temp.items('612'), 'fuel_item_ids_before', pg_temp.items('611', '612'))) || ' '
  || pg_temp.settings('a1', '{"erp_only_accounts":["L1","L2"],"erp_only_accounts_before":[]}') || ' ' || pg_temp.settings('a1', '{"erp_only_accounts":["L1","L2","L3"],"erp_only_accounts_before":["L1","L2"]}') || ' ' || pg_temp.settings('a1', '{"erp_only_accounts":["L2"],"erp_only_accounts_before":["L1","L2"]}'), 'ok ok ok ok ok ok', 'a list is saved with the list that the card showed');
select is((select (select string_agg(right(x::text, 3), ',' order by x) from unnest(s.fuel_item_ids) x) || ' ' || (select string_agg(x, ',' order by x) from unnest(s.erp_only_accounts) x) from daily_profit_settings s where s.org_id = pg_temp.id('00a')::uuid), '612,613 L2,L3', 'two people who change one list both keep their change');
select is(pg_temp.settings('a1', '{"fuel_item_ids":[],"fuel_item_ids_before":"x"}') || ', ' || pg_temp.settings('a2', '{"fuel_method":"price","erp_only_accounts_before":[]}'), '22023 the daily profit settings are malformed, ok', 'the list before is a list, and alone it changes nothing');
select is(pg_temp.grp('{"group_key":"fuel","name":"Diesel"}') || ' ' || pg_temp.grp('{"group_key":"fuel","mark":"fixed"}') || ' ' || pg_temp.grp('{"group_key":"materials","name":"Goods"}'), 'ok ok ok', 'REQ-38 a name or a mark is saved alone');
select is((select string_agg(name || ' ' || mark, ', ' order by sort) from dp_cost_groups(pg_temp.id('00a')::uuid) where name is not null), 'Diesel fixed, Goods variable', 'REQ-38 a name and a mark that two people save both stay, and what is not sent keeps its value');
-- the days that a saved hourly rental check covers count as the days of the bill, so the bill shows them
set local session_replication_role = replica;
delete from dp_bill_covers; delete from hourly_rental_checks;
insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (pg_temp.id('00a')::uuid, pg_temp.id('b01')::uuid, 'fuel', null, '2026-10-01', '2026-10-15');
insert into hourly_rental_checks (id, org_id, asset_id, period_from, period_to, result, created_by, invoice_id, created_at) values
  (pg_temp.id('8c1')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, '2026-09-01', '2026-09-30', '{"state":"disputed"}', pg_temp.id('0a1')::uuid, pg_temp.id('b01')::uuid, now() - interval '1 day'),
  (pg_temp.id('8c2')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, '2026-09-01', '2026-09-30', '{"state":"checked"}', pg_temp.id('0a1')::uuid, pg_temp.id('b01')::uuid, now()),
  (pg_temp.id('8c3')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, '2026-08-01', '2026-08-31', '{"state":"checked"}', pg_temp.id('0a1')::uuid, pg_temp.id('b09')::uuid, now());
set local session_replication_role = origin;
select is(pg_temp.val('b3', $$select string_agg(concat_ws(' ', right(x ->> 'id', 3), x ->> 'groupKey', right(x ->> 'assetId', 3), x ->> 'coverFrom', x ->> 'coverTo', x ->> 'check'), ', ' order by n) from jsonb_array_elements(public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a01') -> 'covers') with ordinality j(x, n)$$),
  '8c2 machines_day_hour e02 2026-09-01 2026-09-30 true, ' || (select right(id::text, 3) from dp_bill_covers) || ' fuel 2026-10-01 2026-10-15 false', 'REQ-26 a bill shows the days of its hourly rental check with the machine, once for one period, checked or disputed');

-- One purchase read returns each live bill, with its machine identity, but no voided bill.
set local session_replication_role = replica;
insert into procurement_invoices (id, org_id, procurement_id, status, invoice_date, vi_number, amount, currency, tax_treatment, tax_amount, voided_at, erp_cancelled_at, void_reason) values
  (pg_temp.id('b04')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('a01')::uuid, 'Received', '2026-10-31', 'DPS-VI-4', 10, 'IDR', 'exclusive', 0, null, null, null),
  (pg_temp.id('b05')::uuid, pg_temp.id('00a')::uuid, pg_temp.id('a01')::uuid, 'Received', '2026-10-31', 'DPS-VI-5', 10, 'IDR', 'exclusive', 0, now(), now(), 'Entered twice');
insert into dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values
  (pg_temp.id('00a')::uuid, pg_temp.id('b04')::uuid, 'machines_monthly', pg_temp.id('e02')::uuid, '2026-11-01', '2026-11-30'),
  (pg_temp.id('00a')::uuid, pg_temp.id('b05')::uuid, 'fuel', null, '2026-12-01', '2026-12-31');
set local session_replication_role = origin;
select is(pg_temp.val('a2', $$select string_agg(right(x ->> 'invoiceId', 3) || ':' || coalesce(x ->> 'assetCode', '-') || ':' || coalesce(x ->> 'assetName', '-'), ', ' order by n) from jsonb_array_elements(public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a01') -> 'covers') with ordinality j(x,n)$$),
  'b01:DPS-M2:Rented roller, b01:-:-, b04:DPS-M2:Rented roller', 'one purchase read includes each live bill and machine identity in day order');
select is(pg_temp.call('a2', $$select public.get_dp_bill_covers('32750000-0000-0000-0000-000000000a09')$$), 'P0002 DP_NOT_FOUND', 'another organisation purchase is not found');

-- a bill has one row for one machine, and the rental terms on the billed days say how the machine is rented
delete from dp_bill_covers;
set local session_replication_role = replica;
insert into equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, rented_to) values
  (pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, pg_temp.id('701')::uuid, 5, 'day', 'IDR', '2026-09-01', '2026-09-30'), (pg_temp.id('00a')::uuid, pg_temp.id('e02')::uuid, pg_temp.id('701')::uuid, 5, 'month', 'IDR', '2026-10-01', null);
set local session_replication_role = origin;
create function pg_temp.days_of(p_user text, p_asset text, p_from text, p_to text) returns text language plpgsql as $$
declare v text := pg_temp.call(p_user, format('select public.save_dp_bill_cover(%L)', jsonb_build_object('invoice_id', pg_temp.id('b01'), 'asset_id', pg_temp.id(p_asset), 'cover_from', p_from, 'cover_to', p_to)));
begin return v || ' ' || (select string_agg(group_key || ' ' || cover_from, ', ' order by group_key) from dp_bill_covers); end $$;
select is(pg_temp.days_of('b3', 'e02', '2026-09-01', '2026-09-30'), 'ok machines_day_hour 2026-09-01', 'REQ-26 a Project Administrator, who reads no rental terms, states the days of a machine rented by the day');
select is(pg_temp.days_of('a2', 'e02', '2026-10-01', '2026-10-31'), 'ok machines_monthly 2026-10-01', 'REQ-26 a machine has one row for one bill, also when it is rented in another way on the new days');
select is(pg_temp.cover('a2', 'b01', 'machines_day_hour', 'e02', '2026-09-01', '2026-09-30'), 'ok', 'REQ-26 a save with another group');
select is((select count(*) from dp_bill_covers), 1::bigint, 'REQ-26 another group does not add a second row of the machine');
select is(pg_temp.days_of('a2', 'e02', '2026-08-01', '2026-08-31'), '23514 DP_NO_TERMS machines_day_hour 2026-09-01', 'REQ-26 without rental terms on the days the group is not known, and no guess is saved');
select is(pg_temp.days_of('a2', null, '2026-10-01', '2026-10-31'), 'P0002 DP_NOT_FOUND machines_day_hour 2026-09-01', 'REQ-26 days without a machine and without a group are refused');

-- ── INV-4: no answer of the set-up holds an amount for the HR Officer ───────────────────────────────
select is(pg_temp.val('a8', $$select public.get_equipment_monthly_costs('32750000-0000-0000-0000-000000000e01')$$) || ' ' || pg_temp.call('a8', 'select public.get_daily_profit_setup()')
  || ' ' || (pg_temp.val('a8', $$select public.get_people_home_projects('32750000-0000-0000-0000-000000000f02')$$) ~* 'amount|rate|price')::text, '[] 42501 DP_ROLE false', 'INV-4 the HR Officer reads no cost');

select * from finish();
rollback;
