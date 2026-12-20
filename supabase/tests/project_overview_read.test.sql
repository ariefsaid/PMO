-- project_overview_read.test.sql — AC-PERF-005/006: get_project_overview_read returns exactly what the individual
-- reads return, for every role, refuses the way they refuse, and shows another org nothing.
begin;
select plan(59);

insert into organizations (id, name, default_currency, default_timezone) values
  ('06520000-0000-0000-0000-0000000000a0','POR A','IDR','Asia/Jakarta'), ('06520000-0000-0000-0000-0000000000b0','POR B','USD','UTC');
insert into auth.users (id, email) values
  ('06520000-0000-0000-0000-0000000000a1','por-admin@example.test'), ('06520000-0000-0000-0000-0000000000a2','por-exec@example.test'),
  ('06520000-0000-0000-0000-0000000000a3','por-fin@example.test'),   ('06520000-0000-0000-0000-0000000000a4','por-pm@example.test'),
  ('06520000-0000-0000-0000-0000000000a5','por-eng@example.test'),   ('06520000-0000-0000-0000-0000000000b1','por-b@example.test'),
  ('06520000-0000-0000-0000-0000000000a6','por-disabled@example.test'), ('06520000-0000-0000-0000-0000000000b2','por-b-fin@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('06520000-0000-0000-0000-0000000000a1','06520000-0000-0000-0000-0000000000a0','Admin','por-admin@example.test','Admin','active'),
  ('06520000-0000-0000-0000-0000000000a2','06520000-0000-0000-0000-0000000000a0','Exec','por-exec@example.test','Executive','active'),
  ('06520000-0000-0000-0000-0000000000a3','06520000-0000-0000-0000-0000000000a0','Fin','por-fin@example.test','Finance','active'),
  ('06520000-0000-0000-0000-0000000000a4','06520000-0000-0000-0000-0000000000a0','PM','por-pm@example.test','Project Manager','active'),
  ('06520000-0000-0000-0000-0000000000a5','06520000-0000-0000-0000-0000000000a0','Eng','por-eng@example.test','Engineer','active'),
  ('06520000-0000-0000-0000-0000000000b1','06520000-0000-0000-0000-0000000000b0','Other','por-b@example.test','Admin','active'),
  ('06520000-0000-0000-0000-0000000000a6','06520000-0000-0000-0000-0000000000a0','Disabled finance','por-disabled@example.test','Finance','disabled'),
  ('06520000-0000-0000-0000-0000000000b2','06520000-0000-0000-0000-0000000000b0','Other finance','por-b-fin@example.test','Finance','active');
update organizations set hide_prices_from_requesters = true where id = '06520000-0000-0000-0000-0000000000a0';
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('06520000-0000-0000-0000-0000000000d1','06520000-0000-0000-0000-0000000000a0','POR project','Ongoing Project','IDR',5000000,'exclusive',0);
update projects set project_manager_id = '06520000-0000-0000-0000-0000000000a4' where id = '06520000-0000-0000-0000-0000000000d1';
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, line_no) values
  ('06520000-0000-0000-0000-0000000000c1','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','B1','Line one','m',10,1000,2),
  ('06520000-0000-0000-0000-0000000000c2','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','B2','Line two','m',5,2000,null);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('06520000-0000-0000-0000-000000000201','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','Survey order','Issued',1000,'exclusive',0,'IDR');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-000000000201','06520000-0000-0000-0000-0000000000c1',8);
insert into survey_records (org_id, project_id, work_order_id, boq_item_id, survey_date, surveyed_quantity, quality_ready_quantity, status, recorded_by, confirmed_by, confirmed_at, confirm_basis) values
  ('06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','06520000-0000-0000-0000-000000000201','06520000-0000-0000-0000-0000000000c1','2026-12-01',4,3,'confirmed','06520000-0000-0000-0000-0000000000a4','06520000-0000-0000-0000-0000000000a1',now(),'standard');
insert into project_milestones (id, org_id, project_id, name, weight, sort_order) values
  ('06520000-0000-0000-0000-0000000000e1','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','Phase 1',1,1),
  ('06520000-0000-0000-0000-0000000000e2','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1','Phase 2',2,2);
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('06520000-0000-0000-0000-0000000000f1','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d1',1,'v1','Draft');
insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount, actual_amount) values
  ('06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000f1','Materials','steel',1000000,0);
