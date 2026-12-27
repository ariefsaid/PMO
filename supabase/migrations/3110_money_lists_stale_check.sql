-- 3110 (#3798): seven money lists refuse an older copy. Each function deletes the saved rows and writes the list it receives, so a person who
-- opened the list before a colleague saved erased the colleague's lines. The screen now sends what it opened, and the function refuses with
-- SAV_CHANGED when the saved list differs, under the lock it already took. A caller that sends nothing keeps the earlier behaviour (OD-SAV-1).
-- Only the last parameter and the marked check are new. Each old form is dropped, so a call without the new parameter is never ambiguous.
-- Tests: 3110_money_lists_stale_check.test.sql. Rollback: rollback/3110_money_lists_stale_check_down.sql.

drop function public.set_subcontract_po_lines(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.set_subcontract_po_lines(p_po_id uuid, p_lines jsonb, p_expected_line_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_proc public.procurements; v_po public.purchase_orders; v_n integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into v_po from public.purchase_orders where id = p_po_id and org_id = v_org;
  if not found then raise exception 'purchase order not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v_po.procurement_id for update;          -- D5 row first
  perform public.subcontract_po_lock(p_po_id);                                                     -- D5 then the PO
  if not v_proc.is_subcontract then raise exception 'only a subcontract purchase has BoQ lines' using errcode = '42501'; end if;
  if v_proc.status::text in ('Cancelled','Rejected') then                                          -- PQ-12
    raise exception 'this purchase is closed' using errcode = '42501'; end if;
  if public.auth_role() not in ('Admin','Finance','Project Manager') then
    raise exception 'only a Project Manager, Finance or an Admin may set PO lines' using errcode = '42501'; end if;
  if exists (select 1 from public.purchase_order_revisions r where r.po_id = p_po_id) then
    raise exception 'PO lines are frozen once issued; raise a variation instead' using errcode = '42501'; end if;
  if exists (select 1 from public.purchase_order_revisions r join public.purchase_orders o on o.id = r.po_id
              where o.procurement_id = v_proc.id and r.po_id <> p_po_id)
     or exists (select 1 from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id
              where o.procurement_id = v_proc.id and l.po_id <> p_po_id) then
    raise exception 'a subcontract purchase has one PO with BoQ lines' using errcode = '23505'; end if;      -- PQ-3
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'at least one BoQ line is required' using errcode = '23502'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric, rate numeric, unit text)
              where not coalesce(x.quantity > 0 and x.quantity = round(x.quantity, 3) and x.rate >= 0
                                 and x.rate = round(x.rate, 2) and length(btrim(x.unit)) between 1 and 20, false)) then
    raise exception 'quantity above zero (3 decimals), rate zero or more (2 decimals) and a unit are required' using errcode = '23514'; end if;
  -- 3110: the lines the person opened must still be the order's lines. Every save writes new line ids, so the ids are the version.
  if p_expected_line_ids is not null and exists (select 1 from (select l.id from public.purchase_order_lines l where l.po_id = p_po_id and l.revision = 1) c
       full join (select distinct x.id from unnest(p_expected_line_ids) x(id)) e on e.id = c.id where e.id is null or c.id is null) then
    raise exception 'SAV_CHANGED: this order changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:po_lines_stale
  perform set_config('pmo.replace_po_draft_lines', 'on', true);
  delete from public.purchase_order_lines where po_id = p_po_id and revision = 1;
  perform set_config('pmo.replace_po_draft_lines', '', true);
  insert into public.purchase_order_lines (po_id, revision, boq_item_id, quantity, rate, unit)
  select p_po_id, 1, x.boq_item_id, x.quantity, x.rate, btrim(x.unit)
    from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric, rate numeric, unit text);
  get diagnostics v_n = row_count;
  perform public.log_audit('purchase_order_lines.set', v_org, auth.uid(), p_po_id, jsonb_build_object('procurement_id', v_proc.id, 'lines', v_n));
  return v_n;
