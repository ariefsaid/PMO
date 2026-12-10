-- 2974_receipt_photos_shortfall_reason_manifest.sql (#3103). Proven by supabase/tests/2974_receipt_photos_shortfall_reason_manifest.test.sql.
--   §1 organisation setting stock_receipt_photos_required (default true = today): whether an in-app receipt confirmation needs its two
--      photos. The send stage keeps both photos always. An Admin writes it through set_stock_receipt_photos_required; a signed-in member
--      reads it through the organisation row. The table shape now allows an in-app confirmation with neither photo; one photo alone stays refused.
--   §2 a shortfall takes a reason from a list: stock_transfer_lines.short_reason_code, written by resolve_stock_transfer_shortfall (2886
--      body plus one parameter). The free-text reason stays as the detail.
--   §3 a delivery note shows its manifest number: material_requests.manifest_number, written by mrq_set_manifest_number for the keeper of the
--      transfer's source location (the same test that posts the transfer, stock_assert_keeper).
-- No right is widened: every new writer reuses an existing test. Default state = today's behaviour.
-- REVERSE: rollback/2974_receipt_photos_shortfall_reason_manifest_down.sql

-- §1 ---------------------------------------------------------------------------------------------------
alter table public.organizations add column stock_receipt_photos_required boolean not null default true;

create or replace function public.stock_receipt_photos_required_of(p_org uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select o.stock_receipt_photos_required from public.organizations o where o.id = p_org), true) $$;
revoke all on function public.stock_receipt_photos_required_of(uuid) from public, anon, authenticated;

create or replace function public.set_stock_receipt_photos_required(p_required boolean) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_old boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not coalesce(public.role_rank(public.auth_role()) >= 50, false) then                          -- mut:photos_admin
    raise exception 'STK_FORBIDDEN: only an Admin changes the receipt photo rule' using errcode = '42501'; end if;
  if p_required is null then raise exception 'STK_INVALID: say whether the receipt photos are required' using errcode = 'P0001'; end if;
  select o.stock_receipt_photos_required into v_old from public.organizations o where o.id = v_org for update;
  if v_old = p_required then return v_old; end if;
  update public.organizations set stock_receipt_photos_required = p_required where id = v_org;
  perform public.log_audit('stock.receipt_photos_required', v_org, auth.uid(), v_org, jsonb_build_object('from', v_old, 'to', p_required));
  return p_required;
end $$;
revoke all on function public.set_stock_receipt_photos_required(boolean) from public, anon;
grant execute on function public.set_stock_receipt_photos_required(boolean) to authenticated;

alter table public.stock_handover_confirmations drop constraint stock_handover_shape;
alter table public.stock_handover_confirmations add constraint stock_handover_shape check (
     (proof_type = 'in_app' and (goods_photo_path is null) = (signer_photo_path is null) and paper_photo_path is null)
  or (proof_type = 'paper'  and paper_photo_path is not null and goods_photo_path is null and signer_photo_path is null));

