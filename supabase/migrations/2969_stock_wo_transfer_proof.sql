-- 2969_stock_wo_transfer_proof.sql — #3141: the move form can take the signed paper before it posts.
-- The paper-check lives in stock_post_core for an issue under stock_handover_scope 'transfers_and_issues' with proof timing
-- 'before_posting'. A work-order transfer posts its issue half in the same transaction, so the paper must exist before that
-- post. Attachments need the stock document row first (the storage policy and the file-path guard both name its id), so the
-- move is written as a draft, the paper is attached to the draft issue, and the draft is then posted.
--   §1 stock_wo_transfers.posted_at: null while the move is a draft; existing rows were posted when written.
--   §2 the draft is not the final move yet: the pair check skips it and the row may be discarded while it has no posted_at.
--   §3 create_stock_wo_transfer_draft, post_stock_wo_transfer_draft and discard_stock_wo_transfer_draft.
-- The direct post_stock_wo_transfer is unchanged; its insert takes the posted_at default.
-- ── REVERSE: supabase/migrations/rollback/2969_stock_wo_transfer_proof_down.sql.

-- §1 -----------------------------------------------------------------------------------------------------
alter table public.stock_wo_transfers add column posted_at timestamptz;
update public.stock_wo_transfers set posted_at = created_at where posted_at is null;
alter table public.stock_wo_transfers alter column posted_at set default now();

-- §2 -----------------------------------------------------------------------------------------------------
-- A draft is not a finished move: it may be changed once (draft -> posted) by the system, or discarded by its author.
create or replace function public.guard_stock_wo_transfer() returns trigger
  language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and public.stock_system_write_on()
     and old.posted_at is null and new.posted_at is not null
     and (to_jsonb(new) - 'posted_at') = (to_jsonb(old) - 'posted_at') then
    return new;
  end if;
  if tg_op = 'DELETE' and public.stock_system_write_on() and old.posted_at is null then
    return old;
  end if;
  raise exception 'STK_IMMUTABLE: a work-order transfer cannot be changed or deleted; move the stock back instead' using errcode = 'P0001';
end $$;

-- The pair is proven only once the move is posted; a draft holds two drafts and no ledger row.
create or replace function public.check_stock_wo_transfer_pair(p_wot uuid) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.stock_wo_transfers; v_ok boolean;
begin
  select * into t from public.stock_wo_transfers where id = p_wot;
  -- An untouched draft has no posted half; a half posted outside the move must still prove the pair.
  if t.posted_at is null and not exists (select 1 from public.stock_documents d where d.wo_transfer_id = p_wot and d.status = 'Posted') then
    return;
  end if;
  v_ok := (select count(*) = 2 and count(*) filter (where d.kind = 'return' and d.work_order_id = t.from_work_order_id) = 1
                and count(*) filter (where d.kind = 'issue' and d.work_order_id = t.to_work_order_id) = 1
                and bool_and(d.status = 'Posted' and d.warehouse_id = t.warehouse_id and d.project_id = t.project_id and d.org_id = t.org_id)
            from public.stock_documents d where d.wo_transfer_id = p_wot);
  if coalesce(v_ok, false) then
    v_ok := not exists (
      select 1 from (select l.item_id, sum(case when d.kind = 'return' then l.quantity else -l.quantity end) as diff
                       from public.stock_document_lines l join public.stock_documents d on d.id = l.document_id
                      where d.wo_transfer_id = p_wot group by l.item_id) q where q.diff <> 0)
            and not exists (select 1 from public.stock_ledger g join public.stock_documents d on d.id = g.document_id
                             where d.wo_transfer_id = p_wot group by g.item_id, g.warehouse_id having sum(g.qty_delta) <> 0);
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'STK_WOT_INCOMPLETE: a work-order transfer needs its posted return and its posted issue, equal and at one location' using errcode = 'P0001'; end if;
end $$;

-- A move half posted on its own (the ordinary document post) is refused at commit: a WOT posts both halves or none.
create or replace function public.trg_stock_document_wo_transfer_post() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.wo_transfer_id is not null and new.status = 'Posted' then
    perform public.check_stock_wo_transfer_pair(new.wo_transfer_id);
  end if;
  return null;
end $$;
revoke all on function public.trg_stock_document_wo_transfer_post() from public, anon, authenticated;
create constraint trigger stock_document_wo_transfer_post_check
  after update of status on public.stock_documents
  deferrable initially deferred for each row
  -- Only a work-order move that posts queues a commit-time check; every other stock document queues nothing.
  when (new.wo_transfer_id is not null and new.status = 'Posted')
  execute function public.trg_stock_document_wo_transfer_post();