end $function$;
revoke all on function public.set_subcontract_po_lines(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.set_subcontract_po_lines(uuid, jsonb, uuid[]) to authenticated, service_role;

drop function public.prepare_work_order_acceptance(uuid, date, boolean, jsonb, uuid, text, uuid);
CREATE OR REPLACE FUNCTION public.prepare_work_order_acceptance(p_work_order_id uuid, p_acceptance_date date, p_is_final boolean, p_lines jsonb, p_document_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_acceptance_id uuid DEFAULT NULL::uuid, p_expected_prepared_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid:=public.auth_org_id(); v_project uuid; v_status public.work_order_status; v_role user_role:=public.auth_role(); v_id uuid; v_doc_project uuid;
begin
  perform public.assert_not_light();
 perform public.assert_is_active_member();
 if p_acceptance_date is null or p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
   raise exception 'acceptance date and at least one quantity are required' using errcode='23502';
 end if;
 select project_id,status into v_project,v_status from public.work_orders where id=p_work_order_id and org_id=v_org for update;
 if not found then raise exception 'work order not found' using errcode='P0002'; end if;
 if v_status<>'Issued' then raise exception 'only an issued work order can prepare an acceptance' using errcode='42501'; end if;
 if p_document_id is not null and not exists(select 1 from public.project_documents d where d.id=p_document_id and d.org_id=v_org and d.project_id=v_project) then
   raise exception 'the document must belong to this work order''s project' using errcode='23514'; end if;
 if not public.may_record_project_progress(v_project) then raise exception 'you may prepare an acceptance only on a project you manage, unless you are Finance, an Executive or an Admin' using errcode='42501'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric)
  where not coalesce(x.quantity>=0 and x.quantity<'Infinity'::numeric and x.quantity=round(x.quantity,3),false)) then
   raise exception 'acceptance quantities must be finite, nonnegative and have at most 3 decimals' using errcode='23514'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric) join public.boq_items b on b.id=x.boq_item_id
  where b.earning_basis='lump_sum' and x.quantity>1) then raise exception 'lump-sum acceptance quantity cannot exceed one' using errcode='23514'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric)
  left join public.work_order_lines l on l.work_order_id=p_work_order_id and l.boq_item_id=x.boq_item_id
  where l.boq_item_id is null) then raise exception 'every acceptance line must be allocated to this work order' using errcode='23514'; end if;
 if (select count(*) from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric)) <>
    (select count(distinct x.boq_item_id) from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric)) then
   raise exception 'each contract line may appear once in an acceptance' using errcode='23514'; end if;
 if coalesce(p_is_final,false) and exists(select 1 from public.work_order_lines l where l.work_order_id=p_work_order_id
   and not exists(select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric) where x.boq_item_id=l.boq_item_id)) then
   raise exception 'a final acceptance must include every allocated contract line' using errcode='23514'; end if;
 if p_acceptance_id is null then
   insert into public.work_order_acceptances(org_id,project_id,work_order_id,acceptance_date,is_final,prepared_by,note,document_id)
   values(v_org,v_project,p_work_order_id,p_acceptance_date,p_is_final,auth.uid(),nullif(btrim(p_note),''),p_document_id) returning id into v_id;
 else
   select id into v_id from public.work_order_acceptances where id=p_acceptance_id and work_order_id=p_work_order_id and org_id=v_org and status='Draft' for update;
   if not found then raise exception 'draft acceptance not found' using errcode='P0002'; end if;
    -- 3110: every save moves prepared_at, so it is the version of the draft the person opened. The row is locked above.
    if p_expected_prepared_at is not null and exists (select 1 from public.work_order_acceptances a where a.id = v_id and a.prepared_at is distinct from p_expected_prepared_at) then
      raise exception 'SAV_CHANGED: this acceptance changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:work_order_acceptances_stale
   perform set_config('pmo.replace_work_order_acceptance','on',true);
   delete from public.work_order_acceptance_lines where acceptance_id=v_id;
   perform set_config('pmo.replace_work_order_acceptance','',true);
   update public.work_order_acceptances set acceptance_date=p_acceptance_date,is_final=p_is_final,prepared_by=(select auth.uid()),prepared_at=now(),note=nullif(btrim(p_note),''),document_id=p_document_id where id=v_id;
 end if;
 insert into public.work_order_acceptance_lines(acceptance_id,boq_item_id,quantity)
 select v_id,x.boq_item_id,x.quantity from jsonb_to_recordset(p_lines) x(boq_item_id uuid,quantity numeric);
 perform public.log_audit('work_order_acceptance.prepare',v_org,auth.uid(),v_id,jsonb_build_object('project_id',v_project,'work_order_id',p_work_order_id,'is_final',p_is_final,'basis','prepared'));
 return v_id;
