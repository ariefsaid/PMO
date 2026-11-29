begin;
select plan(27);

insert into organizations (id, name, default_currency) values ('28370000-0000-0000-0000-000000000001', 'Other org', 'USD');
insert into auth.users (id, email) values ('28370000-0000-0000-0000-000000000002', 'health-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28370000-0000-0000-0000-000000000002', '28370000-0000-0000-0000-000000000001', 'Other admin', 'health-other@example.test', 'Admin', 'active');
update organizations set hide_prices_from_requesters = true where id = '00000000-0000-0000-0000-000000000001';
-- This fixture exercises document-basis spending; the standard seed has an ERP binding.
update external_org_bindings set status = 'disconnected' where org_id = '00000000-0000-0000-0000-000000000001';
insert into projects (id, org_id, name, status, project_manager_id, currency) values
  ('28370000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'Health own', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a2', 'IDR'),
  ('28370000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 'Health other', 'Ongoing Project', '00000000-0000-0000-0000-0000000000a5', 'IDR');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('28370000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000011', 1, 'Health budget', 'Draft', 'IDR'),
  ('28370000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000012', 1, 'Other budget', 'Draft', 'IDR');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000013', 'Labor', 100.25);
update budget_versions set status = 'Active' where id = '28370000-0000-0000-0000-000000000013';
update budget_versions set status = 'Active' where id = '28370000-0000-0000-0000-000000000015';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id) values
  ('28370000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000001', 'Health purchase', 'Ordered', 120.50, '28370000-0000-0000-0000-000000000011', 'IDR', 'Labor', '00000000-0000-0000-0000-0000000000a2');
insert into payments (org_id, procurement_id, status, date, amount, currency) values
  ('00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000014', 'Paid', '2026-10-10', 120.50, 'IDR');
insert into project_milestones (org_id, project_id, name, weight, sort_order, input_pct) values
  ('00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000011', 'Health progress', 1, 1, 50),
  ('00000000-0000-0000-0000-000000000001', '28370000-0000-0000-0000-000000000012', 'Zero weight', 0, 1, 100);

create function pg_temp.old_health() returns jsonb language sql as $$
  with ids as materialized (
    select array_agg(p.id) ids from public.projects p
    where p.archived_at is null and (p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project')
  ), money as materialized (select m.* from ids cross join lateral public.get_projects_money_collection(ids.ids) m),
  position as materialized (select x.* from ids cross join lateral public.project_budget_positions(ids.ids) x),
  facts as (
    select p.id, x.currency, x.budget_currency,
      coalesce(x.currency = p.currency and x.budget_currency = p.currency and x.at_risk, false) at_risk,
      coalesce(m.has_active_budget and m.active_budget_amount is not null and m.active_budget_amount::numeric <> 0
        and x.currency = p.currency and x.budget_currency = p.currency
        and case when x.spent ~ '^-?[0-9]+(\.[0-9]{1,2})?$' and x.active_budget_amount ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
          then case when x.active_budget_amount::numeric > 0 then round(x.spent::numeric / x.active_budget_amount::numeric * 100) > 100
            and abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991 else false end
          else false end, false) over_budget
    from money m join position x on x.project_id = m.project_id join public.projects p on p.id = m.project_id
  )
  select coalesce(jsonb_object_agg(id, jsonb_build_object('currency', currency, 'budget_currency', budget_currency,
    'at_risk', at_risk, 'over_budget', over_budget)), '{}'::jsonb) from facts
$$;
grant execute on function pg_temp.old_health() to authenticated;
create function pg_temp.new_money_health() returns jsonb language sql as $$
  with old as materialized (select pg_temp.old_health() value)
  select coalesce(jsonb_object_agg(e.key, e.value - array['has_budget','has_budget_used','has_actual','restricted','has_delivery']), '{}'::jsonb)
  from jsonb_each(public.project_list_health()) e cross join old where old.value ? e.key
$$;
grant execute on function pg_temp.new_money_health() to authenticated;
create function pg_temp.expected_availability() returns jsonb language sql as $$
  with ids as materialized (
    select array_agg(id) ids from public.projects
    where archived_at is null and (status::text = any(public.on_hand_project_statuses()) or status::text = 'Internal Project')
  ), money as materialized (select m.* from ids cross join lateral public.get_projects_money_collection(ids.ids) m),
  positions as materialized (select v.* from ids cross join lateral public.project_budget_positions(ids.ids) v),
  delivery as materialized (select d.* from ids cross join lateral public.get_projects_delivery(ids.ids) d)
  select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'has_budget', coalesce(m.has_active_budget, false),
    'has_budget_used', coalesce(m.has_active_budget and m.active_budget_amount is not null and m.active_budget_amount::numeric <> 0
      and pos.currency = p.currency and pos.budget_currency = p.currency
      and case when pos.spent ~ '^-?[0-9]+([.][0-9]{1,2})?$' and pos.active_budget_amount ~ '^-?[0-9]+([.][0-9]{1,2})?$'
        then case when pos.active_budget_amount::numeric > 0 then abs(round(pos.spent::numeric / pos.active_budget_amount::numeric * 100)) <= 9007199254740991 else false end
        else false end, false),
    'has_delivery', d.delivery_pct is not null,
    'has_actual', coalesce(m.actuals->>'total' ~ '^-?[0-9]+([.][0-9]{1,2})?$'
      and m.actuals->>'currency' ~ '^[A-Z]{3}$'
      and case when m.ledger_basis = 'pmo' then m.actuals->>'currency' = p.currency and coalesce((m.actuals->>'complete')::boolean, true)
        else coalesce((m.actuals->>'complete')::boolean, false) end, false),
    'restricted', coalesce((m.actuals->>'excludes_restricted_rows')::boolean, false))), '{}'::jsonb)
  from ids cross join lateral unnest(ids.ids) x(id) join public.projects p on p.id = x.id
  left join money m on m.project_id = p.id left join delivery d on d.project_id = p.id left join positions pos on pos.project_id = p.id