-- The 1470 body plus one test: the stored stage and proof decide whether the two photos are needed.
create or replace function public.stock_insert_handover(p_t public.stock_transfers, p_conf jsonb) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_stage text; v_type text; v_kind text; v_name text; v_counts jsonb; v_uid uuid := auth.uid();
begin
  if p_conf is null or jsonb_typeof(p_conf) <> 'object' then raise exception 'STK_INVALID: the confirmation is malformed' using errcode = 'P0001'; end if;
  v_id := coalesce(nullif(p_conf->>'id', '')::uuid, gen_random_uuid());
  v_stage := p_conf->>'stage'; v_type := coalesce(nullif(p_conf->>'proof_type', ''), 'in_app'); v_kind := coalesce(nullif(p_conf->>'signer_kind', ''), 'account');
  if v_stage not in ('send', 'receive') or v_type not in ('in_app', 'paper') or v_kind not in ('account', 'guest') then
    raise exception 'STK_INVALID: the confirmation names an unknown stage, proof or signer' using errcode = 'P0001'; end if;
  -- The stored values decide: an account signer on an in-app proof at the receive stage is the person recording it.
  if v_stage = 'receive' and v_kind = 'account' and v_type = 'in_app' then
    perform public.stock_assert_not_self_receive(p_t);
  end if;
  -- 2974: an in-app confirmation carries both photos, except at the receive stage of an organisation that waived them.
  if v_type = 'in_app' and (nullif(p_conf->>'goods_photo_path', '') is null or nullif(p_conf->>'signer_photo_path', '') is null)
     and not (nullif(p_conf->>'goods_photo_path', '') is null and nullif(p_conf->>'signer_photo_path', '') is null
              and v_stage = 'receive' and not public.stock_receipt_photos_required_of(p_t.org_id)) then   -- mut:photos_rule
    raise exception 'STK_PHOTOS_REQUIRED: attach both photos to confirm this handover' using errcode = 'P0001'; end if;
  if p_t.status = 'Cancelled' then raise exception 'STK_INVALID: a cancelled transfer takes no confirmation' using errcode = 'P0001'; end if;
  if v_stage = 'receive' and exists (select 1 from public.stock_transfer_lines l where l.transfer_id = p_t.id and l.qty_counted is null) then
    raise exception 'STK_INVALID: a receive confirmation needs the count first' using errcode = 'P0001'; end if;
  if v_kind = 'guest' then v_name := btrim(coalesce(p_conf->>'signer_name', ''));
  else select p.full_name into v_name from public.profiles p where p.id = v_uid; end if;
  select jsonb_agg(jsonb_build_object('line_id', l.id, 'item_id', l.item_id,
                                      'quantity', case when v_stage = 'send' then l.qty_sent else l.qty_counted end) order by l.line_no)
    into v_counts from public.stock_transfer_lines l where l.transfer_id = p_t.id;
  insert into public.stock_handover_confirmations (id, org_id, transfer_id, stage, proof_type, signer_kind, signer_name, signer_user_id, recorded_by,
                                                   counts, goods_photo_path, signer_photo_path, paper_photo_path)
  values (v_id, p_t.org_id, p_t.id, v_stage, v_type, v_kind, coalesce(v_name, ''), case when v_kind = 'account' then v_uid end, v_uid, v_counts,
          nullif(p_conf->>'goods_photo_path', ''), nullif(p_conf->>'signer_photo_path', ''), nullif(p_conf->>'paper_photo_path', ''));
  perform public.log_audit('stock.handover', p_t.org_id, v_uid, p_t.id,
            jsonb_build_object('confirmation_id', v_id, 'stage', v_stage, 'proof_type', v_type, 'signer_kind', v_kind));
  return v_id;
end $$;

-- §2 ---------------------------------------------------------------------------------------------------
alter table public.stock_transfer_lines add column short_reason_code text
  check (short_reason_code is null or short_reason_code in ('damaged', 'not_loaded', 'miscounted', 'lost_in_transit', 'other'));

