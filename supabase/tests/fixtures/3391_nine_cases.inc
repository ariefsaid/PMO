-- 3391: nine special cases, each in an organisation of its own, so that one case cannot hide another. 3391_who_decides_asked_once.test.sql reads this file.
-- Each organisation has a Finance, an Executive, an Admin and a Project Manager who read, an Engineer, and a second Project Manager (mg) who is away in the stand-in case.
-- Each of the five people (not mg) asks for a small and a large purchase and sends a small and a large claim. The budget for Materials is 5000, so the small ones can fit.
create temp table special (c text primary key, n int);
insert into special values ('another currency', 1), ('stand-in', 2), ('unknown actuals', 3), ('prices hidden', 4), ('limit by amount', 5), ('no budget', 6), ('no manager', 7), ('requester approves', 8), ('site cash', 9);
create temp table reader (k text primary key, role text, next_k text);
insert into reader values ('fi', 'Finance', 'ex'), ('ex', 'Executive', 'ad'), ('ad', 'Admin', 'pm'), ('pm', 'Project Manager', 'fi');
insert into organizations (id, name, default_currency, default_timezone, built_in_roles_enabled) select pg_temp.i(c), 'Case ' || c, 'IDR', 'UTC', true from special;
insert into auth.users (id, email) select pg_temp.i(c || ' ' || k), 'pr3391-' || n || '-' || k || '@example.com' from special, unnest(array['fi', 'ex', 'ad', 'pm', 'en', 'mg']) k;
set local session_replication_role = replica;   -- plain rows: the write rules of these tables have their own tests
-- The readers of 'prices hidden' have a job without the right to see prices.
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select pg_temp.i(c || ' ' || k), pg_temp.i(c), 'Person ' || k, 'pr3391-' || n || '-' || k || '@example.com', coalesce(r.role, case k when 'en' then 'Engineer' else 'Project Manager' end)::user_role, 'active',
         case when c = 'prices hidden' and r.k is not null then 'storekeeper' end
    from special cross join unnest(array['fi', 'ex', 'ad', 'pm', 'en', 'mg']) k left join reader r using (k);
update organizations set hide_prices_from_requesters = true where id = pg_temp.i('prices hidden');
insert into projects (id, org_id, name, code, status, project_manager_id, currency, pmo_project_number)
  select pg_temp.i(c || ' j'), pg_temp.i(c), 'Project ' || c, '3391-' || n, 'Ongoing Project', case c when 'no manager' then null when 'stand-in' then pg_temp.i(c || ' mg') else pg_temp.i(c || ' pm') end, 'IDR', '3391-' || n from special;
insert into budget_versions (id, org_id, project_id, version, status, currency, name, activated_at)
  select pg_temp.i(c || ' bv'), pg_temp.i(c), pg_temp.i(c || ' j'), 1, 'Active', 'IDR', 'Budget', now() - interval '9 days' from special where c <> 'no budget';
insert into budget_line_items (org_id, budget_version_id, category, description, budgeted_amount)
  select pg_temp.i(c), pg_temp.i(c || ' bv'), x::budget_category, x, 5000 from special, unnest(array['Materials', 'Labor']) x where c <> 'no budget';
-- An accounting system that has an account for Materials and none for Labor: what is spent on Labor is unknown.
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, connected_by, connected_at)
  values (pg_temp.i('unknown actuals'), 'erpnext', 'https://case-3391.example.test', 'case-3391-ref', 'active', pg_temp.i('unknown actuals ad'), now());
insert into budget_category_account_map (org_id, category, erp_account, is_push_target) values (pg_temp.i('unknown actuals'), 'Materials', 'Materials account', false);
insert into erp_actuals_snapshot (org_id, project_id, cost_center, account, fiscal_year, debit, credit, net, snapshot_id)
  values (pg_temp.i('unknown actuals'), pg_temp.i('unknown actuals j'), 'cc', 'Materials account', '2026', 100, 0, 100, pg_temp.i('snapshot'));
insert into spend_approval_settings (org_id, tiers_enabled) values (pg_temp.i('limit by amount'), true);
-- Two boxes of site cash: one with an approved plan of 1000 for the month, one without a plan.
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by)
  select pg_temp.i('site cash ' || b), pg_temp.i('site cash'), pg_temp.i('site cash j'), pg_temp.i('site cash ' || k), 1000, 'IDR', pg_temp.i('site cash ad') from (values ('planned', 'en'), ('unplanned', 'mg')) v(b, k);
insert into imprest_plans (id, org_id, float_id, month, status, total, author_id, approved_by, approved_at)
  values (pg_temp.i('site cash plan'), pg_temp.i('site cash'), pg_temp.i('site cash planned'), date_trunc('month', now())::date, 'Approved', 1000, pg_temp.i('site cash en'), pg_temp.i('site cash ex'), now());
