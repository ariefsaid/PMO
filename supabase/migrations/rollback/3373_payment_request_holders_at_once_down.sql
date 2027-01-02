-- Restores the holders of 3235 and 3240 and the waiting rows of 3244, which ask for each request apart.
CREATE OR REPLACE FUNCTION public.payment_request_waiting_decisions(p_org uuid, p_uid uuid, p_role user_role)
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
    select s.request_id, min(s.opened_at) filter (where public.payment_request_decider(s.request_id, s.step) = 'holder') as opened_at,      -- mut:pr_wait_decide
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

CREATE OR REPLACE FUNCTION public.payment_request_step_holders(p_request_id uuid, p_step text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; v uuid[];
begin
  select x.org_id, x.requester_id, x.project_id into r from public.payment_requests x where id = p_request_id;
  v := case p_step
    when 'project' then public.payment_request_project_holders(p_request_id)
    when 'fast_track' then public.payment_request_step_team(r.org_id, 'finance')
      || coalesce((select array_agg(p.id) from public.profiles p where p.org_id = r.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')
    else public.payment_request_step_team(r.org_id, p_step) end;
  return coalesce((select array_agg(distinct u order by u) from unnest(v) u where u is distinct from r.requester_id                         -- mut:pr_holder_requester
                      and (r.project_id is not null                                                                                         -- mut:pr_holder_overhead
                           or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}');
end $function$;

CREATE OR REPLACE FUNCTION public.payment_request_project_holders(p_request_id uuid)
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

drop function public.payment_request_step_holders_many(uuid[], text[]);
drop function public.payment_request_project_holders_many(uuid[]);
