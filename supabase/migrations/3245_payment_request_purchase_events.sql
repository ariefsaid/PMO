-- Payment requests, second story: the approval of a purchase reaches the request that made it.
-- The project step of that request is done, and the next steps open. Nothing is done when the requester approved the purchase.
-- payment_request_on_purchase_closed (3235) acts on a rejected and on a cancelled purchase.
-- The request functions change the purchase themselves with pmo.payment_request_internal set, and then the trigger does nothing.
-- It acts only on a request that is still open, so a repeated event changes nothing.
-- New internal part, no client role may call it: payment_request_purchase_event.
-- Test: supabase/tests/3245_payment_request_purchase_events.test.sql. Rollback: rollback/3245_payment_request_purchase_events_down.sql.

create function public.payment_request_purchase_event() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; v_step uuid;
begin
  if coalesce(current_setting('pmo.payment_request_internal', true), '') = 'on' then return null; end if;                                   -- mut:pr_event_internal
  for r in select * from public.payment_requests x where x.procurement_id = new.id and x.status = 'waiting' and x.purchase_made_by_request order by x.id for update loop   -- mut:pr_event_own
    select s.id into v_step from public.payment_request_current_steps(r.id) s where s.step = 'project' and s.status = 'waiting';
    continue when v_step is null or new.approved_by_id is null or new.approved_by_id is not distinct from r.requester_id;                  -- mut:pr_event_requester
    update public.payment_request_steps set status = 'done', decided_by = new.approved_by_id, decided_at = clock_timestamp(), comment = left(new.approval_notes, 1000),
           facts_hash = public.payment_request_step_facts(r.id, 'project') where id = v_step;
    perform public.payment_request_log(r.id, 'step_approved', left(new.approval_notes, 1000), jsonb_build_object('step', 'project', 'source', 'purchase'));
    perform public.payment_request_open_next(r.id, true);
    perform public.payment_request_refresh_readers(r.id);
  end loop;
  return null;
end $$;
revoke all on function public.payment_request_purchase_event() from public, anon, authenticated, service_role;
create trigger payment_request_purchase_event after update of status on public.procurements
  for each row when (old.status is distinct from new.status and new.status = 'Approved')
  execute function public.payment_request_purchase_event();
