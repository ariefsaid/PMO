-- 2821_null_safe_permission_checks.sql — the crew tool, purchase-order variation, goods receipt and inspection cancel
-- permission checks give a definite yes or no when the record carries no person (no assignee, requester or creator).
-- Restated from their latest bodies (close_crew_tool_report 2048, request_po_variation 0474, create_procurement_receipt,
-- tpi_cancel): each changes only the one comparison that could be unknown, by wrapping it in coalesce(..., false).
-- drops: close_crew_tool_report(uuid,text) | "if not (public.crew_can_manage() or v_assignee = v_uid) then" | the assignee comparison is wrapped so an unset assignee reads as no
-- drops: request_po_variation(uuid,text,jsonb,text) | "if not (public.auth_role() in ('Admin','Executive','Project Manager','Finance') or v_proc.requested_by_id = auth.uid()) then" | the requester comparison is wrapped so an unset requester reads as no
-- drops: create_procurement_receipt(uuid,procurement_receipt_status,date,text,text,uuid,timestamptz) | "or (auth.uid() is not null and auth.uid() = v_requester))" | the requester comparison is wrapped so an unset requester reads as no
-- drops: tpi_cancel(uuid,text) | "or (v.created_by = v_uid and v.status = 'requested' and v_role = 'Engineer')) then" | the creator comparison is wrapped so an unset creator reads as no
-- Proven by supabase/tests/2821_null_safe_permission_checks.test.sql. Rollback: rollback/2821_null_safe_permission_checks_down.sql

create or replace function public.close_crew_tool_report(p_report uuid, p_resolution text)
 returns void
 language plpgsql security definer set search_path = public, pg_temp
as $function$
declare
  v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
  v_rep public.crew_tool_reports; v_line public.crew_tool_lines; v_assignee uuid;
begin
  perform public.assert_not_light();
  if v_org is null or v_uid is null or not public.is_active_member() then
    raise exception 'active organization required' using errcode = '42501';
  end if;
  if p_resolution not in ('replaced', 'repaired', 'written_off') then
    raise exception 'invalid resolution' using errcode = '22023';
  end if;
  select * into v_rep from public.crew_tool_reports r where r.id = p_report and r.org_id = v_org;
  if v_rep.id is null then raise exception 'tool report not found' using errcode = 'P0002'; end if;
  select * into v_line from public.crew_tool_lines l where l.id = v_rep.line_id for update;
  select * into v_rep from public.crew_tool_reports r where r.id = p_report for update;
  if v_rep.task_id is not null then select t.assignee_id into v_assignee from public.tasks t where t.id = v_rep.task_id; end if;
  -- the reporter closes nothing unless they are also the assignee or a crew manager (AC-CTR-008)
  if not (public.crew_can_manage() or coalesce(v_assignee = v_uid, false)) then
    raise exception 'CTR_NOT_ALLOWED: only the task assignee or a crew manager closes a tool report' using errcode = '42501';
  end if;
  -- nobody writes off a report they made, a crew manager included; replacing or repairing stays open to the reporter (2048)
  if v_rep.reported_by = v_uid and p_resolution = 'written_off' then                                     -- mut:rr_own_writeoff
    raise exception 'CTR_OWN_REPORT: you reported this tool, so someone else writes it off' using errcode = '42501';
  end if;
  if v_rep.status <> 'open' then
    raise exception 'CTR_REPORT_CLOSED: already closed as %', v_rep.resolution using errcode = '23514', detail = v_rep.resolution;
  end if;
  if p_resolution = 'repaired' and v_rep.kind <> 'damaged' then
    raise exception 'CTR_RESOLUTION: only a damaged tool can be repaired' using errcode = '23514';
  end if;

  perform set_config('pmo.crew_tool_rpc', 'on', true);
  update public.crew_tool_reports
     set status = 'closed', resolution = p_resolution, closed_by = v_uid, closed_at = now() where id = v_rep.id;
  if p_resolution = 'written_off' then
    update public.crew_tool_lines set held_qty = held_qty - v_rep.qty where id = v_line.id;
  end if;
  if v_rep.task_id is not null then
    update public.tasks set status = 'Done', completed_at = coalesce(completed_at, now())
     where id = v_rep.task_id and status <> 'Done';
  end if;
  perform public.log_audit('crew_tool.close', v_org, v_uid, v_rep.id,
    jsonb_build_object('resolution', p_resolution, 'qty', v_rep.qty, 'kind', v_rep.kind));
  perform set_config('pmo.crew_tool_rpc', 'off', true);
