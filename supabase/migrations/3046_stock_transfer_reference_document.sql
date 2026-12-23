-- 3046_stock_transfer_reference_document.sql — QA PMO-014: a stock transfer names the letter it follows.
--
-- stock_transfers.reference_document_id: an optional project document. reference_label: its number and title when the transfer was sent.
-- send_stock_transfer reads it from p_header, so the signature and the grants stay as they are.
-- Restated from the live definitions: send_stock_transfer (2886) and guard_stock_transfer (1306).
-- drops: send_stock_transfer(jsonb,jsonb,uuid,uuid) | "insert into public.stock_transfers (org_id, number, from_warehouse_id, to_warehouse_id, transit_warehouse_id, work_order_id, to_user_id, note, sent_by, client_request_id)" | also stores the reference document
-- drops: send_stock_transfer(jsonb,jsonb,uuid,uuid) | "values (v_org, v_num, v_from, v_to, v_transit, v_wo, v_recv, v_note, v_uid, p_client_request_id) returning * into t;" | also stores the reference document
-- Proven by supabase/tests/3046_stock_transfer_reference_document.test.sql.
-- Reverse: rollback/3046_stock_transfer_reference_document_down.sql.

alter table public.stock_transfers
  add column reference_document_id uuid references public.project_documents(id) on delete set null,
  add column reference_label text;
create index stock_transfers_reference_document_idx on public.stock_transfers (reference_document_id) where reference_document_id is not null;
comment on column public.stock_transfers.reference_document_id is 'The project document (usually a letter) this transfer follows; null = none named, or the document was deleted.';
comment on column public.stock_transfers.reference_label is 'The number and title of the reference document when the transfer was sent.';

create or replace function public.guard_stock_transfer() returns trigger
  language plpgsql set search_path = public as $$
begin
  -- 3046: an Admin may delete a register document that a transfer names. The link then empties, on a closed transfer too; the kept
  -- number and title stay. Nothing else may change in that update.
  if tg_op = 'UPDATE' and old.reference_document_id is not null and new.reference_document_id is null
     and to_jsonb(new) - 'reference_document_id' = to_jsonb(old) - 'reference_document_id'
     and not exists (select 1 from public.project_documents d where d.id = old.reference_document_id) then      -- mut:ref_unlink
    return new; end if;
  if tg_op = 'DELETE' then raise exception 'STK_IMMUTABLE: a transfer is never deleted' using errcode = 'P0001'; end if;
  if new.org_id is distinct from old.org_id or new.number is distinct from old.number or new.from_warehouse_id is distinct from old.from_warehouse_id
     or new.to_warehouse_id is distinct from old.to_warehouse_id or new.transit_warehouse_id is distinct from old.transit_warehouse_id
     or new.work_order_id is distinct from old.work_order_id or new.to_user_id is distinct from old.to_user_id
     or new.sent_by is distinct from old.sent_by or new.sent_at is distinct from old.sent_at
     or new.reference_document_id is distinct from old.reference_document_id or new.reference_label is distinct from old.reference_label  -- mut:ref_fixed
     or (old.send_document_id is not null and new.send_document_id is distinct from old.send_document_id) then
    raise exception 'STK_IMMUTABLE: the identity of a transfer cannot change' using errcode = 'P0001'; end if;
  if old.status in ('Closed', 'Cancelled') then raise exception 'STK_IMMUTABLE: a closed or cancelled transfer cannot change' using errcode = 'P0001'; end if;
  return new;
end $$;

