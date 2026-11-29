begin;
select plan(11);

insert into organizations (id, name, default_currency) values ('28370000-0000-0000-0000-000000000001', 'Other org', 'USD');
insert into auth.users (id, email) values ('28370000-0000-0000-0000-000000000002', 'health-other@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('28370000-0000-0000-0000-000000000002', '28370000-0000-0000-0000-000000000001', 'Other admin', 'health-other@example.test', 'Admin', 'active');
update organizations set hide_prices_from_requesters = true where id = '00000000-0000-0000-0000-000000000001';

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

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Executive can read project list health');
select is(public.project_list_health(), pg_temp.old_health(), 'Executive signals match the existing money reads');
select ok(not exists (select 1 from jsonb_each(public.project_list_health()) e where jsonb_typeof(e.value->'at_risk') <> 'boolean' or jsonb_typeof(e.value->'over_budget') <> 'boolean'), 'Health signals are boolean');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select ok(not exists (select 1 from jsonb_object_keys(public.project_list_health()) k(id) where not public.project_money_in_scope(k.id::uuid)), 'Manager sees only money-scoped projects');
select is(public.project_list_health(), pg_temp.old_health(), 'Manager signals match the existing money reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Finance can read project list health');
select is(public.project_list_health(), pg_temp.old_health(), 'Finance signals match the existing money reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select isnt(public.project_list_health(), '{}'::jsonb, 'Admin can read project list health');
select is(public.project_list_health(), pg_temp.old_health(), 'Admin signals match the existing money reads');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.project_list_health(), '{}'::jsonb, 'Hidden-price Engineer receives no money health facts');
set local request.jwt.claims = '{"sub":"28370000-0000-0000-0000-000000000002","role":"authenticated"}';
select is(public.project_list_health(), '{}'::jsonb, 'Other organisation sees no seeded organisation projects');
reset role;
select * from finish();
rollback;
