-- 2873_stock_reserved_figures_only.sql — speed (#3014): the stock screen asked get_stock_free_reserved for EVERY item-and-location pair
-- (3,831 rows, 1.5 MB, about 1 s in the database on the large-org seed) to show a figure that is only different from "on hand" where a
-- reservation exists. New third argument p_reserved_only (default false = the old rows): true returns only the pairs that hold an active
-- reservation; the screen takes every other pair's figures from the on-hand rows it already has (free = on hand, reserved 0).
-- The columns no screen read (item and location names, unit) are gone from both modes; the four figures and the holders are unchanged.
-- Who may call it, which organisation's rows it reads and the off switch are exactly as in 1317 (+ the light-account guard of 2710).
-- One pass over the reservations instead of a correlated lookup per pair. Proven by supabase/tests/2873_stock_reserved_figures_only.test.sql.
-- ── REVERSE: rollback/2873_stock_reserved_figures_only_down.sql.
drop function if exists public.get_stock_free_reserved(uuid, uuid);
drop function if exists public.get_stock_free_reserved(uuid, uuid, boolean);
create function public.get_stock_free_reserved(p_warehouse_id uuid default null, p_item_id uuid default null, p_reserved_only boolean default false) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_today date; v_rows jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not public.stock_reservations_on(v_org) then return '[]'::jsonb; end if;
  v_today := public.rsv_today(v_org);
  with res as (
    select r.id, r.item_id, r.warehouse_id, r.work_order_id, w.wo_number, w.title, r.expires_on,
           r.quantity - r.consumed_qty - r.released_qty as remaining
      from public.stock_reservations r join public.work_orders w on w.id = r.work_order_id
     where r.org_id = v_org and r.status = 'active' and (r.expires_on is null or r.expires_on >= v_today)         -- mut:rsv_org
       and w.status in ('Draft', 'Issued') and r.quantity - r.consumed_qty - r.released_qty > 0
       and (p_warehouse_id is null or r.warehouse_id = p_warehouse_id) and (p_item_id is null or r.item_id = p_item_id)
  ), held as (
    select x.item_id, x.warehouse_id, sum(x.remaining) as reserved,
           jsonb_agg(jsonb_build_object('reservation_id', x.id, 'work_order_id', x.work_order_id,
                                        'work_order_number', x.wo_number, 'work_order_title', x.title,
                                        'remaining_qty', trim_scale(x.remaining)::text, 'expires_on', x.expires_on)
                     order by x.title, x.id) as holders
      from res x group by x.item_id, x.warehouse_id
  ), pairs as (
    select h.item_id, h.warehouse_id, h.reserved, h.holders from held h
    union all
    select b.item_id, b.warehouse_id, 0::numeric, '[]'::jsonb from public.stock_balances b
     where not p_reserved_only and b.org_id = v_org and b.qty_on_hand > 0                                         -- mut:rsv_org
       and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id) and (p_item_id is null or b.item_id = p_item_id)
       and not exists (select 1 from held h where h.item_id = b.item_id and h.warehouse_id = b.warehouse_id)
  )
  -- Tenancy has three layers on purpose (res, the unreserved pairs and the final joins each carry the org); mut:rsv_org removes all of them.
  select coalesce(jsonb_agg(
           jsonb_build_object('item_id', p.item_id, 'warehouse_id', p.warehouse_id,
                              'qty_on_hand', trim_scale(coalesce(b.qty_on_hand, 0))::text, 'reserved_qty', trim_scale(p.reserved)::text,
                              'free_qty', trim_scale(greatest(0, coalesce(b.qty_on_hand, 0) - p.reserved))::text,
                              'short_by', trim_scale(greatest(0, p.reserved - coalesce(b.qty_on_hand, 0)))::text,
                              'reservations', p.holders)
           order by w.code, i.code), '[]'::jsonb)
    into v_rows
    from pairs p
    join public.stock_items i on i.id = p.item_id
    join public.stock_warehouses w on w.id = p.warehouse_id
    left join public.stock_balances b on b.item_id = p.item_id and b.warehouse_id = p.warehouse_id and b.org_id = v_org
   where i.org_id = v_org and w.org_id = v_org;                                                                  -- mut:rsv_org
  return v_rows;
end $$;
revoke all on function public.get_stock_free_reserved(uuid, uuid, boolean) from public, anon;
grant execute on function public.get_stock_free_reserved(uuid, uuid, boolean) to authenticated;
