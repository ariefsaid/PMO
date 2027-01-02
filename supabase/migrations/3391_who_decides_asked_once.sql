-- The home list and the waiting count ask who decides once for equal requests, and read the spending figures only when they decide it.
-- Where somebody is named as an approver of spending, both reads asked the route of each waiting purchase and each waiting claim. Each route read the approvers, the budget
-- and the people again and checked the access of the caller each time. That was two thirds of the time. 180 purchases have 37 different routes, 302 claims have 11.
-- Both reads use the route for one question: does the request wait for the caller or for other people. The amount and the spending change the route in one way only: the request
-- is within its budget or it is not. So the new function asks the rule for both cases, once for equal requests. When both answers are the same for the caller, no figure is read.
-- When they differ, the function asks the route of each of those requests, as before. Limits by amount and claims on site cash always take that way.
-- The rule itself, the two lists and every decision stay as they are. Same rows, same count, same order, same rights.
-- Proof: supabase/tests/3391_who_decides_asked_once.test.sql. Rollback: rollback/3391_who_decides_asked_once_down.sql.
-- drops: my_home_needs(user_role,boolean) | "v_routes jsonb;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "v_routes := '[]'::jsonb;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "from public.get_procurement_approval_routes(v_ids) r;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "exception when others then v_routes := '[]'::jsonb; end;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "), routes as materialized (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select r.* from jsonb_to_recordset(v_routes) as r(procurement_id uuid, route text, approvers jsonb)" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "from wanted w left join routes r on r.procurement_id = w.id" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "where r.route is null or r.route = 'flat'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "or (r.route = 'admin' and (v_role = 'Admin' or exists (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "or (r.route in ('project', 'org') and exists (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text));" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "v_routes := '[]'::jsonb;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "from public.get_expense_claim_approval_routes(v_ids) r;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "exception when others then v_routes := '[]'::jsonb; end;" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "), routes as materialized (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select r.* from jsonb_to_recordset(v_routes) as r(claim_id uuid, route text, approvers jsonb)" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "from wanted w left join routes r on r.claim_id = w.id" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "where w.claimant_id <> v_uid and (r.route is null or r.route = 'flat'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "or (r.route = 'admin' and v_role = 'Admin')" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "or (r.route <> 'admin' and exists (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_home_needs(user_role,boolean) | "select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "), routes as (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "select r.* from public.get_procurement_approval_routes(array(select id from wanted where v_named)) r" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "left join routes r on r.procurement_id = w.id" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "where r.route is null" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or r.route = 'flat'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or (r.route = 'admin' and (v_role = 'Admin'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or (r.route in ('project', 'org')" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text))" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "), routes as (" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "select r.* from public.get_expense_claim_approval_routes(array(select id from wanted where v_named or imprest_float_id is not null)) r" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "from wanted w" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "left join routes r on r.claim_id = w.id" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "and (r.route is null" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or r.route = 'flat'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or (r.route = 'admin' and v_role = 'Admin')" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "or (r.route <> 'admin'" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))" | the same condition, now in spend_requests_waiting_for_others
-- drops: my_waiting_for_you_count() | "select count(*)" | the same condition, now in spend_requests_waiting_for_others

-- The waiting purchases and claims that wait for other people than the caller. DISPLAY ONLY: every decision asks spend_approval_route.
create function public.spend_requests_waiting_for_others(p_purchases uuid[], p_claims uuid[]) returns setof uuid
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := coalesce((select public.auth_role()) = 'Admin', false);
  v_groups jsonb;            -- requests that are equal for the route
  v_group record;
  v_over record;
  v_within record;
  v_waits boolean;
  v_ask_purchases uuid[] := '{}';   -- the requests whose own route is asked
  v_ask_claims uuid[] := '{}';
begin
  if exists (select 1 from public.spend_approval_settings st where st.org_id = (select public.auth_org_id()) and st.tiers_enabled) then   -- mut:others_tiers
    -- With limits by amount, the named people depend on the amount of each request.
    v_ask_purchases := p_purchases; v_ask_claims := p_claims;
  else
    -- The amount and the date of a request change its route in one way only: the request is within its budget or it is not.
    -- So requests with the same project, currency, requester and kind of purchase share the two possible routes, and the rule is asked for one of them.
    v_groups := (select jsonb_agg(to_jsonb(g)) from (
      select p.org_id, p.project_id, min(p.budget_category) as category, p.currency, p.requested_by_id as requester, (array_agg(p.id))[1] as purchase, array_agg(p.id) as ids
        from public.procurements p where cardinality(p_purchases) > 0 and p.id = any (p_purchases) and p.status = 'Requested'
       group by p.org_id, p.project_id, p.budget_category is null, p.currency, p.requested_by_id, p.purchase_type_id                                          -- mut:others_purchase_key
      union all
      select c.org_id, c.project_id, min(c.budget_category), c.currency, c.claimant_id, null::uuid, array_agg(c.id)
        from public.expense_claims c where cardinality(p_claims) > 0 and c.id = any (p_claims) and c.status = 'Submitted' and c.imprest_float_id is null
       group by c.org_id, c.project_id, c.budget_category is null, c.currency, c.claimant_id) g);                                                             -- mut:others_claim_key
    for v_group in select * from jsonb_to_recordset(v_groups) g(org_id uuid, project_id uuid, category public.budget_category, currency text, requester uuid, purchase uuid, ids uuid[]) loop
      -- Without figures a request with an active budget is not within it. Every other reason is final without figures.
      select * into v_over from public.spend_approval_route_from_figures(v_group.org_id, v_group.project_id, v_group.category, 0, v_group.currency, v_group.requester, null, null, '{}', v_group.purchase);
      v_waits := v_over.route = 'flat' or (v_over.route = 'admin' and v_admin) or (v_over.route <> 'admin' and coalesce(v_uid = any (v_over.approver_ids), false));
      if v_over.reason = 'spending_unknown' then                                                                                                            -- mut:others_reason_final
        -- The same request with room in its budget.
        select * into v_within from public.spend_approval_route_from_figures(v_group.org_id, v_group.project_id, v_group.category, 0, v_group.currency, v_group.requester, null, null,
               jsonb_build_object('basis', 1, 'other_used', 0, 'ledger_currency', v_group.currency, 'proj_budget', 0, 'proj_spent', 0, 'proj_open', 0, 'proj_reserved', 0,
                                  'recorded', jsonb_build_object(v_group.category, jsonb_build_object('mapped', true, 'amount', -1e30))), v_group.purchase);
        if v_within.reason is distinct from 'within_budget'
           or v_waits is distinct from (v_within.route = 'flat' or (v_within.route = 'admin' and v_admin) or (v_within.route <> 'admin' and coalesce(v_uid = any (v_within.approver_ids), false))) then   -- mut:others_figures_decide
          -- The spending figures decide, so the route of each request is asked.
          if v_group.purchase is not null then v_ask_purchases := v_ask_purchases || v_group.ids; else v_ask_claims := v_ask_claims || v_group.ids; end if;
          continue;
        end if;
      end if;
      if not v_waits then return query select unnest(v_group.ids); end if;
    end loop;
    -- A claim on site cash can go over its plan, and only its own route knows that.
    v_ask_claims := v_ask_claims || array(select c.id from public.expense_claims c
                                           where cardinality(p_claims) > 0 and c.id = any (p_claims) and c.status = 'Submitted' and c.imprest_float_id is not null);   -- mut:others_site_cash
  end if;
  if cardinality(v_ask_purchases) > 0 then
    return query select r.procurement_id from public.get_procurement_approval_routes(v_ask_purchases) r
      where not (r.route = 'flat' or (r.route = 'admin' and v_admin) or (r.route <> 'admin' and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));
  end if;
  if cardinality(v_ask_claims) > 0 then
    return query select r.claim_id from public.get_expense_claim_approval_routes(v_ask_claims) r
      where not (r.route = 'flat' or (r.route = 'admin' and v_admin) or (r.route <> 'admin' and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));
  end if;
end $$;
revoke all on function public.spend_requests_waiting_for_others(uuid[], uuid[]) from public, anon;
grant execute on function public.spend_requests_waiting_for_others(uuid[], uuid[]) to authenticated, service_role;
comment on function public.spend_requests_waiting_for_others(uuid[], uuid[]) is
  'DISPLAY ONLY. The waiting purchases and claims whose route names other people than the caller. Every decision calls spend_approval_route.';

CREATE OR REPLACE FUNCTION public.my_home_needs(p_home_role user_role DEFAULT NULL::user_role, p_waits_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_sources jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_entries jsonb := '[]'::jsonb;
  v_part jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_tier text;
  v_home_role user_role := coalesce(p_home_role, public.auth_role());
  v_day date;
  v_projects uuid[];
  v_hidden uuid[];   -- the rows that wait for other people
  v_kinds text[];
  v_waiting jsonb := '[]'::jsonb;   -- the rows of my_waiting_decisions
  v_ids uuid[];
  v_named boolean;   -- somebody is named as an approver of spending in this organisation
  v_asked uuid[] := '{}';   -- 3244: the purchases that the caller decides through a payment request
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null then
    raise exception 'Home queues require an active full member' using errcode = '42501';
  end if;
  -- Presentation may differ from the real role only for the existing demo Admin view-as control.
  if v_home_role is distinct from v_role and not (v_role = 'Admin' and exists (
    select 1 from public.organizations o where o.id = v_org and o.lifecycle_state = 'demo'
  )) then
    raise exception 'Home role is unavailable' using errcode = '42501';
  end if;

  -- Each source is isolated just as it was when it had its own HTTP request.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', r.kind || ':' || r.record_id,
      'kind', r.kind, 'createdAt', r.created_at, 'row', jsonb_build_object(
      'kind', r.kind, 'recordId', r.record_id, 'projectId', r.project_id,
      'title', r.title, 'createdAt', r.created_at) || case when r.kind = 'payment_request' then jsonb_build_object('requesterName', r.requester_name,
      'amount', r.amount, 'currency', r.currency, 'projectName', r.project_name, 'purchaseId', r.purchase_id) else '{}' end)), '[]'),
      coalesce(array_agg(r.purchase_id) filter (where r.purchase_id is not null), '{}'), array_agg(r.kind) into v_part, v_asked, v_kinds
    from public.my_waiting_decisions() r;
    v_waiting := v_part;
    v_counts := (select coalesce(jsonb_object_agg(k.kind, k.n), '{}') from (select x as kind, count(*) as n from unnest(v_kinds) x group by x) k);
  exception when others then v_failed := v_failed || '"database"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'material:' || r.request_id,
      'kind', 'material', 'createdAt', r.submitted_at, 'row', jsonb_build_object(
      'requestId', r.request_id, 'stepPosition', r.step_position, 'label', r.label))), '[]') into v_part
    from public.mrq_waiting_for_me() r;
    if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('material', jsonb_array_length(v_part)); end if;
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  -- Keep 1570's deliberate sole-active-member exception (also used by 2846).
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'work_order_acceptance:' || r.id,
      'kind', 'work_order_acceptance', 'createdAt', r.prepared_at, 'row', to_jsonb(r))), '[]') into v_part
    from public.acceptances_awaiting_my_confirmation() r;
    if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('work_order_acceptance', jsonb_array_length(v_part)); end if;
  exception when others then v_failed := v_failed || '"work_order_acceptance"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'leave:' || r.id, 'kind', 'leave',
      'createdAt', r.start_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.leave_requests_visible() r where r.can_decide;
    if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('leave', jsonb_array_length(v_part)); end if;
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'medical_release:' || r.id,
      'kind', 'medical_release', 'createdAt', r.release_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.medical_releases_visible() r where r.status = 'Pending' and r.can_decide;
    if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('medical_release', jsonb_array_length(v_part)); end if;
  exception when others then v_failed := v_failed || '"medical_release"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'timesheets:' || t.id,
      'kind', 'timesheets', 'createdAt', t.week_start_date, 'row', jsonb_build_object(
      'id', t.id, 'week_start_date', t.week_start_date, 'owner', jsonb_build_object('full_name', o.full_name)))
      order by t.week_start_date desc, t.id), '[]') into v_part
    from public.timesheets t join public.profiles o on o.id = t.user_id
    where t.org_id = v_org and t.status = 'Submitted' and t.user_id <> v_uid
      and (o.manager_id = v_uid or v_role = 'Admin' or (v_role = 'Executive' and o.manager_id is null));
    if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('timesheets', jsonb_array_length(v_part)); end if;
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    -- Without a named approver every route is the flat matrix, and the list treats a flat route and no route the same. So the routes, with the spending
    -- figures of each project, are read only when they can hide a row (3381). A claim on site cash can still go to an Admin, so those are always asked.
    v_named := exists (select 1 from public.spend_approvers sa where sa.org_id = v_org);
    begin
      if public.actor_may_see_prices_now() then
        select array_agg(p.id) into v_ids from public.procurements p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      else
        select array_agg(p.id) into v_ids from public.procurements_masked p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      end if;
      v_ids := array(select x from unnest(v_ids) x where x <> all (v_asked));   -- mut:pr_one_row_home
      -- Route hints degrade to unrouted rows on their own failure, as attachApprovalRoutes does.
      begin
        v_hidden := '{}';
        if v_named and cardinality(v_ids) > 0 then                       -- mut:home_named_purchases
          v_hidden := array(select public.spend_requests_waiting_for_others(v_ids, '{}'));
        end if;
      exception when others then v_hidden := '{}'; end;
      with wanted as materialized (
        select p.id, p.title, p.total_value, p.currency, p.created_at, p.requested_by_id
        from public.procurements_masked p
        -- Both candidate sources retain the view's caller visibility and these predicates.
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid
          and p.id = any(v_ids)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'procurement:' || w.id,
        'kind', 'procurement', 'createdAt', w.created_at, 'row', to_jsonb(w) ||
        jsonb_build_object('requested_by', jsonb_build_object('full_name', p.full_name))) order by w.id), '[]') into v_part
      from wanted w
      left join public.profiles p on p.id = w.requested_by_id
      where w.id <> all (v_hidden);                                      -- mut:home_hidden_purchases
      if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('procurement', jsonb_array_length(v_part)); end if;
    exception when others then v_failed := v_failed || '"procurement"'::jsonb; end;

    begin
      select array_agg(w.id) into v_ids from (
        select e.id, e.imprest_float_id from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      ) w where v_named or w.imprest_float_id is not null;               -- mut:home_named_claims
      -- The expense hook likewise treats an unavailable route hint as a null route.
      begin
        v_hidden := '{}';
        if cardinality(v_ids) > 0 then
          v_hidden := array(select public.spend_requests_waiting_for_others('{}', v_ids));
        end if;
      exception when others then v_hidden := '{}'; end;
      with wanted as materialized (
        select e.* from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'expense:' || w.id, 'kind', 'expense',
        'createdAt', w.created_at, 'row', jsonb_build_object('claim', jsonb_build_object(
        'id', w.id, 'title', w.title, 'amount', w.amount, 'currency', w.currency,
        'claimant', jsonb_build_object('full_name', p.full_name), 'float', jsonb_build_object('currency', f.currency))))
        order by w.created_at desc, w.id desc), '[]') into v_part
      from wanted w
      left join public.profiles p on p.id = w.claimant_id
      left join public.imprest_floats f on f.id = w.imprest_float_id
      where w.claimant_id <> v_uid and w.id <> all (v_hidden);           -- mut:home_hidden_claims
      if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('expense', jsonb_array_length(v_part)); end if;
    exception when others then v_failed := v_failed || '"expense"'::jsonb; end;

    begin
      with plans as (
        select p.id, p.float_id, p.month, p.submitted_at, p.author_id, f.custodian_id
        from public.imprest_plans p join public.imprest_floats f on f.id = p.float_id
        where p.org_id = v_org and p.status = 'Submitted' order by p.submitted_at
      ), reps as (
        select r.id, r.float_id, r.number, r.requested_at, r.status, r.requested_by, r.approved_by, f.custodian_id
        from public.imprest_replenishments r join public.imprest_floats f on f.id = r.float_id
        where r.org_id = v_org and r.status in ('Requested', 'Approved') order by r.requested_at
      ), eligible as (
        select 'imprest:plan:' || p.id as key, p.submitted_at as created_at,
          jsonb_build_object('id', p.id, 'float_id', p.float_id, 'month', p.month) as row
        from plans p where p.author_id <> v_uid and p.custodian_id is distinct from v_uid
        union all
        select 'imprest:rep:' || r.id, r.requested_at,
          jsonb_build_object('id', r.id, 'float_id', r.float_id, 'number', r.number)
        from reps r where v_role in ('Admin', 'Finance') and r.requested_by <> v_uid
          and r.custodian_id is distinct from v_uid
          and (r.status = 'Requested' or r.approved_by is distinct from v_uid)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', 'imprest',
        'createdAt', created_at, 'row', row)), '[]') into v_part from eligible;
      if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('imprest', jsonb_array_length(v_part)); end if;
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      with authors as materialized (
        select a.sales_invoice_id, bool_or(a.user_id = v_uid) as self_authored
        from public.sales_invoice_authors a group by a.sales_invoice_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'invoice:' || s.id, 'kind', 'invoice',
        'createdAt', s.created_at, 'row', jsonb_build_object('id', s.id, 'pmo_number', s.pmo_number,
        'customer_name', c.name, 'amount', s.amount, 'tax_amount', s.tax_amount,
        'tax_treatment', s.tax_treatment, 'currency', s.currency)) order by s.invoice_date desc, s.id), '[]') into v_part
      from public.sales_invoices s left join authors a on a.sales_invoice_id = s.id
      left join public.companies c on c.id = s.customer_id
      where s.org_id = v_org and s.status = 'Draft' and s.paired_erp_invoice_id is null
        and ((v_tier is null and s.pmo_native is true) or (v_tier = 'odoo' and s.pmo_native is not true))
        and (s.author_user_id is not null or a.sales_invoice_id is not null)
        and s.author_user_id is distinct from v_uid and not coalesce(a.self_authored, false);
      if v_part <> '[]' then v_entries := v_entries || v_part; v_counts := v_counts || jsonb_build_object('invoice', jsonb_array_length(v_part)); end if;
    exception when others then v_failed := v_failed || '"invoice"'::jsonb; end;
  end if;

  -- The list can hold thousands of rows, and each step that adds to a jsonb value copies the whole value. So the rows join the answer once, at the end (3381).
  -- The Engineer's separate decision card needs only this population; its personal sections keep their own bounded reads.
  if p_waits_only then
    return jsonb_set(jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts), '{sources,approvals}', v_waiting || v_entries);
  end if;
  v_day := public.org_today(v_org);
  v_sources := v_sources || jsonb_build_object('organizationDay', v_day);
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_manpower_to_fill() r;
    v_sources := v_sources || jsonb_build_object('manpower', v_part);
  exception when others then v_failed := v_failed || '"manpower"'::jsonb; end;
  if v_home_role <> 'Engineer' then
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stageId', r.stage_id, 'claimId', r.claim_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'stepName', r.step_name,
      'dueOn', r.due_on, 'daysOver', r.days_over)), '[]') into v_part
    from public.my_waiting_billing_steps() r;
    v_sources := v_sources || jsonb_build_object('billingSteps', v_part);
  exception when others then v_failed := v_failed || '"billingSteps"'::jsonb; end;
  else
    v_sources := v_sources || jsonb_build_object('billingSteps', '[]'::jsonb);
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stepId', r.step_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'stepName', r.step_name, 'startedOn', r.started_on, 'targetDays', r.target_days)), '[]') into v_part
    from public.my_waiting_work_order_steps() r;
    v_sources := v_sources || jsonb_build_object('woSteps', v_part);
  exception when others then v_failed := v_failed || '"woSteps"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('itemId', r.item_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'itemName', r.item_name, 'dueOn', r.due_on)), '[]') into v_part
    from public.my_waiting_closeout_items() r;
    v_sources := v_sources || jsonb_build_object('closeout', v_part);
  exception when others then v_failed := v_failed || '"closeout"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('workOrderId', r.work_order_id, 'projectId', r.project_id,
      'workOrderLabel', r.wo_label, 'itemCount', r.item_count)), '[]') into v_part
    from public.my_open_ahead_alerts() r;
    v_sources := v_sources || jsonb_build_object('materialAlerts', v_part);
  exception when others then v_failed := v_failed || '"materialAlerts"'::jsonb; end;

  if v_home_role in ('Admin', 'Executive', 'Finance') then
    -- The company home reads the executive dashboard itself; the at-risk facts use that read.
    begin
      -- Aggregate every visible open invoice. Only the optional row payload is bounded.
      with base as materialized (
        select s.id, s.status, s.currency, s.invoice_date, s.erp_due_date, s.received_date,
          s.erp_outstanding_amount as outstanding, c.erp_payment_terms_days as terms,
          coalesce(greatest(cr.held, 0), 0) as held,
          row_number() over (order by s.id) as rn
        from public.sales_invoices s
        left join public.companies c on c.id = s.customer_id
        left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
        left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
        where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null
      ), amounts as (
        select *, case when outstanding is null or outstanding::text in ('NaN', 'Infinity', '-Infinity') then null
          else floor(outstanding * 100 + 0.5) end as cents,
          case when held::text in ('NaN', 'Infinity', '-Infinity') then 0 else floor(held * 100 + 0.5) end as held_cents,
          case when received_date is not null then received_date + coalesce(terms, 30)
            when erp_due_date is not null then erp_due_date
            when invoice_date is not null then invoice_date + coalesce(terms, 30) end as due_date
        from base
      ), facts as materialized (
        select *, case when cents is null then null else greatest(0, least(held_cents, cents)) end as held_capped,
          -- 3115: a credit note or a settled balance (zero or below) is never overdue.
          case when due_date < v_day and (cents is null or cents > 0) and not (held_cents > 0 and cents is not null and cents - greatest(0, least(held_cents, cents)) = 0)
            then v_day - due_date end as days
        from amounts
      ), currencies as (
        select currency, sum(outstanding) filter (where cents is not null) as owed,
          count(*) filter (where cents is not null) as known,
          sum((cents - held_capped) / 100) filter (where days is not null and cents is not null) as overdue,
          count(*) filter (where days is not null and cents is not null) as overdue_known,
          sum(case when days is null then outstanding else held_capped / 100 end)
            filter (where cents is not null and (days is null or held_capped > 0)) as not_due,
          count(*) filter (where cents is not null and (days is null or held_capped > 0)) as not_due_known
        from facts group by currency
      )
      select jsonb_build_object(
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'currency', currency,
          'invoice_date', invoice_date, 'erp_due_date', erp_due_date, 'received_date', received_date,
          'erp_outstanding_amount', outstanding, 'erp_payment_terms_days', terms, 'retention_held', held) order by id)
          from facts where rn <= 2000), '[]'::jsonb),
        'overdue', jsonb_build_object('count', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where days is not null and cents is null), 'oldestDays', max(days),
          'knownTotals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb)),
        'owed', jsonb_build_object('unknown', count(*) filter (where cents is null),
          'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', owed) order by currency)
            from currencies where known > 0), '[]'::jsonb)),
        'receivables', jsonb_build_object('count', count(*) filter (where cents is null or cents > 0), 'overdueCount', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where cents is null), 'oldestDays', max(days),
          'overdue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb),
          'notDue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', not_due) order by currency)
            from currencies where not_due_known > 0), '[]'::jsonb))) into v_part from facts;
      v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);
    exception when others then v_failed := v_failed || '"salesInvoices"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(jsonb_build_object('currency', r.currency, 'invoiceCount', r.invoice_count,
        'unknownCount', r.unknown_count, 'knownCount', r.known_count, 'knownTotal', r.known_total,
        'notDueCount', r.not_due_count, 'notDueTotal', r.not_due_total, 'overdueKnownCount', r.overdue_known_count,
        'overdueTotal', r.overdue_total, 'overdueCount', r.overdue_count, 'oldestDays', r.oldest_days)), '[]') into v_part
      from public.get_supplier_payables_totals(v_day) r;
      v_sources := v_sources || jsonb_build_object('supplierTotals', v_part);
    exception when others then v_failed := v_failed || '"supplierTotals"'::jsonb; end;
    begin
      v_part := public.get_unbilled_work_orders(8)::jsonb;
      v_sources := v_sources || jsonb_build_object('workOrders', jsonb_build_object(
        'totals', v_part->'totals', 'incompleteCount', v_part->'incomplete_count'));
    exception when others then v_failed := v_failed || '"workOrders"'::jsonb; end;
    begin
      v_sources := v_sources || jsonb_build_object('budgetReview', public.get_finance_budget_review());
    exception when others then v_failed := v_failed || '"budgetReview"'::jsonb; end;
  end if;

  if v_home_role = 'Project Manager' then
    begin
      -- The 2799 project rows and figures, with one grouped actuals read instead of
      -- invoking project_mapped_actuals once for every owned project.
      with owned as materialized (
        select p.*, o.default_currency
        from public.projects p join public.organizations o on o.id = p.org_id
        where p.org_id = v_org and p.project_manager_id = v_uid
      ), flag as materialized (
        select public.org_reads_erp_ledger() as erp,
          coalesce(public.holds_spend_approval_authority(v_role), false) as holds
      ), active_versions as materialized (
        select v.* from public.budget_versions v join owned p on p.id = v.project_id
        where v.status = 'Active'
      ), latest_budget as (
        select distinct on (v.project_id) v.project_id, v.currency
        from active_versions v order by v.project_id, v.version desc, v.created_at desc, v.id desc
      ), budget_lines as materialized (
        select v.project_id, li.category, li.budgeted_amount
        from active_versions v join public.budget_line_items li on li.budget_version_id = v.id
      ), budgets as (
        select project_id, sum(budgeted_amount) as amount from budget_lines group by project_id
      ), pma as materialized (
        select a.* from (select null::text as fiscal_year where (select erp from flag)) gated
        cross join lateral public.project_mapped_actuals_all(gated.fiscal_year) a
        join owned p on p.id = a.project_id
      ), actuals as (
        select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
          sum(actuals_to_date) as spent,
          count(*) filter (where mapped and actuals_to_date is not null)::int as coverage_count,
          count(*) filter (where mapped)::int as coverage_total
        from pma group by project_id
      ), category_coverage as (
        select r.project_id, count(r.category) as n, count(ok.category) as n_ok
        from (select distinct project_id, category from budget_lines) r
        left join pma ok on ok.project_id = r.project_id and ok.category = r.category
          and ok.mapped and ok.actuals_to_date is not null
        group by r.project_id
      ), pmo_spent as materialized (
        select s.project_id, s.spent, s.spent_complete
        from public.project_pmo_positions(coalesce((select array_agg(id) from owned), '{}')) s
        where not (select erp from flag)
      ), owned_invoices as materialized (
        select si.* from public.sales_invoices si join owned p on p.id = si.project_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null
      ), billed_work as (
        select si.project_id, si.currency, sum(w.net + w.recovery) as revenue,
          bool_or(w.net is null or w.recovery is null
            or w.net::text in ('NaN','Infinity','-Infinity')
            or w.recovery::text in ('NaN','Infinity','-Infinity')) as incomplete
        from public.sales_invoice_work_billed w
        join owned_invoices si on si.id = w.id and si.org_id = w.org_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null and not w.is_down_payment
        group by si.project_id, si.currency
      ), billed as (
        select p.id, max(bw.revenue) filter (where bw.currency = p.currency) as revenue,
          coalesce(bool_or(bw.incomplete) filter (where bw.currency = p.currency), false)
            or coalesce(bool_or(bw.currency <> p.currency), false) as incomplete
        from owned p left join billed_work bw on bw.project_id = p.id group by p.id, p.currency
      ), rows as (
        select p.id, p.name, p.short_name, coalesce(nullif(btrim(c.short_name), ''), c.name) as client_name,
          p.contract_value, p.currency, p.status, b.amount as budget, lb.currency as budget_currency,
          case when f.erp then p.default_currency else p.currency end as actual_currency,
          case when not f.erp then ps.spent_complete
            when lb.project_id is null then coalesce(a.n > 0 and a.all_ok, false) and f.holds
            else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
          case when f.erp then case when p.default_currency = p.currency then a.spent end
            else ps.spent end as spent,
          f.erp as ledger_owned,
          case when f.erp then coalesce(a.coverage_count, 0) else 1 end as actual_coverage_count,
          case when f.erp then coalesce(a.coverage_total, 0) else 1 end as actual_coverage_total,
          bw.revenue as billed_revenue, bw.incomplete as billed_incomplete
        from owned p cross join flag f left join public.companies c on c.id = p.client_id
        left join latest_budget lb on lb.project_id = p.id
        left join budgets b on b.project_id = p.id
        left join actuals a on a.project_id = p.id
        left join category_coverage cc on cc.project_id = p.id
        left join pmo_spent ps on ps.project_id = p.id
        left join billed bw on bw.id = p.id
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'short_name', p.short_name, 'client_name', p.client_name,
        'contract_value', p.contract_value, 'currency', p.currency, 'status', p.status,
        'budget', p.budget, 'budget_currency', p.budget_currency, 'spent', p.spent,
        'actual_currency', p.actual_currency, 'actual_complete', p.actual_complete,
        'actual_coverage_count', p.actual_coverage_count, 'actual_coverage_total', p.actual_coverage_total,
        'realized_margin', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency or p.billed_incomplete
          then null else coalesce(p.billed_revenue, 0) - p.spent end,
        'realized_margin_pct', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          or p.billed_incomplete or coalesce(p.billed_revenue, 0) <= 0 then null
          else (p.billed_revenue - p.spent) / p.billed_revenue end,
        'contract_remaining', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          then null else p.contract_value - p.spent end
      ) order by p.name), '[]') into v_part from rows p;
      v_sources := v_sources || jsonb_build_object('pmProjects', v_part);
      select array_agg((p->>'id')::uuid) into v_projects from jsonb_array_elements(v_part) p;
    exception when others then v_failed := v_failed || '"pmProjects"'::jsonb; end;
    if v_projects is not null then
      begin
        select coalesce(jsonb_object_agg(r.project_id, jsonb_build_object(
          'projectId', r.project_id, 'ledgerBasis', r.ledger_basis, 'currency', r.currency,
          'budgetCurrency', r.budget_currency, 'activeBudgetAmount', r.active_budget_amount,
          'spent', r.spent, 'openCommitment', r.open_commitment, 'consumption', r.consumption,
          'complete', r.complete, 'usedRatio', r.used_ratio, 'usedPercent', r.used_percent,
          'consumptionVariance', r.consumption_variance, 'riskEligible', r.risk_eligible, 'atRisk', r.at_risk)), '{}') into v_part
        from public.project_budget_positions(v_projects) r;
        v_sources := v_sources || jsonb_build_object('pmBudgetPositions', v_part);
      exception when others then v_failed := v_failed || '"pmBudgetPositions"'::jsonb; end;
      begin
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'project_id', t.project_id,
          'status', t.status, 'end_date', t.end_date) order by t.id), '[]') into v_part
        from public.tasks t where t.org_id = v_org and t.project_id = any(v_projects)
          and t.tombstoned_at is null and t.archived_at is null and public.task_is_late(t.status, t.end_date, v_day);
        v_sources := v_sources || jsonb_build_object('projectTasks', v_part);
      exception when others then v_failed := v_failed || '"projectTasks"'::jsonb; end;
    else
      v_sources := v_sources || jsonb_build_object('pmBudgetPositions', '{}'::jsonb, 'projectTasks', '[]'::jsonb);
    end if;
  end if;
  if v_home_role = 'Engineer' then
    begin
      with sheets as materialized (
        select * from public.timesheets t where t.org_id = v_org and t.user_id = v_uid
      ), entries as (
        select e.timesheet_id, jsonb_agg(to_jsonb(e) || jsonb_build_object('project',
          jsonb_build_object('name', p.name, 'short_name', p.short_name, 'code', p.code))) as rows
        from public.timesheet_entries e join sheets s on s.id = e.timesheet_id
        left join public.projects p on p.id = e.project_id group by e.timesheet_id
      )
      select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('entries', coalesce(e.rows, '[]'::jsonb),
        'rejecter', case when r.id is null then null else jsonb_build_object('full_name', r.full_name) end)
        order by s.week_start_date desc, s.id), '[]') into v_part
      from sheets s left join entries e on e.timesheet_id = s.id left join public.profiles r on r.id = s.rejected_by;
      v_sources := v_sources || jsonb_build_object('ownTimesheets', v_part);
    exception when others then v_failed := v_failed || '"ownTimesheets"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('project_name', p.name,
        'project_short_name', p.short_name, 'work_order', case when w.id is null then null else
        jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end) order by t.created_at, t.id), '[]') into v_part
      from public.tasks t left join public.projects p on p.id = t.project_id
      left join public.work_orders w on w.id = t.work_order_id
      where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null and public.task_is_open(t.status);
      v_sources := v_sources || jsonb_build_object('myTasks', v_part);
    exception when others then v_failed := v_failed || '"myTasks"'::jsonb; end;
    begin
      select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(e)), '[]')) into v_part from (
        select e.id, e.claimant_id, e.status from public.expense_claims e
        where e.org_id = v_org and e.status = 'Rejected' order by e.created_at desc, e.id desc
      ) e;
      v_sources := v_sources || jsonb_build_object('expenseClaims', v_part);
    exception when others then v_failed := v_failed || '"expenseClaims"'::jsonb; end;
  end if;
  return jsonb_set(jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts), '{sources,approvals}', v_waiting || v_entries);
