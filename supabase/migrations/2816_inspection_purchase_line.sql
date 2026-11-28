-- 2816: a purchase raised from an inspection carries the inspection's test as its one line (#3095), so the Buyer who quotes and
-- orders it finds what to buy. Only the empty line list of tpi_raise_purchase changes; the rest is restated from 2045 unchanged.
-- drops: tpi_raise_purchase(uuid,uuid,text) | "'[]'::jsonb);" | the empty line list passed to create_procurement_with_items is replaced by the inspection's one line
-- Proven by supabase/tests/1182_third_party_inspection_purchase.test.sql. Rollback: rollback/2816_inspection_purchase_line_down.sql

CREATE OR REPLACE FUNCTION public.tpi_raise_purchase(p_id uuid, p_procurement_id uuid DEFAULT NULL::uuid, p_title text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 set search_path = public, pg_temp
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
      -- the test itself is the purchase's one line (#3095): the Buyer finds what to quote and order. Price stays 0: the estimate
      -- is a planning figure and is never copied (FR-TPI-006); a quote or the approved amount sets the price.
      jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', gen_random_uuid(), 'name', left(v.title, 200),
        'description', nullif(btrim(v.test_kind), ''), 'quantity', 1, 'rate', 0))));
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