end; $function$;
revoke all on function public.prepare_work_order_acceptance(uuid, date, boolean, jsonb, uuid, text, uuid, timestamptz) from public, anon;
grant execute on function public.prepare_work_order_acceptance(uuid, date, boolean, jsonb, uuid, text, uuid, timestamptz) to authenticated, service_role;

drop function public.prepare_subcontract_acceptance(uuid, date, jsonb, uuid, text, uuid);
CREATE OR REPLACE FUNCTION public.prepare_subcontract_acceptance(p_po_id uuid, p_acceptance_date date, p_lines jsonb, p_document_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_acceptance_id uuid DEFAULT NULL::uuid, p_expected_prepared_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_po public.purchase_orders; v_proc public.procurements; v_project uuid; v_rev integer; v_id uuid;   -- 0470
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_acceptance_date is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'acceptance date and at least one quantity are required' using errcode = '23502';
  end if;
  select * into v_po from public.purchase_orders where id = p_po_id and org_id = v_org;                                          -- 0470
  if not found then raise exception 'purchase order not found' using errcode = 'P0002'; end if;                                  -- 0470
  select * into v_proc from public.procurements where id = v_po.procurement_id and org_id = v_org;                               -- 0470
  v_project := v_proc.project_id;                                                                                                -- 0470
  if v_project is null or not public.may_record_project_progress(v_project) then                                                 -- 0470 gate kept (0245:55)
    raise exception 'you may prepare an acceptance only on a project you manage, unless you are Finance, an Executive or an Admin' using errcode = '42501'; end if;
  select * into v_proc from public.procurements where id = v_po.procurement_id for update;                                       -- 0470 D5 row first
  perform public.subcontract_po_lock(p_po_id);                                                                                   -- 0470 D5 then the PO
  if v_proc.status::text in ('Cancelled','Rejected') then                                                                        -- 0470 PQ-12
    raise exception 'this purchase is closed' using errcode = '42501'; end if;
  v_rev := public.po_effective_revision(p_po_id);                                                                                -- 0470
  if v_rev is null then raise exception 'the PO has no issued BoQ lines' using errcode = '42501'; end if;                        -- 0470
  if p_document_id is not null and not exists (select 1 from public.project_documents d where d.id = p_document_id and d.org_id = v_org and d.project_id = v_project) then
    raise exception 'the document must belong to this purchase''s project' using errcode = '23514'; end if;                      -- 0470
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric)
    where not coalesce(x.quantity >= 0 and x.quantity < 'Infinity'::numeric and x.quantity = round(x.quantity, 3), false)) then
    raise exception 'acceptance quantities must be finite, nonnegative and have at most 3 decimals' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric)                                      -- 0470 effective revision
    left join public.purchase_order_lines l on l.po_id = p_po_id and l.revision = v_rev and l.boq_item_id = x.boq_item_id
    where l.boq_item_id is null) then raise exception 'every acceptance line must be on the PO''s effective BoQ lines' using errcode = '23514'; end if;
  if (select count(*) from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric)) <>
     (select count(distinct x.boq_item_id) from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric)) then
    raise exception 'each contract line may appear once in an acceptance' using errcode = '23514'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric)                                      -- 0470 FR-SCA-014
             join public.subcontract_verified(p_po_id) v on v.boq_item_id = x.boq_item_id where x.quantity < v.quantity) then
    raise exception 'a cumulative verified quantity cannot go below the last confirmed acceptance' using errcode = '23514'; end if;
  if p_acceptance_id is null then
    insert into public.subcontract_acceptances (org_id, project_id, po_id, acceptance_date, prepared_by, note, document_id)       -- 0470
    values (v_org, v_project, p_po_id, p_acceptance_date, auth.uid(), nullif(btrim(p_note), ''), p_document_id) returning id into v_id;
  else
    select id into v_id from public.subcontract_acceptances where id = p_acceptance_id and po_id = p_po_id and org_id = v_org and status = 'Draft' for update;   -- 0470
    if not found then raise exception 'draft acceptance not found' using errcode = 'P0002'; end if;
    -- 3110: every save moves prepared_at, so it is the version of the draft the person opened. The row is locked above.
    if p_expected_prepared_at is not null and exists (select 1 from public.subcontract_acceptances a where a.id = v_id and a.prepared_at is distinct from p_expected_prepared_at) then
      raise exception 'SAV_CHANGED: this acceptance changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:subcontract_acceptances_stale
    perform set_config('pmo.replace_subcontract_acceptance', 'on', true);                                                         -- 0470
    delete from public.subcontract_acceptance_lines where acceptance_id = v_id;
    perform set_config('pmo.replace_subcontract_acceptance', '', true);                                                           -- 0470
    update public.subcontract_acceptances set acceptance_date = p_acceptance_date, prepared_by = (select auth.uid()), prepared_at = now(),
      note = nullif(btrim(p_note), ''), document_id = p_document_id where id = v_id;
  end if;
  insert into public.subcontract_acceptance_lines (acceptance_id, boq_item_id, quantity)                                          -- 0470
  select v_id, x.boq_item_id, x.quantity from jsonb_to_recordset(p_lines) x(boq_item_id uuid, quantity numeric);
  perform public.log_audit('subcontract_acceptance.prepare', v_org, auth.uid(), v_id, jsonb_build_object('project_id', v_project, 'po_id', p_po_id));   -- 0470
  return v_id;
