-- 3140_purchase_bill_matches.sql — #3065: the ledger reads the three-way matches of a whole purchase in one request.
-- One new read. It answers {"<bill id>": <what get_bill_match answers for that bill>} for every bill on the purchase.
-- get_bill_match itself is called for each bill (newest definition: 2823_vendor_bill_job_roles.sql), so the match rule and the right
-- to read stay in one place. No existing function, policy or grant changes.
-- The same checks also run once on the purchase, in the same order and with the same codes. A purchase without a bill would otherwise
-- answer an empty list to a person who may not read it, and so tell that person that it has no bill.
-- Proven by supabase/tests/3140_purchase_bill_matches.test.sql.
-- Rollback: supabase/migrations/rollback/3140_purchase_bill_matches_down.sql.
create function public.get_purchase_bill_matches(p_procurement_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Executive','Project Manager','Finance')
     and not (public.actor_shown_prices() and public.actor_bill_purchase_scope(p_procurement_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.procurements where id = p_procurement_id and org_id = (select public.auth_org_id()))
     or not public.project_money_in_scope((select project_id from public.procurements where id = p_procurement_id)) then
    raise exception 'purchase not found' using errcode = 'P0002';
  end if;
  return (select coalesce(jsonb_object_agg(i.id, public.get_bill_match(i.id)), '{}'::jsonb)
            from public.procurement_invoices i where i.procurement_id = p_procurement_id);
end $$;
revoke all on function public.get_purchase_bill_matches(uuid) from public, anon, authenticated;
grant execute on function public.get_purchase_bill_matches(uuid) to authenticated;