-- The 2886 body with a fourth parameter, p_reason_code. A write-off needs a reason text or a code.
drop function public.resolve_stock_transfer_shortfall(uuid, text, text);
create function public.resolve_stock_transfer_shortfall(p_line uuid, p_resolution text, p_reason text default null, p_reason_code text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare t public.stock_transfers; l public.stock_transfer_lines; v_short numeric; v_lines jsonb; v_open boolean; v_tid uuid; v_note text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select x.transfer_id into v_tid from public.stock_transfer_lines x where x.id = p_line and x.org_id = public.auth_org_id();
  if v_tid is null then raise exception 'STK_NOT_FOUND: the line is not in your organisation' using errcode = 'P0001'; end if;
  t := public.stock_lock_transfer(v_tid, true);
  select * into l from public.stock_transfer_lines x where x.id = p_line for update;
  if t.status <> 'Received' or l.qty_counted is null or l.qty_counted >= l.qty_sent or l.short_resolution is not null then
    raise exception 'STK_INVALID: there is no open shortfall on this line' using errcode = 'P0001'; end if;
  if p_resolution is null or p_resolution not in ('delivered', 'returned', 'written_off') then
    raise exception 'STK_INVALID: resolve a shortfall as delivered, returned or written_off' using errcode = 'P0001'; end if;
  if p_reason_code is not null and p_reason_code not in ('damaged', 'not_loaded', 'miscounted', 'lost_in_transit', 'other') then
    raise exception 'STK_INVALID: pick a shortfall reason from the list' using errcode = 'P0001'; end if;      -- mut:reason_list
  if not (public.stock_transfer_actor_ok(t, 'receive')
          or exists (select 1 from public.stock_warehouse_keepers k where k.org_id = t.org_id and k.user_id = auth.uid() and k.warehouse_id = t.from_warehouse_id)
          or public.stock_default_keeper(t.org_id, t.from_warehouse_id, auth.uid())) then
    raise exception 'STK_NOT_KEEPER: you do not keep either end of this transfer' using errcode = 'P0001'; end if;
  if p_resolution = 'written_off' and (not coalesce(public.role_rank(public.auth_role()) >= 50, false)) then
    raise exception 'STK_FORBIDDEN: only an Admin writes a shortfall off' using errcode = '42501'; end if;
  v_note := coalesce(nullif(btrim(p_reason), ''), p_reason_code);
  if p_resolution = 'written_off' and (v_note is null or length(v_note) > 500) then
    raise exception 'STK_INVALID: a write-off needs a reason' using errcode = 'P0001'; end if;
  v_short := l.qty_sent - l.qty_counted;
  v_lines := jsonb_build_array(jsonb_build_object('item_id', l.item_id, 'quantity', v_short) ||
                               case when p_resolution = 'written_off' then jsonb_build_object('direction', 'out') else '{}'::jsonb end);
  if p_resolution = 'delivered' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.to_warehouse_id, v_lines, t.work_order_id, null);
  elsif p_resolution = 'returned' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.from_warehouse_id, v_lines, null, null);
  else perform public.stock_post_leg(t, 'adjustment', t.transit_warehouse_id, null, v_lines, null, v_note); end if;
  update public.stock_transfer_lines set short_resolution = p_resolution, short_reason = case when p_resolution = 'written_off' then v_note else nullif(btrim(p_reason), '') end, short_reason_code = p_reason_code,
         short_resolved_by = auth.uid(), short_resolved_at = now()
   where id = l.id;
  select exists (select 1 from public.stock_transfer_lines x where x.transfer_id = t.id and x.qty_counted < x.qty_sent and x.short_resolution is null) into v_open;
  if not v_open then
    update public.stock_transfers set status = 'Closed' where id = t.id;
    perform public.stock_close_transit(t);
  end if;
  perform public.log_audit(case when p_resolution = 'written_off' then 'stock.transfer.write_off' else 'stock.transfer.shortfall' end, t.org_id, auth.uid(), t.id,
            jsonb_build_object('number', t.number, 'line_id', l.id, 'resolution', p_resolution, 'quantity', v_short, 'reason', nullif(btrim(p_reason), ''), 'reason_code', p_reason_code));
end $$;
revoke all on function public.resolve_stock_transfer_shortfall(uuid, text, text, text) from public, anon;
grant execute on function public.resolve_stock_transfer_shortfall(uuid, text, text, text) to authenticated;

-- §3 ---------------------------------------------------------------------------------------------------
alter table public.material_requests add column manifest_number text
  check (manifest_number is null or length(btrim(manifest_number)) between 1 and 60);

create or replace function public.mrq_set_manifest_number(p_request uuid, p_manifest text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.material_requests; v_wh uuid; v_new text := nullif(btrim(p_manifest), '');
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into r from public.material_requests x where x.id = p_request and x.org_id = public.auth_org_id();
  if not found then raise exception 'MRQ_NOT_FOUND: the request is not in your organisation' using errcode = 'P0001'; end if;
  if r.transfer_document_id is null then
    raise exception 'MRQ_INVALID: the manifest number is set once the request has its transfer' using errcode = 'P0001'; end if;
  if v_new is not null and length(v_new) > 60 then raise exception 'MRQ_INVALID: the manifest number is 60 characters at most' using errcode = 'P0001'; end if;
  select d.warehouse_id into v_wh from public.stock_documents d where d.id = r.transfer_document_id and d.org_id = r.org_id;
  perform public.stock_assert_keeper(r.org_id, v_wh, auth.uid());                                        -- mut:manifest_keeper
  update public.material_requests set manifest_number = v_new where id = r.id;
end $$;
revoke all on function public.mrq_set_manifest_number(uuid, text) from public, anon;
grant execute on function public.mrq_set_manifest_number(uuid, text) to authenticated;
