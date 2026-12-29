-- 3177_coded_refusals.sql — #2745: five refusals that the app recognised by their English words now carry a code, and the certificate
-- cap refusal carries its figures in DETAIL. The app reads the sentence from the `refusals` catalogue in English and Indonesian.
-- What is refused, for whom and when is unchanged: every condition, SQLSTATE and check order is the same. No grant changes.
-- Each body is the one the database held before this file, with only the raise lines changed.
-- Proven by 1710_headcount_days, imprest_floats, safety_days, subcontract_certificate_sod and subcontract_certificate_bill.
-- Reverse: rollback/3177_coded_refusals_down.sql

-- drops: approve_headcount_day(uuid) | "raise exception 'separation of duties: the person who entered a head count cannot approve it' using errcode = '42501';" | the same refusal, now with its code
CREATE OR REPLACE FUNCTION public.approve_headcount_day(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_h public.headcount_days;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_h from public.headcount_days h where h.id = p_id and h.org_id = v_org;
  if not found then
    raise exception 'head count not found' using errcode = 'P0002';
  end if;
  -- SECURITY (SoD) FIRST, ALWAYS: whoever entered or changed the line never approves it, whatever their role.
  if v_uid = any(v_h.recorded_by_ids) then
    raise exception 'HC_SOD: the person who entered a head count cannot approve it' using errcode = '42501';
  end if;
  if not public.crew_can_manage() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_h.approved_at is not null then
    raise exception 'HC_LOCKED: this head count is approved and final' using errcode = '23514';
  end if;
  update public.headcount_days h set approved_by = v_uid, approved_at = now() where h.id = p_id;
  perform public.log_audit('headcount_day.approve', v_org, v_uid, p_id,
            jsonb_build_object('work_order_id', v_h.work_order_id, 'work_date', v_h.work_date, 'head_count', v_h.head_count));
end $function$;

-- drops: establish_imprest_float(uuid,uuid,numeric) | "raise exception 'set the org''s procurement limit before establishing a site float' using errcode = 'P0001';" | the same refusal, now with its code
CREATE OR REPLACE FUNCTION public.establish_imprest_float(p_project uuid, p_custodian uuid, p_amount numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_float uuid; v_cur text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin','Finance') then
    raise exception 'only an Admin or Finance member establishes a site float' using errcode = '42501';
  end if;
  perform public.assert_feature_on(public.auth_org_id(), 'imprest');
  if not exists (select 1 from public.org_imprest_settings s where s.org_id = v_org) then
    raise exception 'IMP_LIMIT_MISSING: set the org''s procurement limit before establishing a site float' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project and p.org_id = v_org and p.archived_at is null) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if not public.imprest_custodian_eligible(v_org, p_project, p_custodian) then
    raise exception 'a custodian must be an active Finance member or the manager of this project' using errcode = '23514';
  end if;
  if p_amount is null or not (p_amount > 0 and p_amount < 'Infinity'::numeric) then
    raise exception 'a float amount must be greater than zero' using errcode = 'P0001';
  end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  insert into public.imprest_floats (org_id, project_id, custodian_id, currency, created_by)
  values (v_org, p_project, p_custodian, v_cur, v_uid) returning id into v_float;
  insert into public.imprest_float_changes (org_id, float_id, proposed_amount, proposed_by)
  values (v_org, v_float, round(p_amount, 2), v_uid);
  perform public.log_audit('imprest_float.established', v_org, v_uid, v_float,
    jsonb_build_object('project_id', p_project, 'custodian_id', p_custodian, 'proposed_amount', round(p_amount, 2)));
  return v_float;
end; $function$;

-- drops: submit_safety_day(uuid) | "raise exception 'this safety day is already locked' using errcode = '23514';" | the same refusal, now with its code
-- drops: submit_safety_day(uuid) | "raise exception 'a checklist item answered no needs a note' using errcode = '23514';" | the same refusal, now with its code
-- drops: submit_safety_day(uuid) | "select * into d from public.safety_days where id = p_day and org_id = public.auth_org_id();" | the same line, with the caller read once for the statement
CREATE OR REPLACE FUNCTION public.submit_safety_day(p_day uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.safety_days%rowtype;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into d from public.safety_days where id = p_day and org_id = (select public.auth_org_id());
  if not found or not public.safety_may_enter(d.project_id) then
    raise exception 'not allowed to submit this safety day' using errcode = '42501';
  end if;
  if d.status <> 'draft' then
    raise exception 'SFD_LOCKED: this safety day is already locked' using errcode = '23514';
  end if;
  if exists (select 1 from public.safety_checklist_answers c where c.day_id = d.id and c.answer = 'no' and btrim(coalesce(c.note, '')) = '') then
    raise exception 'SFD_NOTE_MISSING: a checklist item answered no needs a note' using errcode = '23514';
  end if;
  perform set_config('pmo.safety_internal', 'on', true);
  update public.safety_days set status = 'locked', submitted_at = now() where id = d.id;
  perform set_config('pmo.safety_internal', 'off', true);
end $function$;

-- drops: approve_subcontract_certificate(uuid) | "raise exception 'line % cannot be approved: verified %, PO %, billed %, this certificate %'," | the same refusal, now with its code
-- drops: approve_subcontract_certificate(uuid) | "v_v->>'item_code', v_v->>'verified', v_v->>'po_qty', v_v->>'billed', v_v->>'requested' using errcode = 'SC001';" | the same refusal, now with its code
-- drops: approve_subcontract_certificate(uuid) | "raise exception 'the bill cap could not be evaluated (%); approval is refused', v_v->>'reason' using errcode = 'SC001';" | the same refusal, now with its code
-- drops: approve_subcontract_certificate(uuid) | "update public.subcontract_certificates set status = 'approved', approved_by = auth.uid(), approved_at = now(), bill_refusal = null, bill_refusal_at = null" | the same line, with the caller read once for the statement
CREATE OR REPLACE FUNCTION public.approve_subcontract_certificate(p_certificate uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); c public.subcontract_certificates; v_v jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin', 'Finance', 'Executive') then
    raise exception 'only Finance, Executive and Admin approve a certificate' using errcode = '42501'; end if;
  select * into c from public.subcontract_certificates where id = p_certificate and org_id = v_org;
  if c.id is null then raise exception 'certificate not found' using errcode = 'P0002'; end if;
  perform public.assert_feature_on(v_org, 'procurement');
  perform 1 from public.procurements where id = c.procurement_id and org_id = v_org for update;
  perform public.subcontract_po_lock(c.po_id);
  select * into c from public.subcontract_certificates where id = p_certificate for update;
  if c.status <> 'submitted' then raise exception 'only a submitted certificate can be approved' using errcode = '23514'; end if;
  -- SOD-CHECK
  if not public.certificate_may_decide(c.id) then
    raise exception 'separation of duties: a certificate needs a different approver' using errcode = '42501', detail = 'needs-different-approver'; end if;
  -- /SOD-CHECK
  if jsonb_array_length(coalesce(c.unrated, '[]'::jsonb)) > 0 then
    raise exception 'some measured work has no usable rate; rate it or set it aside' using errcode = '23514', detail = 'cert-unrated'; end if;
  if c.net < 0 then
    raise exception 'the backcharges (%) are more than the gross (%); the net would be negative', c.backcharge_total, c.gross
      using errcode = '23514', detail = 'cert-net-negative'; end if;
  -- CAP-CHECK
  v_v := public.subcontract_bill_cap_violation(c.po_id, (select jsonb_agg(jsonb_build_object('boq_item_id', l.boq_item_id, 'quantity', l.measured_quantity))
                                                          from public.subcontract_certificate_lines l where l.certificate_id = c.id), null);
  if v_v is not null then
    if v_v->>'reason' = 'over_cap' then
      raise exception 'SPC_OVER_CAP: line % cannot be approved: verified %, PO %, billed %, this certificate %',
        v_v->>'item_code', v_v->>'verified', v_v->>'po_qty', v_v->>'billed', v_v->>'requested' using errcode = 'SC001',
          detail = jsonb_build_object('item', coalesce(v_v->>'item_code', ''), 'verified', trim_scale((v_v->>'verified')::numeric)::text, 'ordered', trim_scale((v_v->>'po_qty')::numeric)::text,
                                      'billed', trim_scale((v_v->>'billed')::numeric)::text, 'certified', trim_scale((v_v->>'requested')::numeric)::text)::text;
    end if;
    raise exception 'SPC_CAP_UNREADABLE: the bill cap could not be evaluated (%); approval is refused', v_v->>'reason' using errcode = 'SC001';
  end if;
  -- /CAP-CHECK
  perform set_config('pmo.spc_transition', 'on', true);
  update public.subcontract_certificates set status = 'approved', approved_by = (select auth.uid()), approved_at = now(), bill_refusal = null, bill_refusal_at = null
   where id = c.id;
  perform set_config('pmo.spc_transition', '', true);
  perform public.log_audit('subcontract_certificate.approve', v_org, auth.uid(), c.id, jsonb_build_object(
    'prepared_by', c.prepared_by, 'submitted_by', c.submitted_by, 'net', c.net));
end $function$;

-- drops: bill_subcontract_certificate(uuid,date,text,text,text,numeric,numeric,text) | "raise exception 'the frozen lines do not add up to the certificate; billing is refused' using errcode = 'SC001'; end if;" | the same refusal, now with its code
CREATE OR REPLACE FUNCTION public.bill_subcontract_certificate(p_certificate uuid, p_invoice_date date, p_reference_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_tax_treatment text DEFAULT 'exclusive'::text, p_tax_amount numeric DEFAULT 0, p_tax_rate numeric DEFAULT NULL::numeric, p_tax_template text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); c public.subcontract_certificates; v_lines jsonb; v_amount numeric; v_inv public.procurement_invoices;
        v_state text; v_msg text; v_detail text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin', 'Finance') then raise exception 'only Finance and Admin bill a certificate' using errcode = '42501'; end if;
  select * into c from public.subcontract_certificates where id = p_certificate and org_id = v_org;
  if c.id is null then raise exception 'certificate not found' using errcode = 'P0002'; end if;
  perform public.assert_feature_on(v_org, 'procurement');
  perform 1 from public.procurements where id = c.procurement_id and org_id = v_org for update;
  perform public.subcontract_po_lock(c.po_id);
  select * into c from public.subcontract_certificates where id = p_certificate for update;
  if c.status = 'billed' then raise exception 'this certificate is already billed' using errcode = '23505', detail = 'cert-billed'; end if;
  if c.status <> 'approved' then raise exception 'only an approved certificate can be billed' using errcode = '23514'; end if;
  if c.backcharge_total > 0 and (exists (select 1 from public.external_org_bindings b where b.org_id = v_org and b.status = 'active')
                                 or public.domain_externally_owned(v_org, 'procurement')) then
    raise exception 'this organisation records bills in its ERP; a certificate with backcharges waits for the ERP route to carry the deduction'
      using errcode = '42501', detail = 'erp-deduction-unsupported'; end if;
  select jsonb_agg(jsonb_build_object('boq_item_id', l.boq_item_id, 'quantity', l.measured_quantity, 'rate', l.rate) order by l.item_code),
         sum(l.amount) into v_lines, v_amount
    from public.subcontract_certificate_lines l where l.certificate_id = c.id;
  if v_lines is null or v_amount is distinct from c.gross then
    raise exception 'SPC_LINES_MISMATCH: the frozen lines do not add up to the certificate; billing is refused' using errcode = 'SC001'; end if;
  begin
    perform set_config('pmo.spc_transition', 'on', true);
    v_inv := public.capture_subcontract_vendor_invoice(
      p_procurement_id => c.procurement_id, p_status => 'Received', p_invoice_date => p_invoice_date, p_lines => v_lines,
      p_reference_number => p_reference_number,
      p_amount => case when btrim(coalesce(p_tax_treatment, '')) = 'inclusive' then v_amount + coalesce(p_tax_amount, 0) else v_amount end,
      p_notes => p_notes, p_tax_treatment => coalesce(p_tax_treatment, 'exclusive'), p_tax_amount => coalesce(p_tax_amount, 0),
      p_tax_rate => p_tax_rate, p_tax_template => p_tax_template);
    perform public.set_cost_attribution('vendor_bill', array[v_inv.id], c.work_order_id, v_inv.discipline_id);   -- 0951 §5
    perform set_config('pmo.spc_bill', 'on', true);
    update public.procurement_invoices set deduction_amount = c.backcharge_total, certificate_id = c.id where id = v_inv.id;
    perform set_config('pmo.spc_bill', '', true);
    update public.subcontract_certificates set status = 'billed', invoice_id = v_inv.id, billed_at = now(), bill_refusal = null, bill_refusal_at = null
     where id = c.id;
    perform set_config('pmo.spc_transition', '', true);
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    v_state := sqlstate;
    if v_state in ('SC001', 'SC002', '42501', '23514', '23505', 'P0002', '22023') then
      update public.subcontract_certificates set bill_refusal = left(v_msg, 500), bill_refusal_at = now() where id = c.id;
      return jsonb_build_object('status', 'refused', 'code', v_state, 'message', v_msg);
    end if;
    raise;
  end;
  perform public.log_audit('subcontract_certificate.bill', v_org, auth.uid(), c.id, jsonb_build_object(
    'invoice_id', v_inv.id, 'gross', c.gross, 'deduction', c.backcharge_total, 'payable', c.net));
  return jsonb_build_object('status', 'billed', 'invoice_id', v_inv.id, 'payable', c.net);
end $function$;