update budget_versions set status = 'Active' where id = '06520000-0000-0000-0000-0000000000f1';
insert into procurements (id, org_id, title, requested_by_id, project_id, currency, total_value, status) values
  ('06520000-0000-0000-0000-000000000101','06520000-0000-0000-0000-0000000000a0','ordered','06520000-0000-0000-0000-0000000000a3','06520000-0000-0000-0000-0000000000d1','IDR',1000,'Ordered'),
  ('06520000-0000-0000-0000-000000000102','06520000-0000-0000-0000-0000000000a0','usd','06520000-0000-0000-0000-0000000000a3','06520000-0000-0000-0000-0000000000d1','USD',50,'Ordered');
insert into comments (org_id, entity_type, entity_id, author_id, body, archived_at) values
  ('06520000-0000-0000-0000-0000000000a0','project','06520000-0000-0000-0000-0000000000d1','06520000-0000-0000-0000-0000000000a4','one',null),
  ('06520000-0000-0000-0000-0000000000a0','project','06520000-0000-0000-0000-0000000000d1','06520000-0000-0000-0000-0000000000a4','two',null),
  ('06520000-0000-0000-0000-0000000000a0','project','06520000-0000-0000-0000-0000000000d1','06520000-0000-0000-0000-0000000000a4','gone',now());
-- A project whose budget is too big to aggregate: budget_version_read returns its overflow marker.
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('06520000-0000-0000-0000-0000000000d2','06520000-0000-0000-0000-0000000000a0','POR big budget','Ongoing Project','IDR',1,'exclusive',0);
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('06520000-0000-0000-0000-0000000000f2','06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000d2',1,'big','Draft');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
  select '06520000-0000-0000-0000-0000000000a0','06520000-0000-0000-0000-0000000000f2','Labor',1 from generate_series(1,4001);
-- The other organisation has its own distinguishable, populated header facts.
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount) values
  ('06520000-0000-0000-0000-0000000000d3','06520000-0000-0000-0000-0000000000b0','POR other project','Ongoing Project','USD',20000,'exclusive',0);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate, line_no) values
  ('06520000-0000-0000-0000-0000000000c3','06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-0000000000d3','B3','Other line','m',20,50,1);
insert into work_orders (id, org_id, project_id, title, status, order_value, tax_treatment, tax_amount, currency) values
  ('06520000-0000-0000-0000-000000000202','06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-0000000000d3','Other survey order','Issued',1000,'exclusive',0,'USD');
insert into work_order_lines (org_id, work_order_id, boq_item_id, quantity) values
  ('06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-000000000202','06520000-0000-0000-0000-0000000000c3',12);
insert into survey_records (org_id, project_id, work_order_id, boq_item_id, survey_date, surveyed_quantity, quality_ready_quantity, status, recorded_by, confirmed_by, confirmed_at, confirm_basis) values
  ('06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-0000000000d3','06520000-0000-0000-0000-000000000202','06520000-0000-0000-0000-0000000000c3','2026-12-01',7,6,'confirmed','06520000-0000-0000-0000-0000000000b2','06520000-0000-0000-0000-0000000000b1',now(),'standard');
insert into budget_versions (id, org_id, project_id, version, name, status) values
  ('06520000-0000-0000-0000-0000000000f3','06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-0000000000d3',1,'other','Draft');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount, actual_amount) values
  ('06520000-0000-0000-0000-0000000000b0','06520000-0000-0000-0000-0000000000f3','Materials',2500,0);
update budget_versions set status = 'Active' where id = '06520000-0000-0000-0000-0000000000f3';

insert into external_domain_ownership (org_id, external_tier, domain) values
  ('06520000-0000-0000-0000-0000000000a0','clickup','tasks'), ('06520000-0000-0000-0000-0000000000a0','erpnext','procurement');