$$;
create function pg_temp.new_availability() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(e.key, e.value - array['currency','budget_currency','at_risk','over_budget']), '{}'::jsonb)
  from jsonb_each(public.project_list_health()) e
$$;
grant execute on function pg_temp.expected_availability(), pg_temp.new_availability() to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Executive can read project list health');
select is(pg_temp.new_money_health(), pg_temp.old_health(), 'Executive signals match the existing money reads');
select is(pg_temp.new_availability(), pg_temp.expected_availability(), 'Executive availability matches the existing reads');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'over_budget')::boolean, true, 'Decimal spending above a decimal budget is over budget');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'has_budget')::boolean, true, 'Availability reports the active budget');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'has_budget_used')::boolean, true, 'Availability reports a calculable budget share');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'has_actual')::boolean, true, 'Availability reports readable decimal spending');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'has_delivery')::boolean, true, 'Availability reports milestone progress');
select ok(not exists (select 1 from jsonb_each(public.project_list_health()) e where jsonb_typeof(e.value->'at_risk') <> 'boolean' or jsonb_typeof(e.value->'over_budget') <> 'boolean'), 'Health signals are boolean');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(not exists (select 1 from jsonb_each(public.project_list_health()) e where not public.project_money_in_scope(e.key::uuid) and ((e.value->>'has_budget')::boolean or (e.value->>'has_actual')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean)), 'Manager receives no money signals outside scope');
select ok(public.project_list_health() ? '28370000-0000-0000-0000-000000000011', 'Manager receives the managed project');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000012'->>'has_budget')::boolean, false, 'Manager cannot read another manager project budget');
select is((select count(*)::integer from public.project_list_money_availability(array['28370000-0000-0000-0000-000000000012'::uuid])), 0, 'Direct helper refuses another manager project');
select is(pg_temp.new_money_health(), pg_temp.old_health(), 'Manager signals match the existing money reads');
select is(pg_temp.new_availability(), pg_temp.expected_availability(), 'Manager availability matches the existing reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Finance can read project list health');
select is(pg_temp.new_money_health(), pg_temp.old_health(), 'Finance signals match the existing money reads');
select is(pg_temp.new_availability(), pg_temp.expected_availability(), 'Finance availability matches the existing reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Admin can read project list health');
select is(pg_temp.new_money_health(), pg_temp.old_health(), 'Admin signals match the existing money reads');
select is(pg_temp.new_availability(), pg_temp.expected_availability(), 'Admin availability matches the existing reads');
reset role;
update external_org_bindings set status = 'active' where org_id = '00000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(pg_temp.new_availability(), pg_temp.expected_availability(), 'ERP-basis availability matches the existing reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select ok(not exists (select 1 from jsonb_each(public.project_list_health()) e where (e.value->>'has_budget')::boolean or (e.value->>'has_actual')::boolean or (e.value->>'at_risk')::boolean or (e.value->>'over_budget')::boolean), 'Hidden-price Engineer receives no money health facts');
select is((select count(*)::integer from public.project_list_money_availability(array['28370000-0000-0000-0000-000000000011'::uuid])), 0, 'Direct helper refuses a hidden-price Engineer');
select is((public.project_list_health()->'28370000-0000-0000-0000-000000000011'->>'has_delivery')::boolean, true, 'Hidden-price Engineer receives permitted milestone availability');
set local request.jwt.claims = '{"sub":"28370000-0000-0000-0000-000000000002","role":"authenticated"}';
select is(public.project_list_health(), '{}'::jsonb, 'Other organisation sees no seeded organisation projects');
select is((select count(*)::integer from public.project_list_money_availability(array['28370000-0000-0000-0000-000000000011'::uuid])), 0, 'Direct helper cannot reveal another organisation');
reset role;
select * from finish();
rollback;