end $function$;
revoke all on function public.prepare_subcontract_acceptance(uuid, date, jsonb, uuid, text, uuid, timestamptz) from public, anon;
grant execute on function public.prepare_subcontract_acceptance(uuid, date, jsonb, uuid, text, uuid, timestamptz) to authenticated, service_role;

drop function public.record_bill_match_lines(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.record_bill_match_lines(p_invoice_id uuid, p_lines jsonb, p_expected_lines jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
        v_inv public.procurement_invoices; v_proc public.procurements; v_before jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Executive','Project Manager','Finance') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into v_inv from public.procurement_invoices where id = p_invoice_id and org_id = v_org;
  if not found then raise exception 'invoice not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v_inv.procurement_id and org_id = v_org for update;
  perform public.assert_feature_on(v_org, 'procurement');
  select * into v_inv from public.procurement_invoices where id = p_invoice_id;      -- re-read under the purchase lock
  if coalesce(public.domain_externally_owned(v_org, 'procurement'), false) or v_proc.record_only
     or v_inv.erp_docstatus is not null then
    raise exception 'this bill is recorded in the ERP' using errcode = '42501', detail = 'three-way-match-erp';
  end if;
  if v_proc.is_subcontract then
    raise exception 'a subcontract bill states its lines when it is captured' using errcode = 'MH002';
  end if;
  if v_inv.voided_at is not null or v_inv.erp_cancelled_at is not null then
    raise exception 'this bill is cancelled' using errcode = '23514';
  end if;
  if v_inv.status::text = 'Paid' then
    raise exception 'this bill is paid; its lines cannot change'
      using errcode = '23514', detail = 'three-way-match-posted';
  end if;
  if exists (select 1 from public.bill_match_exceptions where invoice_id = v_inv.id) then
    raise exception 'an exception was approved for this bill; its lines cannot change'
      using errcode = '23514', detail = 'three-way-match-frozen';
  end if;
  if public.three_way_match_lines_unreadable(p_lines, true) then
    raise exception 'bill lines must name each ordered item once with a quantity above zero and a rate'
      using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x
              where not exists (select 1 from public.procurement_items pi
                                 where pi.id = (x->>'item_id')::uuid and pi.procurement_id = v_proc.id)) then
    raise exception 'a bill line names an item that is not on this purchase' using errcode = '22023';
  end if;
  -- 3110: the lines the person opened must still be the recorded lines. The purchase row is locked above, so two saves take turns.
  if p_expected_lines is not null and exists (
       select 1 from jsonb_to_recordset(p_expected_lines) as e(item_id uuid, quantity numeric, rate numeric)
         full join (select item_id, quantity, rate from public.procurement_bill_match_lines where invoice_id = v_inv.id) c on c.item_id = e.item_id
        where e.item_id is distinct from c.item_id or e.quantity is distinct from c.quantity or e.rate is distinct from c.rate) then
    raise exception 'SAV_CHANGED: this list changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:procurement_bill_match_lines_stale
  select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity, 'rate', rate) order by item_id), '[]'::jsonb)
    into v_before from public.procurement_bill_match_lines where invoice_id = v_inv.id;
  insert into public.procurement_bill_matches (invoice_id, org_id, recorded_by)
  values (v_inv.id, v_org, v_uid)
  on conflict (invoice_id) do update set recorded_by = excluded.recorded_by, recorded_at = now();
  delete from public.procurement_bill_match_lines where invoice_id = v_inv.id;
  insert into public.procurement_bill_match_lines (invoice_id, item_id, org_id, quantity, rate)
  select v_inv.id, (x->>'item_id')::uuid, v_org, round((x->>'quantity')::numeric, 3), round((x->>'rate')::numeric, 2)
    from jsonb_array_elements(p_lines) x;
  perform public.log_audit('procurement_invoice.match_lines', v_org, v_uid, v_inv.id,
    jsonb_build_object('procurement_id', v_proc.id, 'before', v_before, 'lines', p_lines));
  return public.bill_match_evaluate(v_inv.id);