-- Every individual call, in the function's order, compared with the one overview call. '' = identical.
create function pg_temp.parity(p uuid, m boolean, c boolean, b boolean) returns text
language plpgsql security invoker as $$
declare r record; es text; gs text; mism text := '';
begin
  begin
    if m then perform public.get_project_finances(p); perform public.get_project_billing(p); perform * from public.project_budget_positions(array[p]); end if;
    if b then perform public.budget_version_read(p, 0, 1000); end if;
    if c then perform * from public.project_committed_spend(p); perform public.org_reads_erp_ledger(); end if;
    perform * from public.get_project_milestones(p);
  exception when others then es := sqlstate; end;
  begin select * into strict r from public.get_project_overview_read(p, m, c, b);
  exception when others then gs := sqlstate; end;
  if es is distinct from gs then return 'state expected=' || coalesce(es, 'ok') || ' got=' || coalesce(gs, 'ok'); end if;
  if es is not null then return ''; end if;
  if r.finances is distinct from (case when m then public.get_project_finances(p) end) then mism := mism || ' finances'; end if;
  if r.billing is distinct from (case when m then public.get_project_billing(p) end) then mism := mism || ' billing'; end if;
  if r.budget_positions is distinct from (case when m then (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.project_budget_positions(array[p]) x) end) then mism := mism || ' budget positions'; end if;
  if r.survey_figures is distinct from (case when m then (
    select coalesce(jsonb_agg(jsonb_build_object('work_order_id', x.work_order_id, 'boq_item_id', x.boq_item_id,
      'certified_quantity', x.certified_quantity, 'quality_ready_quantity', x.quality_ready_quantity)
      order by x.work_order_id, x.boq_item_id, x.org_id), '[]'::jsonb)
    from public.survey_certified_lines x
    where x.work_order_id in (select (a->>'work_order_id')::uuid
      from jsonb_array_elements(coalesce(r.billing->'boq', '[]'::jsonb)) line
      cross join lateral jsonb_array_elements(coalesce(line->'allocations', '[]'::jsonb)) a)
  ) end) then mism := mism || ' survey'; end if;
  if r.boq_items is distinct from (case when m then (select coalesce(jsonb_agg(to_jsonb(x) order by x.line_no nulls last, x.created_at, x.id), '[]') from public.boq_items x where x.project_id = p) end) then mism := mism || ' boq'; end if;
  if r.budget_versions is distinct from (case when b then (select coalesce(jsonb_agg(to_jsonb(v) order by v.version_no), '[]') from public.budget_version_read(p, 0, 1000) v) end) then mism := mism || ' budget'; end if;
  if r.committed_spend is distinct from (case when c then (select coalesce(jsonb_agg(to_jsonb(x) order by x.is_project_currency desc, x.currency), '[]') from public.project_committed_spend(p) x) end) then mism := mism || ' committed'; end if;
  if r.external_domain_ownership is distinct from (case when c then (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'org_id', e.org_id, 'external_tier', e.external_tier, 'domain', e.domain) order by e.external_tier, e.id), '[]') from public.external_domain_ownership e) end) then mism := mism || ' ownership'; end if;
  if r.reads_erp_ledger is distinct from (case when c then public.org_reads_erp_ledger() end) then mism := mism || ' ledger'; end if;
  if r.comment_count is distinct from (select count(*)::int from public.comments x where x.entity_type = 'project' and x.entity_id = p and x.archived_at is null) then mism := mism || ' comments'; end if;
  if r.milestones is distinct from (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort_order, x.id), '[]') from public.get_project_milestones(p) x) then mism := mism || ' milestones'; end if;
  return mism;
end $$;
grant execute on function pg_temp.parity(uuid, boolean, boolean, boolean) to authenticated;

select is((select security_type from information_schema.routines where routine_schema='public' and routine_name='get_project_overview_read'),
          'INVOKER', 'AC-PERF-005 the overview read is SECURITY INVOKER');
select is((select count(*)::int from information_schema.role_routine_grants where routine_schema='public'
            and routine_name='get_project_overview_read' and grantee in ('PUBLIC','anon')), 0,
          'AC-PERF-005 anon and public cannot execute the overview read');
select is((select count(*)::int from information_schema.role_routine_grants where routine_schema='public'
            and routine_name='get_project_overview_read' and grantee = 'authenticated'), 1,
          'AC-PERF-005 authenticated can execute the overview read');

set local role authenticated;

