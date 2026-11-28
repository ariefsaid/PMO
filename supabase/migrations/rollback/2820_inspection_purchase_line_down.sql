-- Reverses 2820: tpi_raise_purchase as in 2045 (the Draft is created with no line).

CREATE OR REPLACE FUNCTION public.tpi_raise_purchase(p_id uuid, p_procurement_id uuid DEFAULT NULL::uuid, p_title text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v public.third_party_inspections; v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id();
  v_case public.procurements; v_pid uuid; r record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member(); -- also inside tpi_load_for_update; named here so the standing AC-AMG-001 sweep sees the gate
  v := public.tpi_load_for_update(p_id);
  if public.auth_role() not in ('Admin','Project Manager','Finance')
     and not (p_procurement_id is null and public.actor_holds_job_role('quality_inspector')) then          -- mut:rr_qi_raise
    raise exception 'you cannot raise the purchase of an inspection' using errcode = '42501';
  end if;
  if v.status <> 'requested' then
    raise exception 'TPI_STEP: the purchase can be raised only while the inspection is requested' using errcode = '23514';
  end if;

  if p_procurement_id is null then
    -- A Draft case on the inspection's project with its vendor; the caller is the requester (procurement's own SoD then applies).
    v_pid := gen_random_uuid();
    perform public.create_procurement_with_items(v_pid,
      jsonb_strip_nulls(jsonb_build_object('title', coalesce(nullif(btrim(p_title), ''), 'Inspection: ' || v.title),
                                           'project_id', v.project_id, 'vendor_id', v.vendor_id)),
      '[]'::jsonb);
  else
    select * into v_case from public.procurements p where p.id = p_procurement_id and p.org_id = v_org for update;
    if not found or v_case.project_id is distinct from v.project_id then
      raise exception 'TPI_LINK_SCOPE: the purchase is not on this inspection''s project' using errcode = '23514';
    end if;
    if exists (select 1 from public.third_party_inspections o where o.procurement_id = p_procurement_id and o.id <> p_id) then
      raise exception 'TPI_LINK_HELD: another inspection already holds this purchase' using errcode = '23514';
    end if;
    if exists (select 1 from (
          select work_order_id from public.purchase_requests    where procurement_id = p_procurement_id
          union all select work_order_id from public.purchase_orders      where procurement_id = p_procurement_id
          union all select work_order_id from public.procurement_receipts where procurement_id = p_procurement_id
          union all select work_order_id from public.procurement_invoices where procurement_id = p_procurement_id) x
        where x.work_order_id is not null and x.work_order_id <> v.work_order_id) then
      raise exception 'TPI_LINK_WO: records of this purchase name another work order' using errcode = '23514';
    end if;
    v_pid := p_procurement_id;
  end if;

  begin
    update public.third_party_inspections set status = 'purchase_raised', procurement_id = v_pid,
           purchase_raised_at = now(), purchase_raised_by = v_uid, updated_at = now() where id = p_id;
  exception when unique_violation then
    raise exception 'TPI_LINK_HELD: another inspection already holds this purchase' using errcode = '23514';
  end;

  if p_procurement_id is not null then
    -- attribute the case's existing records, keeping each record's own discipline (set_cost_attribution sets both columns)
    for r in
      select 'purchase_request'::text as source, id, discipline_id from public.purchase_requests
        where procurement_id = v_pid and work_order_id is null
      union all select 'purchase_order', id, discipline_id from public.purchase_orders
        where procurement_id = v_pid and work_order_id is null
      union all select 'goods_receipt', id, discipline_id from public.procurement_receipts
        where procurement_id = v_pid and work_order_id is null
      union all select 'vendor_bill', id, discipline_id from public.procurement_invoices
        where procurement_id = v_pid and work_order_id is null and voided_at is null and erp_cancelled_at is null
    loop
      perform public.set_cost_attribution(r.source, array[r.id], v.work_order_id, r.discipline_id);
    end loop;
  end if;

  perform public.log_audit('third_party_inspection.raise_purchase', v.org_id, v_uid, p_id,
    jsonb_build_object('procurement_id', v_pid, 'linked_existing', p_procurement_id is not null));
  return v_pid;
end $function$
;