-- §3 -----------------------------------------------------------------------------------------------------
create or replace function public.create_stock_wo_transfer_draft(p_header jsonb, p_lines jsonb, p_client_request_id uuid default null)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_iss_id uuid; v_wh uuid; v_a uuid; v_b uuid; v_proj uuid; v_occ date; v_note text; v_disc uuid;
  a_org uuid; a_proj uuid; a_st public.work_order_status; b_org uuid; b_proj uuid; b_st public.work_order_status;
  v_wh_kind text; v_wh_proj uuid; v_wh_org uuid;
  e jsonb; s record; v_item uuid; v_q numeric; v_held numeric; v_left numeric; v_take numeric; v_seen uuid[] := '{}';
  v_ret_lines jsonb := '[]'::jsonb; v_iss_lines jsonb := '[]'::jsonb; v_simple jsonb := '[]'::jsonb;
  v_boq uuid; v_boqs uuid[]; v_discs text[] := '{}'; v_num text; v_wot public.stock_wo_transfers;
  v_ret public.stock_documents; v_iss public.stock_documents;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if v_org is null then raise exception 'STK_NOT_FOUND: no organisation' using errcode = 'P0001'; end if;
  if not public.stock_wo_transfers_on(v_org) then
    raise exception 'STK_WOT_OFF: work-order transfers are not turned on for your organisation' using errcode = 'P0001'; end if;
  if p_client_request_id is not null then                                                               -- replay returns the original
    select x.* into v_wot from public.stock_wo_transfers x where x.org_id = v_org and x.created_by = v_uid and x.client_request_id = p_client_request_id;
    v_id := v_wot.id;
    if v_id is not null then
      select d.id into v_iss_id from public.stock_documents d where d.wo_transfer_id = v_id and d.kind = 'issue';
      return jsonb_build_object('transfer_id', v_id, 'issue_document_id', v_iss_id, 'posted', v_wot.posted_at is not null);
    end if;
  end if;
  perform public.stock_assert_standalone(v_org);
  v_wh := nullif(p_header->>'warehouse_id', '')::uuid;
  v_a := nullif(p_header->>'from_work_order_id', '')::uuid;
  v_b := nullif(p_header->>'to_work_order_id', '')::uuid;
  v_disc := nullif(p_header->>'discipline_id', '')::uuid;
  v_note := nullif(btrim(p_header->>'note'), '');
  if v_wh is null or v_a is null or v_b is null then
    raise exception 'STK_INVALID: name the location and both work orders' using errcode = 'P0001'; end if;
  if v_a = v_b then raise exception 'STK_INVALID: the two work orders must be different' using errcode = 'P0001'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'STK_INVALID: a transfer needs 1 to 200 lines' using errcode = 'P0001'; end if;
  for e in select x from jsonb_array_elements(p_lines) as x loop                                        -- one line per item
    v_item := nullif(e->>'item_id', '')::uuid;
    if v_item is null or v_item = any (v_seen) then raise exception 'STK_INVALID: name each item once' using errcode = 'P0001'; end if;
    v_seen := v_seen || v_item;
    v_simple := v_simple || jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', e->'quantity'));
  end loop;
  perform public.stock_validate_payload(v_org, 'return', jsonb_build_object('warehouse_id', v_wh), v_simple);

  select w.org_id, w.project_id, w.status into a_org, a_proj, a_st from public.work_orders w where w.id = v_a;
  select w.org_id, w.project_id, w.status into b_org, b_proj, b_st from public.work_orders w where w.id = v_b;
  if a_org is distinct from v_org or b_org is distinct from v_org then
    raise exception 'STK_NOT_FOUND: a work order is not in your organisation' using errcode = 'P0001'; end if;
  if a_proj is distinct from b_proj then
    raise exception 'STK_WOT_PROJECT: both work orders must belong to the same project' using errcode = 'P0001'; end if;
  v_proj := a_proj;
  if a_st = 'Cancelled' or b_st = 'Cancelled' then
    raise exception 'COST_WO_CANCELLED: the work order is cancelled' using errcode = '23514'; end if;
  select w.kind, w.project_id, w.org_id into v_wh_kind, v_wh_proj, v_wh_org from public.stock_warehouses w where w.id = v_wh;
  if v_wh_kind not in ('site', 'yard', 'staging') or v_wh_proj is distinct from v_proj or v_wh_org is distinct from v_org then
    raise exception 'STK_WOT_LOCATION: the stock must sit at a site, yard or staging location of the work orders'' project' using errcode = 'P0001'; end if;
  perform public.stock_assert_keeper(v_org, v_wh, v_uid);
  v_occ := coalesce(nullif(p_header->>'occurred_on', '')::date, public.stock_org_today(v_org));
  perform public.stock_assert_dates(v_org, v_occ);

  perform 1 from public.stock_document_lines sl join public.stock_documents sd on sd.id = sl.document_id
   where sd.kind = 'issue' and sd.status = 'Posted' and sd.work_order_id = v_a and sd.org_id = v_org and sl.item_id = any (v_seen)
   order by sl.id for no key update of sl;
  for e in select x from jsonb_array_elements(p_lines) as x loop
    v_item := (e->>'item_id')::uuid;  v_q := (e->>'quantity')::numeric;
    select coalesce(sum(s2.remaining_qty), 0) into v_held from public.stock_wo_issue_sources(v_org, v_a, v_item) s2;
    if v_q > v_held then
      raise exception 'STK_WOT_EXCEEDS: the work order holds % of this item, requested %', trim_scale(v_held)::text, trim_scale(v_q)::text
        using errcode = 'P0001', detail = jsonb_build_object('held', trim_scale(v_held)::text, 'requested', trim_scale(v_q)::text)::text; end if;
    v_left := v_q;  v_boqs := '{}';
    for s in select * from public.stock_wo_issue_sources(v_org, v_a, v_item) loop
      exit when v_left <= 0;
      v_take := least(v_left, s.remaining_qty);
      v_ret_lines := v_ret_lines || jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', v_take, 'source_line_id', s.source_line_id));
      v_boqs := v_boqs || s.boq_item_id;
      v_discs := v_discs || coalesce(s.discipline_id::text, '-');
      v_left := v_left - v_take;
    end loop;
    v_boq := coalesce(nullif(e->>'boq_item_id', '')::uuid,
                      case when (select count(distinct x) from unnest(v_boqs) x) = 1 then v_boqs[1] end);
    if v_boq is null then
      raise exception 'STK_BOQ_MISMATCH: name the work item for each line (the returned lines have more than one)' using errcode = 'P0001'; end if;
    v_iss_lines := v_iss_lines || jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', v_q, 'boq_item_id', v_boq));
  end loop;

  v_num := public.next_procurement_doc_number(v_org, 'WOT');
  insert into public.stock_wo_transfers (org_id, number, project_id, warehouse_id, from_work_order_id, to_work_order_id, note, occurred_on, client_request_id, created_by, posted_at)
  values (v_org, v_num, v_proj, v_wh, v_a, v_b, v_note, v_occ, p_client_request_id, v_uid, null) returning * into v_wot;

  perform set_config('pmo.stock_system_write', 'on', true);
  insert into public.stock_documents (org_id, number, kind, warehouse_id, project_id, work_order_id, discipline_id, note, occurred_on, created_by, wo_transfer_id)
  values (v_org, public.next_procurement_doc_number(v_org, public.stock_doc_prefix('return')), 'return', v_wh, v_proj, v_a,
          case when (select count(distinct x) from unnest(v_discs) x) = 1 and v_discs[1] <> '-' then v_discs[1]::uuid end, v_note, v_occ, v_uid, v_wot.id)
  returning * into v_ret;
  perform public.stock_insert_lines(v_ret, v_ret_lines);
  insert into public.stock_documents (org_id, number, kind, warehouse_id, project_id, work_order_id, discipline_id, note, occurred_on, created_by, wo_transfer_id)
  values (v_org, public.next_procurement_doc_number(v_org, public.stock_doc_prefix('issue')), 'issue', v_wh, v_proj, v_b, v_disc, v_note, v_occ, v_uid, v_wot.id)
  returning * into v_iss;
  perform public.stock_insert_lines(v_iss, v_iss_lines);
  perform set_config('pmo.stock_system_write', 'off', true);

  return jsonb_build_object('transfer_id', v_wot.id, 'issue_document_id', v_iss.id, 'posted', false);
