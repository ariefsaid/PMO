-- The waiting list asks once for the whole set who holds the waiting steps of the payment requests.
-- my_waiting_decisions asked payment_request_decider for each waiting step of the caller. Each answer worked out the full list of holders: the people of
-- the step with the check of each person, and for a project step the budget figures of the project. A Finance member with 1,520 waiting steps paid for
-- it 1,520 times, in the home list, in the waiting count and on the Approvals page.
-- The rule of the holders now lives in two functions that take a set of requests. They check each person once, read the figures of all projects at once and
-- find the people of a step once. payment_request_step_holders and payment_request_project_holders ask the same functions for one request, so there is one rule.
-- Same holders, same rows, same rights. No client role may call the new functions.
-- Proof: supabase/tests/3373_payment_request_holders_at_once.test.sql. Rollback: rollback/3373_payment_request_holders_at_once_down.sql.
-- drops: payment_request_project_holders(uuid) | "declare r record; p record; v_route record; v_ids uuid[] := '{}'; v_net numeric;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "begin" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "select x.org_id, x.requester_id, x.procurement_id, x.amount, x.tax_treatment, x.tax_amount, x.currency into r from public.payment_requests x where x.id = p_request_id;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "select x.id, x.org_id, x.project_id, x.status, x.budget_category, x.currency, x.requested_by_id, x.approved_by_id into p from public.procurements x where x.id = r.procurement_id and x.org_id = r.org_id;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "if p.id is null then return '{}'; end if;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "if p.status in ('Draft', 'Requested') then" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "select * into v_route from public.spend_approval_route(p.org_id, p.project_id, p.budget_category, public.procurement_request_amount(p.id), p.currency," | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "p.requested_by_id, p_procurement => p.id);" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_ids := coalesce(v_route.approver_ids, '{}');" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "if v_route.route = 'flat' and cardinality(v_ids) = 0 then" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_ids := array(select x.id from public.profiles x where x.org_id = p.org_id and x.role in ('Project Manager', 'Finance', 'Executive'));" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "end if;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "else" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_net := public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount);" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_ids := coalesce(public.purchase_default_approver_ids(p.org_id, p.project_id, p.id, r.requester_id), '{}')" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "|| array(select a.profile_id from public.spend_approvers_for_amount(p.org_id, p.project_id, v_net, r.currency) a)" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "|| array_remove(array[p.approved_by_id, (select j.project_manager_id from public.projects j where j.id = p.project_id)], null);" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "end if;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_ids := array(select x.id from public.profiles x" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "where x.id = any (v_ids) and x.org_id = r.org_id and x.id is distinct from r.requester_id and x.id is distinct from" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "case when p.status in ('Draft', 'Requested') then p.requested_by_id end" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "and public.holds_spend_approval_authority(x.role) and public.payment_request_person_may_hold(x.id)" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "and (p.project_id is not null or x.built_in_role is distinct from 'operational_manager')" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "order by x.id);" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "if cardinality(v_ids) = 0 and p.status in ('Draft', 'Requested') then" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "v_ids := array(select x.id from public.profiles x where x.org_id = r.org_id and x.role = 'Admin' and x.id is distinct from r.requester_id" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "and x.id is distinct from p.requested_by_id and public.payment_request_person_may_hold(x.id) order by x.id);" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "end if;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "return v_ids;" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_project_holders(uuid) | "end" | the rule moved to payment_request_project_holders_many, which this function asks for one request
-- drops: payment_request_step_holders(uuid,text) | "declare r record; v uuid[];" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "begin" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "select x.org_id, x.requester_id, x.project_id into r from public.payment_requests x where id = p_request_id;" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "v := case p_step" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "when 'project' then public.payment_request_project_holders(p_request_id)" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "when 'fast_track' then public.payment_request_step_team(r.org_id, 'finance')" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "|| coalesce((select array_agg(p.id) from public.profiles p where p.org_id = r.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "else public.payment_request_step_team(r.org_id, p_step) end;" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "return coalesce((select array_agg(distinct u order by u) from unnest(v) u where u is distinct from r.requester_id" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "and (r.project_id is not null" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}');" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_step_holders(uuid,text) | "end" | the rule moved to payment_request_step_holders_many, which this function asks for one step
-- drops: payment_request_waiting_decisions(uuid,uuid,user_role) | "if not exists (select 1 from public.payment_request_steps s where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)) then return; end if;" | the steps of the caller are read once, and the set function says which of them the caller still holds
-- drops: payment_request_waiting_decisions(uuid,uuid,user_role) | "with held as materialized (" | the steps of the caller are read once, and the set function says which of them the caller still holds
-- drops: payment_request_waiting_decisions(uuid,uuid,user_role) | "select s.request_id, min(s.opened_at) filter (where public.payment_request_decider(s.request_id, s.step) = 'holder') as opened_at," | the steps of the caller are read once, and the set function says which of them the caller still holds
-- drops: payment_request_waiting_decisions(uuid,uuid,user_role) | "and s.request_id in (select r.id from public.payment_requests r where r.org_id = p_org and r.status = 'waiting')" | the steps of the caller are read once, and the set function says which of them the caller still holds

-- The project step: the people whom the spend route of the purchase names, or the approvers of a purchase that is decided already.
create function public.payment_request_project_holders_many(p_request_ids uuid[])
 returns table (request_id uuid, holder_ids uuid[])
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_projects uuid[] := '{}'; v_figures jsonb; v_lines jsonb;   -- project -> its figures; project and category -> the figures of the budget line
begin
  if coalesce(cardinality(p_request_ids), 0) = 0 then return; end if;
  -- The figures of all projects are read at once, for the purchases that spend_approval_route would read them for. Its route names them only against an Active budget.
  if public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) then
    v_projects := array(select distinct p.project_id from public.payment_requests x join public.procurements p on p.id = x.procurement_id and p.org_id = x.org_id
                         where x.id = any (p_request_ids) and p.status in ('Draft', 'Requested') and p.project_id is not null and p.budget_category is not null
                           and exists (select 1 from public.budget_versions v where v.org_id = p.org_id and v.project_id = p.project_id and v.status = 'Active')
                           and public.procurement_request_amount(p.id) >= 0);
  end if;
  if cardinality(v_projects) > 0 then
    v_figures := (select jsonb_object_agg(f.project_id, f.figures) from public.spend_approval_project_figures(v_projects) f);
    v_lines := (select jsonb_object_agg(l.project_id || ' ' || l.category, l.figures) from public.spend_approval_line_figures(v_projects) l);
  end if;
  return query
  with q as materialized (
    select x.id, x.org_id, x.requester_id, x.amount, x.tax_treatment, x.tax_amount, x.currency, p.id as purchase_id, p.org_id as purchase_org, p.project_id,
           p.status in ('Draft', 'Requested') as undecided, p.budget_category, p.currency as purchase_currency, p.requested_by_id, p.approved_by_id
      from public.payment_requests x join public.procurements p on p.id = x.procurement_id and p.org_id = x.org_id
     where x.id = any (p_request_ids)
  ), named as materialized (
    select q.*, case
        when not q.undecided then coalesce(public.purchase_default_approver_ids(q.purchase_org, q.project_id, q.purchase_id, q.requester_id), '{}')
          || array(select a.profile_id from public.spend_approvers_for_amount(q.purchase_org, q.project_id,
                     public.payment_request_net(q.amount, q.tax_treatment, q.tax_amount), q.currency) a)
          || array_remove(array[q.approved_by_id, (select j.project_manager_id from public.projects j where j.id = q.project_id)], null)
        when v.route = 'flat' and cardinality(coalesce(v.approver_ids, '{}')) = 0
          then array(select x.id from public.profiles x where x.org_id = q.purchase_org and x.role in ('Project Manager', 'Finance', 'Executive'))
        else coalesce(v.approver_ids, '{}') end as ids
      from q
      left join lateral (select public.procurement_request_amount(q.purchase_id) as amount where q.undecided) m on true
      left join lateral (select r.route, r.approver_ids from public.spend_approval_route_from_figures(q.purchase_org, q.project_id, q.budget_category, m.amount,
                           q.purchase_currency, q.requested_by_id, null, null,
                           case when q.project_id = any (v_projects) and q.budget_category is not null and m.amount >= 0
                                then coalesce(v_figures -> q.project_id::text, '{}')
                                  || coalesce(v_lines -> (q.project_id || ' ' || q.budget_category), '{"other_used":0,"foreign":false}')
                                else '{}' end, q.purchase_id) r where q.undecided) v on true
  ), person as materialized (                                                                                 -- each person is checked once for the whole set
    select x.id, x.org_id, x.built_in_role from public.profiles x
     where x.id in (select unnest(n.ids) from named n)
       and public.holds_spend_approval_authority(x.role) and public.payment_request_person_may_hold(x.id)                               -- mut:holder_active
  ), admin as materialized (                                                                                  -- read only when a request needs it
    select x.id, x.org_id from public.profiles x
     where x.role = 'Admin' and x.org_id in (select n.org_id from named n) and public.payment_request_person_may_hold(x.id)
  ), picked as materialized (
    select n.*, array(select x.id from person x
                       where x.id = any (n.ids) and x.org_id = n.org_id and x.id is distinct from n.requester_id and x.id is distinct from
                             case when n.undecided then n.requested_by_id end                                                          -- mut:holder_not_requester
                         and (n.project_id is not null or x.built_in_role is distinct from 'operational_manager')                      -- mut:holder_overhead
                       order by x.id) as chosen
      from named n)
  select k.id, case when cardinality(k.chosen) = 0 and k.undecided
                    then array(select x.id from admin x where x.org_id = k.org_id and x.id is distinct from k.requester_id
                                  and x.id is distinct from k.requested_by_id order by x.id)
                    else k.chosen end
    from picked k;
end $$;

create or replace function public.payment_request_project_holders(p_request_id uuid) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select h.holder_ids from public.payment_request_project_holders_many(array[p_request_id]) h), '{}')
$$;