create or replace function public.send_stock_transfer(p_header jsonb, p_lines jsonb, p_draft_id uuid default null,
                                                      p_client_request_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_from uuid; v_to uuid; v_wo uuid; v_note text; v_recv uuid; v_override boolean;
  v_draft public.stock_documents; v_lines jsonb; v_num text; v_transit uuid; t public.stock_transfers; v_doc uuid;
  v_dproj uuid; v_dkind text; v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status; v_sup boolean;
  v_ref uuid; v_ref_label text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if v_org is null then raise exception 'STK_NOT_FOUND: no organisation' using errcode = 'P0001'; end if;
  if public.stock_transfer_mode_of(v_org) <> 'two_step' then
    raise exception 'STK_TWO_STEP_OFF: two-step transfers are not turned on for your organisation' using errcode = 'P0001'; end if;
  perform public.stock_assert_standalone(v_org);
  if p_client_request_id is not null then
    select x.id into v_id from public.stock_transfers x where x.org_id = v_org and x.sent_by = v_uid and x.client_request_id = p_client_request_id;
    if v_id is not null then return v_id; end if;
  end if;
  v_recv := nullif(p_header->>'to_user_id', '')::uuid;
  v_note := nullif(btrim(p_header->>'note'), '');
  if p_draft_id is not null then                                                                         -- FR-TST-011
    select * into v_draft from public.stock_documents d where d.id = p_draft_id and d.org_id = v_org for update;
    if not found or v_draft.kind <> 'transfer' or v_draft.status <> 'Draft' or v_draft.two_step_id is not null then
      raise exception 'STK_NOT_FOUND: that is not a Draft transfer of your organisation' using errcode = 'P0001'; end if;
    v_from := v_draft.warehouse_id; v_to := v_draft.to_warehouse_id; v_wo := v_draft.work_order_id; v_note := coalesce(v_note, v_draft.note);
    select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'quantity', l.quantity) order by l.line_no) into v_lines
      from public.stock_document_lines l where l.document_id = v_draft.id;
  else
    v_from := (p_header->>'warehouse_id')::uuid; v_to := nullif(p_header->>'to_warehouse_id', '')::uuid;
    v_wo := nullif(p_header->>'work_order_id', '')::uuid;
    perform public.stock_validate_payload(v_org, 'transfer', jsonb_build_object('warehouse_id', v_from, 'to_warehouse_id', v_to), p_lines);
    select jsonb_agg(jsonb_build_object('item_id', e->>'item_id', 'quantity', (e->>'quantity')::numeric)) into v_lines from jsonb_array_elements(p_lines) e;
  end if;
  if exists (select 1 from public.stock_warehouses w where w.id in (v_from, v_to) and w.kind = 'transit') then
    raise exception 'STK_TRANSIT_LOCATION: a transit location is not a source or destination' using errcode = 'P0001'; end if;
  -- 2886: out of a site that has a keeper, the keeper sends. A site supervisor sends only from the site location of a work order
  -- they supervise that has no keeper at all (a return to the store, or a move to another work order's site), only to a location
  -- that has a keeper; that keeper receives it, so a named receiver must be one. Never an override.
  v_sup := not coalesce(public.role_rank(public.auth_role()) >= 50, false)
           and not exists (select 1 from public.stock_warehouse_keepers k where k.org_id = v_org and k.warehouse_id = v_from and k.user_id = v_uid)
           and not public.stock_default_keeper(v_org, v_from, v_uid)
           and not public.stock_location_has_keeper(v_org, v_from)                                      -- mut:ss_send_unkept_source
           and public.stock_supervises_site(v_from);                                                    -- mut:ss_send_arm
  if v_sup then
    v_override := false;
    if not public.stock_location_has_keeper(v_org, v_to) then                                           -- mut:ss_send_kept
      raise exception 'STK_NO_KEEPER: send it to a location that has a keeper: that keeper receives it' using errcode = 'P0001'; end if;
    if v_recv is not null and not (exists (select 1 from public.stock_warehouse_keepers k where k.org_id = v_org and k.warehouse_id = v_to and k.user_id = v_recv)
                                   or public.stock_default_keeper(v_org, v_to, v_recv)) then             -- mut:ss_send_receiver
      raise exception 'STK_RECEIVER_NOT_KEEPER: name the destination''s keeper as the receiver, or leave it to them' using errcode = 'P0001'; end if;
  else
    v_override := public.stock_assert_keeper(v_org, v_from, v_uid);
  end if;
  if v_recv is not null and not exists (select 1 from public.profiles p where p.id = v_recv and p.org_id = v_org and p.status = 'active') then
    raise exception 'STK_NOT_FOUND: the named receiver is not an active member of your organisation' using errcode = 'P0001'; end if;
  if v_recv is not null and v_recv = v_uid then                                                          -- mut:sender_not_receiver
    raise exception 'STK_SELF_RECEIVE: the person who sends a transfer cannot be named as its receiver' using errcode = 'P0001'; end if;
  if v_wo is not null then                                                                               -- validated now so a receive never fails on it late
    select w.org_id, w.project_id, w.status into v_wo_org, v_wo_project, v_wo_status from public.work_orders w where w.id = v_wo;
    select dw.project_id, dw.kind into v_dproj, v_dkind from public.stock_warehouses dw where dw.id = v_to;
    if v_dproj is null or v_dkind not in ('site', 'yard', 'staging') then
      raise exception 'COST_WO_NO_PROJECT: this record has no project, so it cannot name a work order' using errcode = '23514'; end if;
    if v_wo_org is distinct from v_org or v_wo_project is distinct from v_dproj then
      raise exception 'COST_WO_PROJECT: the work order belongs to another project' using errcode = '23514'; end if;
    if v_wo_status = 'Cancelled' then raise exception 'COST_WO_CANCELLED: the work order is cancelled' using errcode = '23514'; end if;
  end if;
  -- 3046: the letter or other project document this transfer follows. The sender may name only a document they can read in the
  -- register (the same organisation and category rule), and only one that is Issued or Approved. Its number and title are kept on
  -- the transfer, so the receiver and the printed note still say which letter it was.
  v_ref := nullif(p_header->>'reference_document_id', '')::uuid;
  if v_ref is not null then
    select concat_ws(' · ', nullif(btrim(d.code), ''), nullif(btrim(d.title), '')) into v_ref_label
      from public.project_documents d
     where d.id = v_ref and d.org_id = v_org                                                              -- mut:ref_org
       and d.status in ('Issued', 'Approved')                                                             -- mut:ref_status
       and public.document_category_visible(d.category_id, d.org_id);                                     -- mut:ref_category
    if not found then
      raise exception 'STK_REFERENCE_DOCUMENT: choose an Issued or Approved document that you can open' using errcode = 'P0001'; end if;
  end if;

  perform set_config('pmo.stock_system_write', 'on', true);
  v_num := public.next_procurement_doc_number(v_org, 'TST');
  insert into public.stock_warehouses (org_id, code, name, kind) values (v_org, 'TRN-' || v_num, 'In transit ' || v_num, 'transit') returning id into v_transit;
  insert into public.stock_transfers (org_id, number, from_warehouse_id, to_warehouse_id, transit_warehouse_id, work_order_id, to_user_id, note, sent_by, client_request_id, reference_document_id, reference_label)
  values (v_org, v_num, v_from, v_to, v_transit, v_wo, v_recv, v_note, v_uid, p_client_request_id, v_ref, v_ref_label) returning * into t;
  insert into public.stock_transfer_lines (org_id, transfer_id, line_no, item_id, qty_sent)
  select v_org, t.id, x.n::int, (x.e->>'item_id')::uuid, (x.e->>'quantity')::numeric from jsonb_array_elements(v_lines) with ordinality as x(e, n);
  perform set_config('pmo.stock_system_write', 'off', true);
  v_doc := public.stock_post_leg(t, 'transfer', v_from, v_transit, v_lines, null, null, p_draft_id);   -- mut:transit_carry (value carried to the transit location)
  update public.stock_transfers set send_document_id = v_doc where id = t.id returning * into t;
  if v_override then
    perform public.log_audit('stock.admin_post', v_org, v_uid, v_doc, jsonb_build_object('kind', 'transfer', 'warehouse_id', v_from, 'number', v_num));
  end if;
  perform public.log_audit('stock.transfer.send', v_org, v_uid, t.id, jsonb_build_object('number', v_num, 'from', v_from, 'to', v_to));
  return t.id;
end $$;
