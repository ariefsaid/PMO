-- 3373: the waiting list gets the holders of all its steps from one set function and asks it once. The functions for one request keep their own bodies, and the test compares both.
-- What can break: a person holds a step that they did not hold, a person is missed, the requester decides their own request, the budget figures of one
-- project are used for another, or the check of each request comes back.
-- The bodies of 3235, 3240 and 3244 are kept below for the comparison (_was_3373_*), word for word but for their names and payment_request_decider,
-- which is written out as its first case.
-- MUTATION NOTES (break the line tagged in 3373; the named assertion must go red; restore):
--   mut:holder_not_requester, holder_overhead, holder_active ..... 'each step has the holders of the earlier body'
--   mut:pr_holder_requester, pr_holder_overhead .................. 'each step has the holders of the earlier body'
--   v_lines left out of the route ................................ 'each step has the holders of the earlier body'
--   mut:pr_wait_decide (the filter removed) ...................... 'the waiting rows are those of the earlier body'
begin;
create extension if not exists pgtap;
select plan(9);
\ir 3240_payment_request_fixture.inc


create function public._was_3373_project(p_request_id uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; p record; v_route record; v_ids uuid[] := '{}'; v_net numeric;
begin
  select x.org_id, x.requester_id, x.procurement_id, x.amount, x.tax_treatment, x.tax_amount, x.currency into r from public.payment_requests x where x.id = p_request_id;
  select x.id, x.org_id, x.project_id, x.status, x.budget_category, x.currency, x.requested_by_id, x.approved_by_id into p from public.procurements x where x.id = r.procurement_id and x.org_id = r.org_id;
  if p.id is null then return '{}'; end if;
  if p.status in ('Draft', 'Requested') then
    select * into v_route from public.spend_approval_route(p.org_id, p.project_id, p.budget_category, public.procurement_request_amount(p.id), p.currency,
                                 p.requested_by_id, p_procurement => p.id);
    v_ids := coalesce(v_route.approver_ids, '{}');
    if v_route.route = 'flat' and cardinality(v_ids) = 0 then
      v_ids := array(select x.id from public.profiles x where x.org_id = p.org_id and x.role in ('Project Manager', 'Finance', 'Executive'));
    end if;
  else
    v_net := public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount);
    v_ids := coalesce(public.purchase_default_approver_ids(p.org_id, p.project_id, p.id, r.requester_id), '{}')
      || array(select a.profile_id from public.spend_approvers_for_amount(p.org_id, p.project_id, v_net, r.currency) a)
      || array_remove(array[p.approved_by_id, (select j.project_manager_id from public.projects j where j.id = p.project_id)], null);
  end if;
  v_ids := array(select x.id from public.profiles x
                  where x.id = any (v_ids) and x.org_id = r.org_id and x.id is distinct from r.requester_id and x.id is distinct from
                        case when p.status in ('Draft', 'Requested') then p.requested_by_id end                                         -- mut:holder_not_requester
                    and public.holds_spend_approval_authority(x.role) and public.payment_request_person_may_hold(x.id)                  -- mut:holder_active
                    and (p.project_id is not null or x.built_in_role is distinct from 'operational_manager')                            -- mut:holder_overhead
                  order by x.id);
  if cardinality(v_ids) = 0 and p.status in ('Draft', 'Requested') then
    v_ids := array(select x.id from public.profiles x where x.org_id = r.org_id and x.role = 'Admin' and x.id is distinct from r.requester_id
                      and x.id is distinct from p.requested_by_id and public.payment_request_person_may_hold(x.id) order by x.id);
  end if;
  return v_ids;
end $function$;