end $function$
;

CREATE OR REPLACE FUNCTION public.my_waiting_for_you_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_rev_tier text;
  v_total integer := 0;
  v_named boolean;        -- somebody is named as an approver of spending in this organisation
  v_decisions integer;
  v_asked uuid[];         -- 3244: the purchases that the viewer decides through such a request
begin
  -- A light account or an inactive member sees no waiting list (1209, 2765): the reads behind the
  -- badge fail for them today, so the count fails too — never a quiet 0 where today there is none.
  -- (The assert_* helpers are definer-only; this invoker read checks the same facts directly.)
  if not public.is_active_member() or public.actor_is_light() then
    raise exception 'the waiting count is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;
  if v_org is null or v_uid is null or v_role is null then return 0; end if;

  -- material requests: one open step the viewer may act on (requester excluded, stand-ins, pins,
  -- job roles — all inside the function; counted, not restated)
  v_total := v_total + (select count(*) from public.mrq_waiting_for_me());

  -- the eleven database-listed kinds (daily_report, work_order_issue, delivery_record,
  -- transfer_receipt, quantity_change, certificate, equipment_plan, check_in, stock_writeoff,
  -- attendance_decision, order_receiving)
  select count(*), coalesce(array_agg(d.purchase_id) filter (where d.purchase_id is not null), '{}') into v_decisions, v_asked from public.my_waiting_decisions() d;
  v_total := v_total + v_decisions;

  -- client acceptance (BAST): Admin/Finance on a Draft acceptance of an Issued work order; the
  -- preparer waits unless they are the sole active member — the RPC's own rule, counted not restated
  if v_role in ('Admin', 'Finance') then
  v_total := v_total + (select count(*) from public.acceptances_awaiting_my_confirmation());
  end if;

  -- leave: Pending requests the viewer has leave authority over, never their own entry; the
  -- function itself returns nothing while the organisation has not switched leave on
  if public.leave_enabled() then
  v_total := v_total + (select count(*) from public.leave_requests_visible() where can_decide);
  end if;

  -- medical releases: Pending releases the database says the viewer decides
  v_total := v_total + (
    select count(*) from public.medical_releases_visible() where status = 'Pending' and can_decide
  );

  -- timesheets: Submitted sheets whose owner's line manager is the viewer; an Executive also takes
  -- unmanaged owners; an Admin takes all but their own (the manager queue's exact predicate,
  -- `canDecideTimesheet` + the awaiting read's owner filter)
  v_total := v_total + (
    select count(*)
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.org_id = v_org
       and t.status = 'Submitted'
       and t.user_id <> v_uid
       and (o.manager_id = v_uid
            or v_role = 'Admin'
            or (v_role = 'Executive' and o.manager_id is null))
  );

  -- procurement: Requested, not the viewer's own request, and routed to the viewer — or unrouted
  -- (`mayDecideRoutedApproval`: no route or `flat` adds no restriction). An `admin` route waits for
  -- an Admin, or for a named approver who is not an Admin (DD-APR-4 names stay decidable). Only the
  -- roles the badge reads procurement for at all count it (`can('transition','procurement')` — the
  -- FE skips this kind for everyone else). The inbox list is a keyset scan (unbounded), so no cap
  -- here either.
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    -- Without a named approver every route is flat and hides no row, so nobody is asked (3381, as in my_home_needs).
    v_named := exists (select 1 from public.spend_approvers sa where sa.org_id = v_org);
    v_total := v_total + (
      with wanted as (
        select p.id
          from public.procurements p
         where p.org_id = v_org
           and p.status = 'Requested'
           and p.requested_by_id <> v_uid
           and p.id <> all (v_asked)                                                       -- mut:pr_one_row_count
         order by p.id
      )
      select count(*) from wanted w
       where w.id not in (select public.spend_requests_waiting_for_others(array(select id from wanted where v_named), '{}'))   -- mut:count_named_purchases
    );
  end if;

  -- expense claims: Submitted, the viewer outranks them (Admin·Executive·PM·Finance), they are not
  -- the claimant, and the route says the viewer decides (`isAwaitingViewer`). An `admin` route waits
  -- for an Admin ONLY (DD-APR-5) — deliberately narrower than the procurement arm above. The inbox
  -- reads every Submitted claim, so this count has no limit either (3118).
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
  v_total := v_total + (
    with wanted as (
      select e.id, e.claimant_id, e.imprest_float_id
        from public.expense_claims e
       where e.org_id = v_org
         and e.status = 'Submitted'
    )
    select count(*)
      from wanted w
     where w.claimant_id <> v_uid
       and v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and w.id not in (select public.spend_requests_waiting_for_others('{}', array(select id from wanted where v_named or imprest_float_id is not null)))   -- mut:count_named_claims
  );
  end if;

  -- site-cash plans: Submitted plans the viewer outranks but neither authored nor custodies
  -- (`availablePlanActions` approvePlan). The list reads every one, and so does this count (3118).
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
  v_total := v_total + (
    select count(*)
      from (
        select p.id, p.author_id, f.custodian_id
          from public.imprest_plans p
          join public.imprest_floats f on f.id = p.float_id
         where p.org_id = v_org
           and p.status = 'Submitted'
      ) x
     where v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and x.author_id <> v_uid
       and x.custodian_id is distinct from v_uid
  );
  end if;

  -- site-cash replenishments: Requested (approve/reject) or Approved (pay) for Admin·Finance, never
  -- the custodian or the requester; paying also excludes whoever approved it
  -- (`availableReplenishmentActions`). The list reads every one, and so does this count (3118).
  if v_role in ('Admin', 'Finance') then
  v_total := v_total + (
    select count(*)
      from (
        select r.status, r.requested_by, r.approved_by, f.custodian_id
          from public.imprest_replenishments r
          join public.imprest_floats f on f.id = r.float_id
         where r.org_id = v_org
           and r.status in ('Requested', 'Approved')
      ) x
     where v_role in ('Admin', 'Finance')
       and x.requested_by <> v_uid
       and x.custodian_id is distinct from v_uid
       and (x.status = 'Requested' or x.approved_by is distinct from v_uid)
  );
  end if;

  -- customer invoices: Admin·Finance (revenue write). A draft nobody recorded as authored by the
  -- viewer — the append-only authors set union the legacy scalar, failing closed on an
  -- unattributable draft (`submit_sales_invoice`, 0113/0114). PMO mode counts PMO-native drafts; a
  -- revenue tier owned by Odoo counts the ERP's drafts; any other external tier keeps its drafts
  -- out of PMO entirely (`useInvoicesAwaitingViewer`). Pairing counts through the ERP invoice only.
  select external_tier into v_rev_tier
    from public.external_domain_ownership
   where domain = 'revenue'
   limit 1;
  if v_role in ('Admin', 'Finance') then
    if v_rev_tier is null then
      -- native: the PMO raises this org's invoices
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    elsif v_rev_tier = 'odoo' then
      -- Odoo raises them; only the ERP's own drafts (never a PMO copy) wait here
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is not true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    end if;
    -- any other external tier: drafts are decided elsewhere → adds nothing
  end if;

  return v_total;
end $function$
;