end $function$;

create or replace function public.request_po_variation(p_po_id uuid, p_origin text, p_lines jsonb, p_reason text)
 returns uuid
 language plpgsql security definer set search_path = public, pg_temp
as $function$
declare v_org uuid := public.auth_org_id(); v_po public.purchase_orders; v_proc public.procurements; v_rev integer;
        v_id uuid := gen_random_uuid(); v_amount numeric;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into v_po from public.purchase_orders where id = p_po_id and org_id = v_org;
  if not found then raise exception 'purchase order not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v_po.procurement_id and org_id = v_org;
  if not (public.auth_role() in ('Admin','Executive','Project Manager','Finance') or coalesce(v_proc.requested_by_id = auth.uid(), false)) then
    raise exception 'purchase order not found' using errcode = 'P0002';
  end if;
  select * into v_proc from public.procurements where id = v_po.procurement_id for update;          -- D5 row first
  perform public.subcontract_po_lock(p_po_id);                                                     -- D5 then the PO
  if v_proc.status::text in ('Cancelled','Rejected') then                                          -- PQ-12
    raise exception 'this purchase is closed' using errcode = '42501'; end if;
  v_rev := public.po_effective_revision(p_po_id);
  if v_rev is null then raise exception 'the PO has no issued BoQ lines' using errcode = '42501'; end if;
  if p_origin is null or p_origin not in ('pre_work','post_work') or p_reason is null or length(btrim(p_reason)) not between 1 and 1000 then
    raise exception 'an origin (pre_work or post_work) and a reason of 1 to 1000 characters are required' using errcode = '23514'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'at least one variation line is required' using errcode = '23502'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, additional_quantity numeric)
              where not coalesce(x.boq_item_id is not null and x.additional_quantity > 0 and x.additional_quantity < 'Infinity'::numeric
                                 and x.additional_quantity = round(x.additional_quantity, 3), false))
     or exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid) group by x.boq_item_id having count(*) > 1) then
    raise exception 'each line needs a distinct BoQ item and a quantity above zero with at most 3 decimals' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid)
              left join public.purchase_order_lines pl on pl.po_id = p_po_id and pl.revision = v_rev and pl.boq_item_id = x.boq_item_id
              where pl.boq_item_id is null) then
    raise exception 'every variation line must be on the PO''s effective BoQ lines' using errcode = '23514'; end if;
  if p_origin = 'post_work' and exists (                                                           -- FR-SCA-034: only the unclaimed excess
    select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, additional_quantity numeric)
      join public.purchase_order_lines pl on pl.po_id = p_po_id and pl.revision = v_rev and pl.boq_item_id = x.boq_item_id
      left join public.subcontract_verified(p_po_id) v on v.boq_item_id = x.boq_item_id
     where x.additional_quantity > greatest(coalesce(v.quantity, 0) - pl.quantity, 0) - coalesce((
             select sum(vl.additional_quantity) from public.po_variations o join public.po_variation_lines vl on vl.variation_id = o.id
              where o.po_id = p_po_id and o.origin = 'post_work' and o.status in ('Requested','Approved')
                and vl.boq_item_id = x.boq_item_id), 0)) then
    raise exception 'a post-work variation cannot exceed the verified quantity that is not yet on the PO' using errcode = '23514'; end if;
  select sum(round(x.additional_quantity * pl.rate, 2)) into v_amount
    from jsonb_to_recordset(p_lines) x(boq_item_id uuid, additional_quantity numeric)
    join public.purchase_order_lines pl on pl.po_id = p_po_id and pl.revision = v_rev and pl.boq_item_id = x.boq_item_id;
  perform set_config('pmo.po_variation_write', 'on', true);
  insert into public.po_variations (id, po_id, number, origin, reason, amount, requested_by)
  values (v_id, p_po_id, public.next_procurement_doc_number(v_org, 'VAR'), p_origin, btrim(p_reason), v_amount, auth.uid());
  insert into public.po_variation_lines (variation_id, boq_item_id, additional_quantity, rate)
  select v_id, x.boq_item_id, x.additional_quantity, pl.rate
    from jsonb_to_recordset(p_lines) x(boq_item_id uuid, additional_quantity numeric)
    join public.purchase_order_lines pl on pl.po_id = p_po_id and pl.revision = v_rev and pl.boq_item_id = x.boq_item_id;
  perform set_config('pmo.po_variation_write', '', true);
  perform public.log_audit('po_variation.request', v_org, auth.uid(), v_id,
    jsonb_build_object('po_id', p_po_id, 'origin', p_origin, 'amount', v_amount, 'revision', v_rev));
  return v_id;