-- Every step: the people who hold it now, less the requester. One row for each pair of a request and a step.
create function public.payment_request_step_holders_many(p_request_ids uuid[], p_steps text[])
 returns table (request_id uuid, step text, holder_ids uuid[])
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with w as materialized (
    select distinct x.id, u.step, x.org_id, x.requester_id, x.project_id
      from unnest(p_request_ids, p_steps) u(id, step) join public.payment_requests x on x.id = u.id
  ), team as materialized (                                                                                   -- the people of a step are the same for every request
    select t.org_id, t.step, case t.step
        when 'fast_track' then public.payment_request_step_team(t.org_id, 'finance')
          || coalesce((select array_agg(p.id) from public.profiles p where p.org_id = t.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')
        else public.payment_request_step_team(t.org_id, t.step) end as ids
      from (select distinct w.org_id, w.step from w where w.step is distinct from 'project') t
  ), project as materialized (
    select h.request_id, h.holder_ids from public.payment_request_project_holders_many(array(select w.id from w where w.step = 'project')) h
  ), base as (
    select w.*, t.ids from w join team t on t.org_id = w.org_id and t.step is not distinct from w.step
    union all
    select w.*, h.holder_ids from w join project h on h.request_id = w.id where w.step = 'project')
  select b.id, b.step, coalesce((select array_agg(distinct u order by u) from unnest(b.ids) u where u is distinct from b.requester_id    -- mut:pr_holder_requester
                      and (b.project_id is not null                                                                                     -- mut:pr_holder_overhead
                           or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}')
    from base b;
end $$;

create or replace function public.payment_request_step_holders(p_request_id uuid, p_step text) returns uuid[]
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select h.holder_ids from public.payment_request_step_holders_many(array[p_request_id], array[p_step]) h), '{}')
$$;

create or replace function public.payment_request_waiting_decisions(p_org uuid, p_uid uuid, p_role user_role)
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz,
                 requester_name text, amount numeric, currency text, project_name text, purchase_id uuid, rank integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_requests uuid[]; v_steps text[]; v_opened timestamptz[];   -- the waiting steps that name the caller
begin
  if public.payment_request_off_reason(p_org) is not null then return; end if;                                                              -- mut:pr_wait_off
  -- payment_list: a list that was sent to the caller
  if p_role in ('Executive', 'Admin') then                                                                                                 -- mut:pr_wait_list
    return query
    select 'payment_list'::text, pl.id, null::uuid, pl.title::text, pl.sent_at, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null)
      from public.payment_lists pl
     where pl.org_id = p_org and pl.status = 'sent' and pl.decider_id = p_uid;
  end if;
  select array_agg(s.request_id), array_agg(s.step), array_agg(s.opened_at) into v_requests, v_steps, v_opened
    from public.payment_request_steps s
   where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)                                                           -- mut:pr_wait_holder
     and s.request_id in (select r.id from public.payment_requests r where r.org_id = p_org and r.status = 'waiting');                      -- mut:pr_wait_status
  if v_requests is null then return; end if;
  -- payment_request: one row for each request, also when the caller holds two of its steps. The step names its holders, and each of them must still be
  -- one. purchase_id is the purchase that the project step or the fast track step decides together with the request.
  return query
  with still as materialized (                                                                                -- payment_request_decider for the whole set at once
    select h.request_id, h.step from public.payment_request_step_holders_many(v_requests, v_steps) h where p_uid = any (h.holder_ids)
  ), held as materialized (
    select s.request_id, min(s.opened_at) filter (where (s.request_id, s.step) in (select t.request_id, t.step from still t)) as opened_at,  -- mut:pr_wait_decide
           bool_or(s.step in ('project', 'fast_track')) as with_purchase                                                                   -- mut:pr_one_row_step
      from unnest(v_requests, v_steps, v_opened) s(request_id, step, opened_at)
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
end $$;

revoke all on function public.payment_request_project_holders_many(uuid[]), public.payment_request_step_holders_many(uuid[], text[]) from public, anon, authenticated, service_role;
