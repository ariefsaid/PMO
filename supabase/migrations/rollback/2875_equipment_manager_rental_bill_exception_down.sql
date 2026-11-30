-- Rollback of 2875: restores the Admin/Finance-only body (1018 + 1530 + 2690).
CREATE OR REPLACE FUNCTION public.approve_bill_match_exception(p_invoice_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_reason text := nullif(btrim(p_reason), '');
        v_inv public.procurement_invoices; v_proc public.procurements; v_match jsonb; v_capturer uuid; v_recorder uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Finance') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) > 1000 then
    raise exception 'an exception needs a reason of 1 to 1000 characters' using errcode = '22023';
  end if;
  select * into v_inv from public.procurement_invoices where id = p_invoice_id and org_id = v_org;
  if not found then raise exception 'invoice not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v_inv.procurement_id and org_id = v_org for update;
  perform public.assert_feature_on(v_org, 'procurement');
  v_match := public.bill_match_evaluate(v_inv.id);
  if v_match->>'status' = 'exception_approved' then
    raise exception 'an exception was already approved for this bill' using errcode = '23505';
  end if;
  if v_match->>'status' is distinct from 'held' then
    raise exception 'this bill is not held by the three-way match' using errcode = 'MH002';
  end if;
  select e.actor_id into v_capturer from public.audit_events e
   where e.org_id = v_org and e.entity_id = v_inv.id and e.action = 'procurement_invoice.create'
   order by e.created_at limit 1;
  if v_capturer is null then
    raise exception 'the author of this bill is not recorded; its exception cannot be approved'
      using errcode = '42501', detail = 'three-way-match-author-unknown';
  end if;
  select recorded_by into v_recorder from public.procurement_bill_matches where invoice_id = v_inv.id;
  if v_uid = v_capturer or v_uid = v_recorder then
    raise exception 'separation of duties: the person who recorded this bill or its lines cannot approve its exception'
      using errcode = '42501', detail = 'three-way-match-own-bill';
  end if;
  insert into public.bill_match_exceptions (invoice_id, org_id, approved_by, reason, match)
  values (v_inv.id, v_org, v_uid, v_reason, v_match);
  perform public.log_audit('procurement_invoice.match_exception', v_org, v_uid, v_inv.id, jsonb_build_object(
    'procurement_id', v_proc.id, 'vi_number', v_inv.vi_number, 'reason', v_reason,
    'captured_by', v_capturer, 'lines_recorded_by', v_recorder, 'reasons', v_match->'reasons'));
  return public.bill_match_evaluate(v_inv.id);
end $function$

;
revoke all on function public.approve_bill_match_exception(uuid, text) from public, anon, authenticated;
grant execute on function public.approve_bill_match_exception(uuid, text) to authenticated;