create function public._was_3373_step(p_request_id uuid, p_step text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; v uuid[];
begin
  select x.org_id, x.requester_id, x.project_id into r from public.payment_requests x where id = p_request_id;
  v := case p_step
    when 'project' then public._was_3373_project(p_request_id)
    when 'fast_track' then public.payment_request_step_team(r.org_id, 'finance')
      || coalesce((select array_agg(p.id) from public.profiles p where p.org_id = r.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')
    else public.payment_request_step_team(r.org_id, p_step) end;
  return coalesce((select array_agg(distinct u order by u) from unnest(v) u where u is distinct from r.requester_id                         -- mut:pr_holder_requester
                      and (r.project_id is not null                                                                                         -- mut:pr_holder_overhead
                           or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}');
end $function$;
create function public._was_3373_waiting(p_org uuid, p_uid uuid, p_role user_role)
 RETURNS TABLE(kind text, record_id uuid, project_id uuid, title text, created_at timestamp with time zone, requester_name text, amount numeric, currency text, project_name text, purchase_id uuid, rank integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if public.payment_request_off_reason(p_org) is not null then return; end if;                                                              -- mut:pr_wait_off
  -- payment_list: a list that was sent to the caller
  if p_role in ('Executive', 'Admin') then                                                                                                 -- mut:pr_wait_list
    return query
    select 'payment_list'::text, pl.id, null::uuid, pl.title::text, pl.sent_at, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null)
      from public.payment_lists pl
     where pl.org_id = p_org and pl.status = 'sent' and pl.decider_id = p_uid;
  end if;
  if not exists (select 1 from public.payment_request_steps s where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)) then return; end if;
  -- payment_request: one row for each request, also when the caller holds two of its steps. The step names its holders, and each of them must still be
  -- one. purchase_id is the purchase that the project step or the fast track step decides together with the request.
  return query
  with held as materialized (
    select s.request_id, min(s.opened_at) filter (where (select auth.uid()) = any (public._was_3373_step(s.request_id, s.step))) as opened_at,      -- mut:pr_wait_decide
           bool_or(s.step in ('project', 'fast_track')) as with_purchase                                                                   -- mut:pr_one_row_step
      from public.payment_request_steps s
     where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)                                                         -- mut:pr_wait_holder
       and s.request_id in (select r.id from public.payment_requests r where r.org_id = p_org and r.status = 'waiting')                     -- mut:pr_wait_status
     group by s.request_id)
  select 'payment_request'::text, q.id, q.project_id, concat_ws(' · ', q.number, q.description)::text, h.opened_at, pf.full_name,
         case when q.id in (select public.payment_request_priced())                                                                        -- mut:pr_wait_amount
              then q.amount + case when q.tax_treatment = 'exclusive' then coalesce(q.tax_amount, 0) else 0 end end,
         q.currency, pj.name,
         case when h.with_purchase and public.payment_request_approves_purchase(q.purchase_made_by_request, p.total_value, q.amount) then q.procurement_id end,   -- mut:pr_one_row_approves
         public.payment_request_rank(q.status, q.handling)
    from held h
    join public.payment_requests q on q.id = h.request_id
    left join public.profiles pf on pf.id = q.requester_id
    left join public.projects pj on pj.id = q.project_id
    left join public.procurements p on p.id = q.procurement_id
   where h.opened_at is not null;
end $function$;

-- Project one has an Active budget for Materials of 5,000. Project two has approvers and no budget. Project three has neither. Project four has no manager and only
-- an approver who is not active, so its step falls to the Admins. One purchase has no project.
set local session_replication_role = replica;
insert into projects (id, org_id, name, code, status, project_manager_id, deputy_manager_id, currency, pmo_project_number) values
  (pg_temp.i('prj3'), pg_temp.i('org'), 'Project Three', 'PR3373-3', 'Ongoing Project', pg_temp.i('pm2'), pg_temp.i('pm'), 'IDR', 'PR3373-3'),
  (pg_temp.i('prj4'), pg_temp.i('org'), 'Project Four', 'PR3373-4', 'Ongoing Project', null, null, 'IDR', 'PR3373-4');
insert into budget_versions (id, org_id, project_id, version, status, currency, name, activated_at) values (pg_temp.i('bv'), pg_temp.i('org'), pg_temp.i('prj'), 1, 'Active', 'IDR', 'Budget', now() - interval '9 days');
insert into budget_line_items (id, org_id, budget_version_id, category, description, budgeted_amount) values (pg_temp.i('bl'), pg_temp.i('org'), pg_temp.i('bv'), 'Materials', 'Materials', 5000);
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.i('org'), pg_temp.i('prj2'), pg_temp.i('f1')), (pg_temp.i('org'), pg_temp.i('prj2'), pg_temp.i('fx')), (pg_temp.i('org'), pg_temp.i('prj4'), pg_temp.i('fx'));
update profiles set built_in_role = 'operational_manager' where id = pg_temp.i('pm2');
set local session_replication_role = origin;
-- Each state of a purchase with each project, and small and large amounts, so the route names the project, the seniors, the Admins or everybody.
create temp table made as
select row_number() over ()::int as n, st, pr, am, req from unnest(array['Draft', 'Requested', 'Approved', 'Ordered']) st, unnest(array['prj', 'prj2', 'prj3', 'prj4', null]) pr,
       unnest(array[500, 90000]) am, unnest(array['en', 'pm', 'f1']) req;
do $$ declare m record; begin
  for m in select * from made loop
    perform pg_temp.purchase('q' || m.n, jsonb_build_object('status', m.st, 'project', m.pr, 'total', m.am, 'by', m.req));
    perform pg_temp.request('h' || m.n, 'q' || m.n, jsonb_build_object('by', m.req, 'amount', 100 + m.n));
  end loop; end $$;
set local session_replication_role = replica;
-- Every request gets every step in the waiting state, and every person of the organisation as a holder on paper. The functions say who still is one.
delete from payment_request_steps where org_id = pg_temp.i('org');
insert into payment_request_steps (id, org_id, request_id, round, step, status, holder_ids, opened_at)
select pg_temp.i('s' || m.n || s), pg_temp.i('org'), pg_temp.i('h' || m.n), 1, s, 'waiting', (select array_agg(id) from profiles where org_id = pg_temp.i('org')), now() - m.n * interval '1 hour' - length(s) * interval '1 minute'
  from made m, unnest(array['project', 'documents', 'tax', 'finance', 'fast_track']) s;
set local session_replication_role = origin;

create function pg_temp.compare() returns table (k text, steps bigint, differ bigint, rows_now bigint, rows_differ bigint) language plpgsql as $$
begin
  for k in select p.k from person p where p.status = 'active' order by 1 loop
    perform pg_temp.act(k);
    select count(*), count(*) filter (where h.holder_ids is distinct from public._was_3373_step(s.request_id, s.step) or h.holder_ids is distinct from public.payment_request_step_holders(s.request_id, s.step))
      into steps, differ from payment_request_steps s left join public.payment_request_step_holders_many((select array_agg(request_id order by id) from payment_request_steps), (select array_agg(step order by id) from payment_request_steps)) h
        on h.request_id = s.request_id and h.step = s.step where auth.uid() is not null and k not in ('fu');   -- a light account decides nothing
    with a as (select to_jsonb(w) j from public.payment_request_waiting_decisions(public.auth_org_id(), auth.uid(), public.auth_role()) w where k <> 'fu'),
         b as (select to_jsonb(w) j from public._was_3373_waiting(public.auth_org_id(), auth.uid(), public.auth_role()) w where k <> 'fu')
    select (select count(*) from a), (select count(*) from ((select * from a except all select * from b) union all (select * from b except all select * from a)) d) into rows_now, rows_differ;
    return next;
  end loop;
end $$;
create temp table seen as select * from pg_temp.compare();
select is((select string_agg(k || ' ' || differ, ', ') from seen where differ > 0), null, 'each step has the holders of the earlier body, for every caller, in the set and alone');
select is((select string_agg(k || ' ' || rows_differ, ', ') from seen where rows_differ > 0), null, 'the waiting rows are those of the earlier body, for every caller');
select is((select steps from seen where k = 'ex'), 600::bigint, 'the comparison has 600 steps');
select ok((select bool_and(rows_now > 0) from seen where k in ('ad', 'ex', 'pm', 'pm2', 'f1', 'f2')) and (select sum(rows_now) from seen where k in ('oa', 'of', 'oe', 'en', 'pa')) = 0,
  'the office roles of this organisation have rows, and the other organisation and the people who hold no step have none');
select is(public.payment_request_step_holders(pg_temp.i('nobody'), 'project') || public.payment_request_project_holders(pg_temp.i('nobody')), '{}'::uuid[], 'an unknown request has no holder');

-- The work of one waiting list, counted in calls. Before 3373 each of the 600 steps asked for its people and for the figures of its project.
set local track_functions = 'all';
create function pg_temp.calls(f text) returns bigint language sql as $$ select coalesce(sum(pg_stat_get_xact_function_calls(oid)), 0)::bigint from pg_proc where pronamespace = 'public'::regnamespace and proname = f $$;
create temp table before as select f, pg_temp.calls(f) as n from unnest(array['payment_request_person_may_hold', 'spend_approval_project_figures', 'payment_request_step_team']) f;
select pg_temp.act('ex');
do $$ begin perform count(*) from public.payment_request_waiting_decisions(public.auth_org_id(), auth.uid(), public.auth_role()); end $$;
select is(pg_temp.calls('spend_approval_project_figures') - (select n from before where f = 'spend_approval_project_figures'), 1::bigint, 'the figures of all projects are read once');
select cmp_ok(pg_temp.calls('payment_request_person_may_hold') - (select n from before where f = 'payment_request_person_may_hold'), '<', 40::bigint, 'each person is checked a few times, not once for each step');
select pg_temp.act(null);
select ok((select count(*) = 4 and bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p where p.oid in
    ('public.payment_request_step_holders(uuid,text)'::regprocedure, 'public.payment_request_project_holders(uuid)'::regprocedure,
     'public.payment_request_step_holders_many(uuid[],text[])'::regprocedure, 'public.payment_request_project_holders_many(uuid[])'::regprocedure)), 'the four functions have one security mode and search path');
select is((select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['public.payment_request_step_holders(uuid,text)', 'public.payment_request_project_holders(uuid)',
    'public.payment_request_step_holders_many(uuid[],text[])', 'public.payment_request_project_holders_many(uuid[])', 'public.payment_request_waiting_decisions(uuid,uuid,user_role)']) f where has_function_privilege(r, f, 'execute')), 0::bigint,
  'no client role may call them');
select * from finish();
rollback;