set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-005 Admin: every section equals its individual read');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', false, false, false), '', 'AC-PERF-005 Admin: flags off still equal');
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-005 Executive: every section equals its individual read');
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-005 Finance: every section equals its individual read');
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-005 Project Manager: every section equals its individual read');
select is((select (budget_positions->0->>'active_budget_amount')::numeric from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, false, false)), 1000000::numeric, 'The assigned manager receives the canonical budget position');
select is((select (survey_figures->0->>'quality_ready_quantity')::numeric from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, false, false)), 3::numeric, 'The assigned manager receives the caller-visible survey quantity');
select throws_ok($q$select * from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d2', true, false, false)$q$, 'P0002', 'project not found', 'A manager outside the project scope receives no money');
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-005 Engineer: refused exactly as the individual reads refuse (or equal)');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', false, false, false), '', 'AC-PERF-005 Engineer, delivery lens flags off: equal');

-- A price-hidden delivery caller can still open its project but cannot request the money read.
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.is_active_member(), true, 'The price-hidden delivery caller is an active member');
select is(public.actor_shown_prices(), false, 'The organisation hides prices from the delivery caller');
select is((select count(*)::int from public.projects where id = '06520000-0000-0000-0000-0000000000d1'), 1, 'The delivery caller can read its own populated project');
select ok((select survey_figures is null and budget_positions is null and finances is null and billing is null and boq_items is null and budget_versions is null and committed_spend is null
  from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, false)), 'The delivery overview returns no header money or budget position');
select throws_ok($q$select * from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, false, false)$q$, '42501', 'not authorized', 'The price-hidden caller cannot force the money projection');

-- The same organisation and role as active Finance, with membership disabled.
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select is(public.is_active_member(), false, 'The disabled Finance caller is not an active member');
select is(public.actor_shown_prices(), false, 'The disabled caller is not shown prices');
select is((select count(*)::int from public.survey_certified_lines where work_order_id = '06520000-0000-0000-0000-000000000201'), 0, 'The disabled caller cannot see the populated survey');
select is((select count(*)::int from public.project_budget_positions(array['06520000-0000-0000-0000-0000000000d1'::uuid])), 0, 'The disabled caller receives no position');
select ok((select survey_figures is null and budget_positions is null and finances is null and billing is null and boq_items is null and budget_versions = '[]'::jsonb and milestones = '[]'::jsonb and comment_count = 0
  from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, true)), 'The disabled caller receives no project facts when budget is requested');
select throws_ok($q$select * from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, false, false)$q$, '42501', 'your account is not an active member of this organisation', 'The disabled caller cannot force the money projection');

