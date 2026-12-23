-- 3048_list_orders_to_receive.sql — the orders that still have quantity left to receive, with their total, for the finance hub (#3358).
-- Who may read: an active member of the organisation who is an order-receiving purchaser, the same people who see ordered, received and
-- outstanding quantities in read_order_receiving(). Any other member is refused (RGO_READ_ROLE, 42501). With order receiving switched off
-- the read returns no rows. Orders are limited to the caller's organisation and to the spend the caller may see.
-- An order is listed while some line has a counted quantity below its ordered quantity. "Counted" is the sum read_order_receiving() uses:
-- receipts that are not cancelled in the accounting system and not reversed. A receipt recorded on the purchase page carries no lines,
-- so a live receipt with status Complete and no lines also takes the order out of the list. A Partial receipt without lines does not.
-- Lines not yet mapped to stock stay counted: the buyer maps them on the receiving page. The receiving page keeps using search_receiving_orders().
-- Columns: id, number, title, project_name, supplier_name, total_count. Names only, no price, no amount, no quantity.
-- Rollback: rollback/3048_list_orders_to_receive_down.sql. No table, policy or existing function changes.
create or replace function public.list_orders_to_receive(p_limit integer default 5)
returns table(id uuid, number text, title text, project_name text, supplier_name text, total_count bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_opm boolean := public.actor_built_in_role() is not distinct from 'operational_manager';
begin
  perform public.assert_not_light(); perform public.assert_is_active_member();
  if p_limit is null or p_limit < 1 or p_limit > 25 then raise exception 'invalid limit' using errcode = '22023'; end if;
  if not exists(select 1 from public.order_receiving_settings st where st.org_id = v_org and st.enabled) then return; end if;
  if not public.order_receiving_purchaser() then
    raise exception 'RGO_READ_ROLE: Receiving is for warehouse keepers and purchasing users.' using errcode = '42501';
  end if;
  return query
    with received as materialized (
      -- the counted quantity per line: the sum read_order_receiving() uses, read once for the organisation
      select rl.item_id, sum(rl.quantity) q
      from public.procurement_receipt_lines rl join public.procurement_receipts r on r.id = rl.receipt_id
        left join public.order_receiving_requests req on req.receipt_id = r.id left join public.order_receiving_reversals rev on rev.request_id = req.id
      where rl.org_id = v_org and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null and rev.request_id is null
      group by rl.item_id
    ), eligible as (
      select po.id as po_id, coalesce(po.po_number, p.po_number, p.title)::text as num, p.title::text as ttl,
             pr.name::text as pname, c.name::text as sname, po.created_at as created
      from public.purchase_orders po join public.procurements p on p.id = po.procurement_id
        left join public.projects pr on pr.id = p.project_id and pr.org_id = po.org_id
        left join public.companies c on c.id = p.vendor_id and c.org_id = po.org_id
      where po.org_id = v_org and po.status in ('Issued', 'Acknowledged') and po.erp_docstatus is null
        and p.status::text in ('Ordered', 'Received', 'Vendor Invoiced', 'Paid') and not p.is_subcontract and not p.record_only
        and exists(select 1 from public.order_receiving_settings s where s.org_id = po.org_id and s.enabled)
        -- the spend rule: only an Operational Manager is limited, so the others skip the per-order call
        and (not v_opm or public.actor_sees_spend(p.project_id, p.requested_by_id))
        -- a live Complete receipt without lines (recorded on the purchase page) means the goods are in
        and not exists(select 1 from public.procurement_receipts r
          left join public.order_receiving_requests req on req.receipt_id = r.id left join public.order_receiving_reversals rev on rev.request_id = req.id
          where r.procurement_id = p.id and r.org_id = po.org_id and r.status = 'Complete' and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
            and rev.request_id is null and not exists(select 1 from public.procurement_receipt_lines rl where rl.receipt_id = r.id))
        -- quantity left: a line whose counted quantity is below its ordered quantity (the read_order_receiving() rule)
        and exists(select 1 from public.procurement_items i left join received rc on rc.item_id = i.id
          where i.procurement_id = p.id and i.org_id = po.org_id and i.quantity > coalesce(rc.q, 0))
    )
    select e.po_id, e.num, e.ttl, e.pname, e.sname, count(*) over ()
    from eligible e order by e.created desc, e.po_id desc limit p_limit;
end $$;
revoke all on function public.list_orders_to_receive(integer) from public, anon;
grant execute on function public.list_orders_to_receive(integer) to authenticated;