end $function$;
revoke all on function public.record_bill_match_lines(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.record_bill_match_lines(uuid, jsonb, jsonb) to authenticated, service_role;

drop function public.record_receipt_match_lines(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.record_receipt_match_lines(p_receipt_id uuid, p_lines jsonb, p_expected_lines jsonb DEFAULT NULL::jsonb)
 RETURNS SETOF procurement_receipt_lines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
        v_rcpt public.procurement_receipts; v_proc public.procurements; v_before jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Executive','Project Manager','Finance') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into v_rcpt from public.procurement_receipts where id = p_receipt_id and org_id = v_org;
  if not found then raise exception 'receipt not found' using errcode = 'P0002'; end if;
  select * into v_proc from public.procurements where id = v_rcpt.procurement_id and org_id = v_org for update;
  perform public.assert_feature_on(v_org, 'procurement');
  if coalesce(public.domain_externally_owned(v_org, 'procurement'), false) or v_proc.record_only
     or v_rcpt.erp_docstatus is not null then
    raise exception 'this receipt is recorded in the ERP' using errcode = '42501', detail = 'three-way-match-erp';
  end if;
  if v_proc.is_subcontract then
    raise exception 'subcontract work is received through acceptances' using errcode = 'MH002';
  end if;
  if v_proc.status::text in ('Paid', 'Cancelled') then
    raise exception 'this purchase is closed; its receipt lines cannot change'
      using errcode = '23514', detail = 'three-way-match-posted';
  end if;
  if public.three_way_match_lines_unreadable(p_lines, false) then
    raise exception 'receipt lines must name each ordered item once with a quantity above zero' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x
              where not exists (select 1 from public.procurement_items pi
                                 where pi.id = (x->>'item_id')::uuid and pi.procurement_id = v_proc.id)) then
    raise exception 'a receipt line names an item that is not on this purchase' using errcode = '22023';
  end if;
  -- 3110: the lines the person opened must still be the recorded lines. The purchase row is locked above, so two saves take turns.
  if p_expected_lines is not null and exists (
       select 1 from jsonb_to_recordset(p_expected_lines) as e(item_id uuid, quantity numeric)
         full join (select item_id, quantity from public.procurement_receipt_lines where receipt_id = v_rcpt.id) c on c.item_id = e.item_id
        where e.item_id is distinct from c.item_id or e.quantity is distinct from c.quantity) then
    raise exception 'SAV_CHANGED: this list changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:procurement_receipt_lines_stale
  select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'quantity', quantity) order by item_id), '[]'::jsonb)
    into v_before from public.procurement_receipt_lines where receipt_id = v_rcpt.id;
  delete from public.procurement_receipt_lines where receipt_id = v_rcpt.id;
  insert into public.procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by)
  select v_rcpt.id, (x->>'item_id')::uuid, v_org, round((x->>'quantity')::numeric, 3), v_uid
    from jsonb_array_elements(p_lines) x;
  perform public.log_audit('procurement_receipt.match_lines', v_org, v_uid, v_rcpt.id,
    jsonb_build_object('procurement_id', v_proc.id, 'before', v_before, 'lines', p_lines));
  return query select * from public.procurement_receipt_lines where receipt_id = v_rcpt.id;