insert into imprest_plan_lines (org_id, plan_id, budget_category, planned_amount) values (pg_temp.i('site cash'), pg_temp.i('site cash plan'), 'Materials', 1000);
create temp table special_ask as
  select row_number() over ()::int as n, s.c, k, am, cur, cat, box from special s cross join unnest(array['en', 'fi', 'ex', 'ad', 'pm']) k cross join unnest(array[500, 90000]) am
    cross join lateral (select 'IDR' as cur union all select 'USD' where s.c = 'another currency') u
    cross join lateral (select 'Materials' as cat union all select 'Labor' where s.c = 'unknown actuals') a
    cross join lateral (select null::text as box union all select unnest(array['planned', 'unplanned']) where s.c = 'site cash') b;
insert into procurements (id, org_id, title, requested_by_id, status, total_value, currency, project_id, budget_category, pr_number)
  select pg_temp.i('special' || n), pg_temp.i(c), 'Special ' || n, pg_temp.i(c || ' ' || k), 'Requested', am, cur, pg_temp.i(c || ' j'), cat::budget_category, 'SP-' || n from special_ask where box is null;
insert into expense_claims (id, org_id, claim_number, kind, title, claimant_id, project_id, budget_category, amount, currency, status, submitted_at, imprest_float_id, imprest_month)
  select pg_temp.i('special claim' || n), pg_temp.i(c), 'EX-3391-' || n, 'claim', 'Special claim ' || n, pg_temp.i(c || ' ' || k), pg_temp.i(c || ' j'), cat::budget_category, am, cur, 'Submitted', now(),
         case when box is not null then pg_temp.i('site cash ' || box) end, case when box is not null then date_trunc('month', now())::date end from special_ask;
set local session_replication_role = origin;

-- For each case: one person of each role named for the organisation, for the project, and for the project with the next person named for the organisation.
-- In the stand-in case the manager who is away is named for the project, and the person of that role stands in.
create temp table special_seen (c text, way text, named text, k text, what text, now_ text, was text);
create temp table special_routed (c text, way text, named text, kind text, route text, reason text, id uuid);
create temp table special_prices (k text, sees boolean);
grant all on special_seen, special_routed, special_prices, special_ask to authenticated;
do $$
declare s record; r record; p record; w record; v_way text; v_now text; v_was text;
begin
  for r in select * from reader order by k loop
    foreach v_way in array array['organisation', 'project', 'both'] loop
      set local session_replication_role = replica;
      delete from spend_approvers where org_id in (select pg_temp.i(c) from special);
      delete from approval_stand_ins where org_id = pg_temp.i('stand-in');
      insert into spend_approvers (org_id, profile_id)
        select pg_temp.i(c), pg_temp.i(c || ' ' || case v_way when 'both' then r.next_k else r.k end) from special where v_way <> 'project';
      insert into spend_approvers (org_id, project_id, profile_id)
        select pg_temp.i(c), pg_temp.i(c || ' j'), pg_temp.i(c || ' ' || case c when 'stand-in' then 'mg' else r.k end) from special where v_way <> 'organisation';
      insert into spend_approvers (org_id, project_id, profile_id, min_amount)   -- from 10000 the next person decides: with one person alone a limit changes nothing
        select pg_temp.i(c), case when v_way <> 'organisation' then pg_temp.i(c || ' j') end, pg_temp.i(c || ' ' || r.next_k), 10000 from special where c = 'limit by amount';
      insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, covers_spending, covers_spending_by)
        values (pg_temp.i('stand-in'), pg_temp.i('stand-in mg'), pg_temp.i('stand-in ' || r.k), current_date - 3, current_date + 3, pg_temp.i('stand-in ad'), true, pg_temp.i('stand-in ad'));
      set local session_replication_role = origin;
      for s in select * from special order by n loop
        for p in select * from reader order by k loop
          perform pg_temp.act(s.c || ' ' || p.k); set local role authenticated;
          for w in select * from (values
            ('home list', 'select public.my_home_needs(null, true)::text', 'select public._was_3391_home(null, true)::text'),
            ('count', 'select public.my_waiting_for_you_count()::text', 'select public._was_3391_count()::text')) v(what, q_now, q_was) loop
            v_now := pg_temp.answer(w.q_now); v_was := pg_temp.answer(w.q_was);
            insert into special_seen values (s.c, v_way, r.k, p.k, w.what, v_now, v_was);
          end loop;
          if s.c = 'prices hidden' then insert into special_prices select p.k, public.actor_may_see_prices_now(); end if;
          if p.k = 'ex' then
            insert into special_routed select s.c, v_way, r.k, 'purchase', x.route, x.reason, x.procurement_id from public.get_procurement_approval_routes(array(select pg_temp.i('special' || a.n) from special_ask a where a.c = s.c)) x;
            insert into special_routed select s.c, v_way, r.k, 'claim', x.route, case when x.is_exception then 'over the plan' else x.reason end, x.claim_id
              from public.get_expense_claim_approval_routes(array(select pg_temp.i('special claim' || a.n) from special_ask a where a.c = s.c)) x;
          end if;
          reset role;
        end loop;
      end loop;
    end loop;
  end loop;
end $$;