-- Concrete pins so an all-null parity cannot pass: Finance sees real figures in the right shape.
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is((select jsonb_array_length(boq_items) from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 2,
          'AC-PERF-005 BoQ lines arrive');
select is((select boq_items->0->>'item_code' from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 'B1',
          'AC-PERF-005 BoQ ordered by line number, unnumbered last');
select is((select jsonb_array_length(milestones) from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 2,
          'AC-PERF-005 milestones arrive');
select is((select (committed_spend->0->>'amount')::numeric from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 1000::numeric,
          'AC-PERF-005 committed spend in the project currency arrives');
select is((select jsonb_array_length(budget_versions) from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 1,
          'AC-PERF-005 budget versions arrive via budget_version_read');
select is((select org_default_currency || ':' || org_default_timezone from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 'IDR:Asia/Jakarta',
          'AC-PERF-005 org fx context arrives');
select is((select jsonb_array_length(external_domain_ownership) from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 2,
          'AC-PERF-005 domain ownership rows arrive');

select is((select comment_count from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, false)), 2,
          'AC-PERF-005 comment count excludes archived comments');
select ok((select budget_versions is null from get_project_overview_read('06520000-0000-0000-0000-0000000000d2', false, false, true)),
          'AC-PERF-005 an overflowing budget returns null so the client reads it itself');

select is(public.is_active_member(), true, 'The Finance caller is an active member');
select is(public.actor_shown_prices(), true, 'Active Finance retains price visibility');
select is((select (budget_positions->0->>'active_budget_amount')::numeric from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 1000000::numeric, 'Finance receives the canonical active budget position');
select is((select (survey_figures->0->>'certified_quantity')::numeric from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)), 4::numeric, 'Confirmed survey quantity arrives for the allocated line');
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select ok((select finances is null and billing is null and boq_items is null and survey_figures is null and budget_positions is null from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, false)), 'A delivery role receives no money or budget position');
select is((select count(*)::int from public.project_budget_positions(array['06520000-0000-0000-0000-0000000000d1'::uuid])), 0, 'A role without the budget right has no position even when requested directly');

select throws_ok($q$select * from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, false, false)$q$, '42501', 'not authorized', 'A delivery role cannot force money into the overview');

-- Flags off: the gated sections are null and unread.
select is((select (finances is null and billing is null and boq_items is null and budget_versions is null and committed_spend is null
                   and external_domain_ownership is null and reads_erp_ledger is null)
             from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, false)), true,
          'AC-PERF-005 flags off: gated sections are null');

-- Active Finance cannot read the other organisation, despite its populated facts.
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is((select count(*)::int from public.survey_certified_lines where work_order_id = '06520000-0000-0000-0000-000000000202'), 0, 'Finance cannot see the populated foreign survey');
select is((select count(*)::int from public.project_budget_positions(array['06520000-0000-0000-0000-0000000000d3'::uuid])), 0, 'Finance cannot see the populated foreign budget position');
select throws_ok($q$select * from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d3', true, false, false)$q$, 'P0002', 'project not found', 'Finance cannot force the foreign money projection');
select ok((select survey_figures is null and budget_positions is null and finances is null and billing is null and boq_items is null and budget_versions = '[]'::jsonb and milestones = '[]'::jsonb
  from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d3', false, false, true)), 'Finance sees no foreign header facts with the money flag off');

-- AC-PERF-006: another org's caller gets nothing of this project.
set local request.jwt.claims = '{"sub":"06520000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(public.is_active_member(), true, 'The other organisation caller is active');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d3', true, true, true), '', 'The other organisation own header matches every standalone reader');
select is((select (budget_positions->0->>'active_budget_amount')::numeric from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d3', true, false, false)), 2500::numeric, 'The other organisation sees its own populated budget');
select is((select (survey_figures->0->>'certified_quantity')::numeric from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d3', true, false, false)), 7::numeric, 'The other organisation sees its own populated survey');
select is((select (survey_figures->0->>'quality_ready_quantity')::numeric from public.get_project_overview_read('06520000-0000-0000-0000-0000000000d3', true, false, false)), 6::numeric, 'The other organisation sees its own quality-ready quantity');
select is((select count(*)::int from public.survey_certified_lines where work_order_id = '06520000-0000-0000-0000-000000000201'), 0, 'The other organisation cannot see the first populated survey');
select is((select count(*)::int from public.project_budget_positions(array['06520000-0000-0000-0000-0000000000d1'::uuid])), 0, 'The other organisation cannot see the first populated position');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', true, true, true), '', 'AC-PERF-006 another org: parity (same refusal or same empty answer)');
select ok((select r.milestones = '[]'::jsonb and r.comment_count = 0 and r.finances is null and r.billing is null and r.boq_items is null
                  and r.budget_versions is null and r.committed_spend is null and r.reads_erp_ledger is null
             from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, false, false) r),
          'AC-PERF-006 another org, flags off: no milestones or comments of the project');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', false, false, false), '', 'AC-PERF-006 another org, flags off: parity incl. comment count');
select is(pg_temp.parity('06520000-0000-0000-0000-0000000000d1', false, true, true), '', 'AC-PERF-006 another org, commitments and budget: parity');
select ok((select r.budget_versions = '[]'::jsonb and r.committed_spend = '[]'::jsonb and r.milestones = '[]'::jsonb and r.comment_count = 0
             from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', false, true, true) r),
          'AC-PERF-006 another org, commitments and budget: every section empty');
select throws_ok($q$select * from get_project_overview_read('06520000-0000-0000-0000-0000000000d1', true, true, true)$q$,
                 'P0002', 'project not found', 'AC-PERF-006 another org asking for the money sections is refused like get_project_finances');

reset role;
select is(has_function_privilege('anon', 'public.get_project_overview_read(uuid,boolean,boolean,boolean)', 'execute'), false,
          'AC-PERF-005 anon has no execute privilege');

select * from finish();
rollback;
