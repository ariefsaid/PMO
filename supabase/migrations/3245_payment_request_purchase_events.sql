-- Payment requests, second story: a decision on the purchase reaches its requests.
-- Approved: the project step of a request that made this purchase is done, and the next steps open. Nothing is done when the requester approved it.
-- Rejected: a request that made this purchase and waits is rejected. A returned request stays with its requester. Cancelled: every open request on the purchase is cancelled. An approved request stays.
-- The request functions change the purchase themselves with pmo.payment_request_internal set, and then the trigger does nothing.
-- It acts only on a request that is still open, so a repeated event changes nothing.
-- A new project manager on a project holds the waiting project steps of its requests, is told, and reads them. The earlier one leaves.
-- New internal parts, no client role may call them: payment_request_purchase_event, payment_request_manager_event.
-- Test: supabase/tests/3245_payment_request_purchase_events.test.sql. Rollback: rollback/3245_payment_request_purchase_events_down.sql.

create function public.payment_request_purchase_event() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; v_step uuid; v_status text;
begin
  if coalesce(current_setting('pmo.payment_request_internal', true), '') = 'on' then return null; end if;                                   -- mut:pr_event_internal
  for r in select * from public.payment_requests x where x.procurement_id = new.id and x.status in ('waiting', 'returned')                  -- mut:pr_event_open
              and (new.status = 'Cancelled' or x.purchase_made_by_request and (new.status = 'Approved' or x.status = 'waiting')) order by x.id for update loop                                    -- mut:pr_event_own
    if new.status = 'Approved' then
      select s.id into v_step from public.payment_request_current_steps(r.id) s where s.step = 'project' and s.status = 'waiting';
      continue when v_step is null or new.approved_by_id is null or new.approved_by_id is not distinct from r.requester_id;                -- mut:pr_event_requester
      update public.payment_request_steps set status = 'done', decided_by = new.approved_by_id, decided_at = clock_timestamp(), comment = left(new.approval_notes, 1000),
             facts_hash = public.payment_request_step_facts(r.id, 'project') where id = v_step;
      perform public.payment_request_log(r.id, 'step_approved', left(new.approval_notes, 1000), jsonb_build_object('step', 'project', 'source', 'purchase'));
      perform public.payment_request_open_next(r.id, true);
    else
      v_status := case when new.status = 'Rejected' then 'rejected' else 'cancelled' end;
      update public.payment_request_steps set status = 'cancelled' where request_id = r.id and status = 'waiting';
      update public.payment_requests set status = v_status, updated_at = now() where id = r.id;
      perform public.payment_request_log(r.id, v_status, case when new.status = 'Rejected' then left(new.rejection_notes, 1000) end,
        jsonb_build_object('reason', 'purchase_' || v_status));
      perform public.payment_request_notify(r.id, array[r.requester_id],
        case when new.status = 'Rejected' then 'Your payment request was rejected' else 'Your payment request was cancelled' end,
        case when new.status = 'Rejected' then left(new.rejection_notes, 1000) end, 'warning');
    end if;
    perform public.payment_request_refresh_readers(r.id);
  end loop;
  return null;
end $$;
revoke all on function public.payment_request_purchase_event() from public, anon, authenticated, service_role;
create trigger payment_request_purchase_event after update of status on public.procurements
  for each row when (old.status is distinct from new.status and new.status in ('Approved', 'Rejected', 'Cancelled'))
  execute function public.payment_request_purchase_event();

create function public.payment_request_manager_event() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.payment_request_recompute_holders(r.org_id, r.id) from public.payment_requests r
    where r.project_id = new.id and r.status in ('waiting', 'returned') order by r.id;                                                       -- mut:pr_event_manager
  return null;
end $$;
revoke all on function public.payment_request_manager_event() from public, anon, authenticated, service_role;
create trigger payment_request_manager_event after update of project_manager_id on public.projects
  for each row when (old.project_manager_id is distinct from new.project_manager_id)
  execute function public.payment_request_manager_event();
