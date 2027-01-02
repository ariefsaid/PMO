-- Restores the waiting rows of 3244, which ask for each request apart, and drops the two set functions.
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

drop function public.payment_request_step_holders_many(uuid[], text[]);
drop function public.payment_request_project_holders_many(uuid[]);
