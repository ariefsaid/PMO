-- Rollback of 2974: restore the 1470 stock_insert_handover and the 2886 resolve_stock_transfer_shortfall; drop the new columns and RPCs.
-- Confirmations stored with no photo must be removed first (the restored shape needs both photos).
delete from public.stock_handover_confirmations where proof_type = 'in_app' and goods_photo_path is null;
drop function public.mrq_set_manifest_number(uuid, text);
alter table public.material_requests drop column manifest_number;
drop function public.resolve_stock_transfer_shortfall(uuid, text, text, text);
alter table public.stock_transfer_lines drop column short_reason_code;
alter table public.stock_handover_confirmations drop constraint stock_handover_shape;
alter table public.stock_handover_confirmations add constraint stock_handover_shape check (
     (proof_type = 'in_app' and goods_photo_path is not null and signer_photo_path is not null and paper_photo_path is null)
  or (proof_type = 'paper'  and paper_photo_path is not null and goods_photo_path is null and signer_photo_path is null));
drop function public.set_stock_receipt_photos_required(boolean);
drop function public.stock_receipt_photos_required_of(uuid);
alter table public.organizations drop column stock_receipt_photos_required;

create or replace function public.stock_insert_handover(p_t public.stock_transfers, p_conf jsonb) returns uuid
  language plpgsql volatile security definer set search_path = public as $$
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


create or replace function public.resolve_stock_transfer_shortfall(p_line uuid, p_resolution text, p_reason text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare t public.stock_transfers; l public.stock_transfer_lines; v_short numeric; v_lines jsonb; v_open boolean; v_tid uuid;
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
  -- 2886: a keeper of either end, the addressed receiver or an Admin settles a shortfall; being the sender alone does not (a
  -- site supervisor's send never comes back to them to settle).
  if not (public.stock_transfer_actor_ok(t, 'receive')
          or exists (select 1 from public.stock_warehouse_keepers k where k.org_id = t.org_id and k.user_id = auth.uid() and k.warehouse_id = t.from_warehouse_id)
          or public.stock_default_keeper(t.org_id, t.from_warehouse_id, auth.uid())) then                -- mut:ss_sender_settles
    raise exception 'STK_NOT_KEEPER: you do not keep either end of this transfer' using errcode = 'P0001'; end if;
  if p_resolution = 'written_off' and (not coalesce(public.role_rank(public.auth_role()) >= 50, false)) then                  -- mut:writeoff_admin
    raise exception 'STK_FORBIDDEN: only an Admin writes a shortfall off' using errcode = '42501'; end if;
  if p_resolution = 'written_off' and (nullif(btrim(p_reason), '') is null or length(p_reason) > 500) then
    raise exception 'STK_INVALID: a write-off needs a reason' using errcode = 'P0001'; end if;
  v_short := l.qty_sent - l.qty_counted;
  v_lines := jsonb_build_array(jsonb_build_object('item_id', l.item_id, 'quantity', v_short) ||
                               case when p_resolution = 'written_off' then jsonb_build_object('direction', 'out') else '{}'::jsonb end);
  if p_resolution = 'delivered' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.to_warehouse_id, v_lines, t.work_order_id, null);
  elsif p_resolution = 'returned' then perform public.stock_post_leg(t, 'transfer', t.transit_warehouse_id, t.from_warehouse_id, v_lines, null, null);
  else perform public.stock_post_leg(t, 'adjustment', t.transit_warehouse_id, null, v_lines, null, btrim(p_reason)); end if;
  update public.stock_transfer_lines set short_resolution = p_resolution, short_reason = nullif(btrim(p_reason), ''), short_resolved_by = auth.uid(), short_resolved_at = now()
   where id = l.id;
  select exists (select 1 from public.stock_transfer_lines x where x.transfer_id = t.id and x.qty_counted < x.qty_sent and x.short_resolution is null) into v_open;
  if not v_open then
    update public.stock_transfers set status = 'Closed' where id = t.id;
    perform public.stock_close_transit(t);
  end if;
  perform public.log_audit(case when p_resolution = 'written_off' then 'stock.transfer.write_off' else 'stock.transfer.shortfall' end, t.org_id, auth.uid(), t.id,
            jsonb_build_object('number', t.number, 'line_id', l.id, 'resolution', p_resolution, 'quantity', v_short, 'reason', nullif(btrim(p_reason), '')));
end $$;

grant execute on function public.resolve_stock_transfer_shortfall(uuid, text, text) to authenticated;
revoke all on function public.resolve_stock_transfer_shortfall(uuid, text, text) from public, anon;
