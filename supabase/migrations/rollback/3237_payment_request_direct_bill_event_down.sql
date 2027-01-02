-- Rollback of 3237: no event is written any more. The function stays as an empty one, because 3236 calls it; the rollback of 3236 drops it.
create or replace function public.payment_request_direct_bill_event(p_request_id uuid, p_procurement_id uuid) returns void
  language sql volatile set search_path = public, pg_temp as $$ select $$;