end $$;
revoke all on function public.create_stock_wo_transfer_draft(jsonb, jsonb, uuid) from public, anon;
grant execute on function public.create_stock_wo_transfer_draft(jsonb, jsonb, uuid) to authenticated;

create or replace function public.post_stock_wo_transfer_draft(p_transfer_id uuid, p_file jsonb default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  t public.stock_wo_transfers; v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
  v_ret public.stock_documents; v_iss public.stock_documents;
  v_file_id uuid; v_path text; v_label text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null then raise exception 'STK_NOT_FOUND: no organisation' using errcode = 'P0001'; end if;
  if not public.stock_wo_transfers_on(v_org) then
    raise exception 'STK_WOT_OFF: work-order transfers are not turned on for your organisation' using errcode = 'P0001'; end if;
  perform public.stock_assert_standalone(v_org);
  select * into t from public.stock_wo_transfers x where x.id = p_transfer_id and x.org_id = v_org for update;
  if not found then raise exception 'STK_NOT_FOUND: the work-order transfer is not in your organisation' using errcode = 'P0001'; end if;
  if t.posted_at is not null then return t.id; end if;                                                   -- replay-safe
  select * into v_ret from public.stock_documents d where d.wo_transfer_id = t.id and d.kind = 'return' for update;
  select * into v_iss from public.stock_documents d where d.wo_transfer_id = t.id and d.kind = 'issue' for update;
  if v_ret.id is null or v_iss.id is null then
    raise exception 'STK_WOT_INCOMPLETE: the draft move is missing a half' using errcode = 'P0001'; end if;
  if v_ret.status <> 'Draft' or v_iss.status <> 'Draft' then
    raise exception 'STK_IMMUTABLE: the draft move has already been posted or cancelled' using errcode = 'P0001'; end if;
  if p_file is not null then
    v_file_id := nullif(p_file->>'id', '')::uuid;
    v_path := nullif(btrim(p_file->>'file_path'), '');
    v_label := nullif(btrim(p_file->>'label'), '');
    if v_file_id is null or v_path is null then
      raise exception 'STK_INVALID: the attached paper needs its file' using errcode = 'P0001'; end if;
    insert into public.stock_document_files (id, org_id, document_id, file_path, label, uploaded_by)
    values (v_file_id, v_org, v_iss.id, v_path, v_label, v_uid);
  end if;
  perform public.stock_post_core(v_ret.id);
  perform public.stock_post_core(v_iss.id);
  perform set_config('pmo.stock_system_write', 'on', true);
  update public.stock_wo_transfers set posted_at = now() where id = t.id;
  perform public.check_stock_wo_transfer_pair(t.id);
  perform set_config('pmo.stock_system_write', 'off', true);
  perform public.log_audit('stock.wo_transfer', v_org, v_uid, t.id,
    jsonb_build_object('number', t.number, 'from_work_order_id', t.from_work_order_id, 'to_work_order_id', t.to_work_order_id, 'warehouse_id', t.warehouse_id));
  return t.id;
end $$;
revoke all on function public.post_stock_wo_transfer_draft(uuid, jsonb) from public, anon;
grant execute on function public.post_stock_wo_transfer_draft(uuid, jsonb) to authenticated;

-- A draft that was never posted leaves no half-written move behind.
create or replace function public.discard_stock_wo_transfer_draft(p_transfer_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare t public.stock_wo_transfers; v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null then raise exception 'STK_NOT_FOUND: no organisation' using errcode = 'P0001'; end if;
  select * into t from public.stock_wo_transfers x where x.id = p_transfer_id and x.org_id = v_org for update;
  if not found then return; end if;
  if t.posted_at is not null then
    raise exception 'STK_IMMUTABLE: a posted move cannot be discarded; move the stock back instead' using errcode = 'P0001'; end if;
  if t.created_by <> auth.uid() and not coalesce(public.role_rank(public.auth_role()) >= 50, false) then
    raise exception 'STK_FORBIDDEN: only the author or an Admin discards a draft move' using errcode = '42501'; end if;
  perform set_config('pmo.stock_system_write', 'on', true);
  delete from public.stock_document_files where document_id in (select d.id from public.stock_documents d where d.wo_transfer_id = t.id);
  delete from public.stock_document_lines where document_id in (select d.id from public.stock_documents d where d.wo_transfer_id = t.id);
  delete from public.stock_documents where wo_transfer_id = t.id;
  delete from public.stock_wo_transfers where id = t.id;
  perform set_config('pmo.stock_system_write', 'off', true);
end $$;
revoke all on function public.discard_stock_wo_transfer_draft(uuid) from public, anon;
grant execute on function public.discard_stock_wo_transfer_draft(uuid) to authenticated;