end $function$;

create or replace function public.create_procurement_receipt(p_procurement_id uuid, p_status procurement_receipt_status, p_receipt_date date, p_reference_number text default null, p_import_key text default null, p_import_batch_id uuid default null, p_imported_at timestamptz default null)
 returns procurement_receipts
 language plpgsql security definer set search_path = public, pg_temp
as $function$
declare
  v_org       uuid;
  v_requester uuid;
  v_row       public.procurement_receipts;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();  -- ⚑ 0180 (FR-AMG-001): user-JWT-only caller.
  perform public.assert_feature_on(public.auth_org_id(), 'procurement');
  select org_id, requested_by_id into v_org, v_requester
    from public.procurements where id = p_procurement_id;
  if v_org is null then raise exception 'procurement not found' using errcode = 'P0002'; end if;
  if v_org is distinct from auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (auth_role() = 'Admin'
          or auth_role() = 'Project Manager'
          or coalesce(auth.uid() = v_requester, false))
  then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  -- Slice 5 addition (AC-ENA-052): a flipped org's GR writes must route through the ERPNext adapter.
  if public.domain_externally_owned(v_org, 'procurement')
     and not coalesce(public.pre_cutover_procurement(p_procurement_id), false) then   -- ECA-4 (PD-ECA-9)
    raise exception 'procurement is externally-owned — goods receipts route through the ERPNext adapter'
      using errcode = '42501';
  end if;
  insert into public.procurement_receipts
    (procurement_id, status, receipt_date, gr_number, reference_number,
     import_key, import_batch_id, imported_at)
    values (p_procurement_id, p_status, p_receipt_date,
            next_procurement_doc_number(v_org, 'GR'), p_reference_number,
            p_import_key, p_import_batch_id, p_imported_at)
    returning * into v_row;
  return v_row;
end; $function$;

create or replace function public.tpi_cancel(p_id uuid, p_reason text)
 returns void
 language plpgsql security definer set search_path = public, pg_temp
as $function$
declare v public.third_party_inspections; v_uid uuid := auth.uid(); v_role public.user_role := public.auth_role();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member(); -- also inside tpi_load_for_update; named here so the standing AC-AMG-001 sweep sees the gate
  v := public.tpi_load_for_update(p_id);
  if not (v_role in ('Admin','Project Manager','Finance')
          or (coalesce(v.created_by = v_uid, false) and v.status = 'requested' and v_role = 'Engineer')) then
    raise exception 'you cannot cancel this inspection' using errcode = '42501';
  end if;
  update public.third_party_inspections set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
         cancel_reason = nullif(btrim(p_reason), ''), updated_at = now() where id = p_id;
  perform public.log_audit('third_party_inspection.cancel', v.org_id, v_uid, p_id, jsonb_build_object('reason', btrim(p_reason)));
end $function$;