end $function$;
revoke all on function public.record_receipt_match_lines(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.record_receipt_match_lines(uuid, jsonb, jsonb) to authenticated, service_role;

drop function public.save_journal_draft(uuid, public.journal_kind, date, text, jsonb);
CREATE OR REPLACE FUNCTION public.save_journal_draft(p_id uuid, p_kind journal_kind, p_date date, p_memo text, p_lines jsonb, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.assert_journal_desk_member();
  v_me  uuid := auth.uid();
  v_row public.journal_entries%rowtype;
  v_id  uuid;
  v_line record;
  v_no  int := 0;
  v_debit numeric(18,2);
  v_credit numeric(18,2);
  v_raw_d numeric;      -- added in 0922
  v_raw_c numeric;      -- added in 0922
  v_dec int;            -- added in 0922
begin
  perform public.assert_not_light();
  select public.journal_currency_decimals(default_currency) into v_dec from public.organizations where id = v_org;  -- added in 0922
  perform public.assert_is_active_member();  -- explicit, ahead of every write (AC-AMG-001 reads the body)
  if p_kind is null or p_date is null then raise exception 'a journal needs a kind and a date' using errcode = '22023'; end if;
  if p_memo is null or length(btrim(p_memo)) not between 1 and 500 then
    raise exception 'a journal needs a memo of up to 500 characters' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 200 then
    raise exception 'journal lines must be a list of up to 200 lines' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.journal_entries (org_id, kind, entry_date, memo, maker_id)
      values (v_org, p_kind, p_date, btrim(p_memo), v_me) returning id into v_id;
  else
    select * into v_row from public.journal_entries where id = p_id and org_id = v_org for update;
    if not found then raise exception 'journal not found' using errcode = '42501'; end if;
    if v_row.status <> 'draft' then raise exception 'only a draft can be edited' using errcode = 'P0001'; end if;
    -- 3110: every save moves updated_at, so it is the version of the draft the person opened. The row is locked above.
    if p_expected_updated_at is not null and v_row.updated_at is distinct from p_expected_updated_at then
      raise exception 'SAV_CHANGED: this journal changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:journal_stale
    if v_row.reverses_journal_id is not null then
      raise exception 'a reversal cannot be edited; it carries the original''s lines with their sides swapped' using errcode = 'P0001';
    end if;
    update public.journal_entries set kind = p_kind, entry_date = p_date, memo = btrim(p_memo), updated_at = now() where id = p_id;
    delete from public.journal_entry_lines where journal_id = p_id;
    v_id := p_id;
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) as e(l) loop
    v_no := v_no + 1;
    begin
      v_raw_d := coalesce(nullif(v_line.l->>'debit', ''), '0')::numeric;    -- added in 0922
      v_raw_c := coalesce(nullif(v_line.l->>'credit', ''), '0')::numeric;   -- added in 0922
    exception when others then
      raise exception 'line %: the amount is not a number', v_no using errcode = '22023';
    end;
    if scale(trim_scale(v_raw_d)) > v_dec or scale(trim_scale(v_raw_c)) > v_dec then   -- added in 0922
      raise exception 'line %: the amount has more decimals than the currency holds (%)', v_no, v_dec using errcode = 'PJ422';
    end if;
    begin
      v_debit  := coalesce(nullif(v_line.l->>'debit', ''), '0')::numeric(18,2);
      v_credit := coalesce(nullif(v_line.l->>'credit', ''), '0')::numeric(18,2);
    exception when others then
      raise exception 'line %: the amount is not a number', v_no using errcode = '22023';
    end;
    if v_debit < 0 or v_credit < 0 or (v_debit = 0) = (v_credit = 0) then
      raise exception 'line %: each line takes either a debit or a credit', v_no using errcode = '22023';
    end if;
    if coalesce(btrim(v_line.l->>'account'), '') = '' then
      raise exception 'line %: choose an account', v_no using errcode = '22023';
    end if;
    if nullif(v_line.l->>'project_id', '') is not null and not exists (
         select 1 from public.projects where id = (v_line.l->>'project_id')::uuid and org_id = v_org) then
      raise exception 'line %: the project is not in this organisation', v_no using errcode = '22023';
    end if;
    if nullif(v_line.l->>'partner_company_id', '') is not null and not exists (
         select 1 from public.companies where id = (v_line.l->>'partner_company_id')::uuid and org_id = v_org) then
      raise exception 'line %: the company is not in this organisation', v_no using errcode = '22023';
    end if;
    insert into public.journal_entry_lines (org_id, journal_id, line_no, account, debit, credit, partner_company_id, project_id, label)
      values (v_org, v_id, v_no, btrim(v_line.l->>'account'), v_debit, v_credit,
              nullif(v_line.l->>'partner_company_id', '')::uuid, nullif(v_line.l->>'project_id', '')::uuid,
              left(coalesce(v_line.l->>'label', ''), 500));
  end loop;

  insert into public.journal_entry_authors (journal_id, profile_id, org_id) values (v_id, v_me, v_org) on conflict do nothing;
  return v_id;
end $function$;
revoke all on function public.save_journal_draft(uuid, public.journal_kind, date, text, jsonb, timestamptz) from public, anon;
grant execute on function public.save_journal_draft(uuid, public.journal_kind, date, text, jsonb, timestamptz) to authenticated, service_role;

drop function public.set_shared_cost_split(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.set_shared_cost_split(p_project_id uuid, p_split jsonb, p_expected_split jsonb DEFAULT NULL::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_before jsonb;
  v_n int;
  v_bad int;
  v_sum numeric;
  v_ids text[];
  v_pcts text[];
  v_wo uuid[];
  v_pct numeric[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if public.auth_role() is null or public.auth_role() not in ('Admin', 'Executive', 'Finance') then
    raise exception 'WPVA_SPLIT_ROLE: only Admin, Executive or Finance set a shared-cost split' using errcode = '42501';
  end if;
  perform 1 from public.projects p where p.id = p_project_id and p.org_id = v_org for update;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';   -- SECURITY: another org's project reads as absent
  end if;
  if p_split is null or jsonb_typeof(p_split) <> 'array' or jsonb_array_length(p_split) = 0 then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order with its percentage' using errcode = '22023';
  end if;

  select array_agg(btrim(e->>'work_order_id')), array_agg(btrim(e->>'percent'))
    into v_ids, v_pcts from jsonb_array_elements(p_split) e;
  if exists (select 1 from unnest(v_ids) i where i is null or i !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order once' using errcode = '22023';
  end if;
  select count(*) filter (where pct is null or pct !~ '^\d{1,3}(\.\d{1,4})?$' or pct::numeric > 100)
    into v_bad from unnest(v_pcts) pct;
  if v_bad > 0 then
    raise exception 'WPVA_SPLIT_PERCENT: each percentage is 0 to 100 with up to 4 decimals' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct i) from unnest(v_ids) i) then
    raise exception 'WPVA_SPLIT_SHAPE: name each work order once' using errcode = '22023';
  end if;
  v_wo := v_ids::uuid[];
  v_pct := v_pcts::numeric[];
  -- Exactly the project's live work orders: none missing, none foreign, none cancelled.
  if exists (select 1 from unnest(v_wo, v_pct) as s(work_order_id, percent)
              where not exists (select 1 from public.work_orders w
                                 where w.id = s.work_order_id and w.org_id = v_org and w.project_id = p_project_id
                                   and w.status <> 'Cancelled'))
     or exists (select 1 from public.work_orders w
                 where w.org_id = v_org and w.project_id = p_project_id and w.status <> 'Cancelled'
                   and not exists (select 1 from unnest(v_wo, v_pct) as s(work_order_id, percent) where s.work_order_id = w.id)) then
    raise exception 'WPVA_SPLIT_WORK_ORDERS: the split names every live work order of this project, and only those' using errcode = '23514';
  end if;
  select sum(x) into v_sum from unnest(v_pct) x;
  if v_sum <> 100 then
    raise exception 'WPVA_SPLIT_SUM: the percentages add up to %, not 100', v_sum using errcode = '23514';
  end if;

  -- 3110: the split the person opened must still be the saved split. The project row is locked above, so two saves take turns.
  if p_expected_split is not null and exists (
       select 1 from jsonb_to_recordset(p_expected_split) as e(work_order_id uuid, percent numeric)
         full join (select work_order_id, percent from public.project_shared_cost_splits where project_id = p_project_id) c on c.work_order_id = e.work_order_id
        where e.work_order_id is distinct from c.work_order_id or e.percent is distinct from c.percent) then
    raise exception 'SAV_CHANGED: this split changed since it was opened' using errcode = 'SAV02'; end if;   -- mut:split_stale
  select coalesce(jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', percent) order by work_order_id), '[]')
    into v_before from public.project_shared_cost_splits where project_id = p_project_id and org_id = v_org;
  delete from public.project_shared_cost_splits where project_id = p_project_id and org_id = v_org;
  insert into public.project_shared_cost_splits (org_id, project_id, work_order_id, percent, saved_by)
    select v_org, p_project_id, s.work_order_id, s.percent, v_uid from unnest(v_wo, v_pct) as s(work_order_id, percent);
  get diagnostics v_n = row_count;
  perform public.log_audit('shared_cost_split.set', v_org, v_uid, p_project_id,
    jsonb_build_object('before', v_before,
      'after', (select jsonb_agg(jsonb_build_object('work_order_id', work_order_id, 'percent', percent) order by work_order_id)
                  from unnest(v_wo, v_pct) as x(work_order_id, percent))));
  return v_n;
end $function$;
revoke all on function public.set_shared_cost_split(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.set_shared_cost_split(uuid, jsonb, jsonb) to authenticated, service_role;
