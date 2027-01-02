-- Payment requests: the history of a request tells that its supplier invoice was recorded as a direct bill.
-- payment_request_assert_no_duplicate_invoice (3236) calls this for a draft, rejected or cancelled request when the predicate answers allow_event.
-- The event has the kind direct_bill_recorded, the person who recorded the bill and the id of the purchase. A bill that is refused later in the same
-- transaction leaves no event.
-- Test: supabase/tests/3237_payment_request_direct_bill_event.test.sql. Rollback: rollback/3237_payment_request_direct_bill_event_down.sql.

create function public.payment_request_direct_bill_event(p_request_id uuid, p_procurement_id uuid) returns void
  language sql volatile set search_path = public, pg_temp as $$
  insert into public.payment_request_events (org_id, request_id, kind, actor_id, data)
  select r.org_id, r.id, 'direct_bill_recorded', auth.uid(), jsonb_build_object('procurement_id', p_procurement_id) from public.payment_requests r where r.id = p_request_id   -- mut:direct_event
$$;
revoke all on function public.payment_request_direct_bill_event(uuid, uuid) from public, anon, authenticated, service_role;
