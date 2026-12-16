-- 3014_search_receiving_orders.sql — a paged, searchable read of the orders a caller may receive against (#3551).
-- It also returns the purchase's title (already part of the label when an order has no number, and a plain name, never a price), so two
-- look-alike orders read apart and a person can search by the familiar name. The owner approved the project name and the supplier
-- name too (names only: no ids, contacts, balances or prices), each joined inside the order's own organisation.
-- list_receiving_orders() returns one argumentless jsonb value that a client cannot page, so a long order list cannot be searched.
-- This read returns the SAME orders for the SAME callers: its guards and its eligibility predicate are the 2952 definition of
-- list_receiving_orders(), unchanged. It adds only a literal, case-insensitive search over the existing label, a stable order,
-- a page of 25 (the 26th row tells the client there is more) and a one-row lookup by id for a saved selection.
-- Rollback: rollback/3014_search_receiving_orders_down.sql. No table, policy or existing function changes.
create or replace function public.search_receiving_orders(p_query text default null, p_offset integer default 0, p_order_id uuid default null)
returns table(id uuid, number text, title text, project_name text, supplier_name text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.assert_not_light(); perform public.assert_is_active_member();
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'invalid offset' using errcode = '22023'; end if;
  if char_length(v_q) > 200 then raise exception 'the search text is too long' using errcode = '22023'; end if;
  -- The same caller gate as list_receiving_orders().
  if not public.order_receiving_purchaser() and not public.actor_holds_job_role('storekeeper') and not exists
    (select 1 from public.stock_warehouse_keepers k where k.org_id = public.auth_org_id() and k.user_id = auth.uid()) then return; end if;
  return query
    select po.id, coalesce(po.po_number, p.po_number, p.title)::text as number, p.title::text as title,
           pr.name::text as project_name, c.name::text as supplier_name
    from public.purchase_orders po join public.procurements p on p.id = po.procurement_id
      left join public.projects pr on pr.id = p.project_id and pr.org_id = po.org_id
      left join public.companies c on c.id = p.vendor_id and c.org_id = po.org_id
    where po.org_id = public.auth_org_id() and po.status in ('Issued', 'Acknowledged') and po.erp_docstatus is null
      and p.status::text in ('Ordered', 'Received', 'Vendor Invoiced', 'Paid') and not p.is_subcontract and not p.record_only
      and exists(select 1 from public.order_receiving_settings s where s.org_id = po.org_id and s.enabled)
      and public.actor_sees_spend(p.project_id, p.requested_by_id)                                   -- mut:opm_recv_list
      and (p_order_id is null or po.id = p_order_id)
      -- literal match (position, not LIKE): a percent, underscore or backslash in the text is an ordinary character
      and (p_order_id is not null or v_q = ''
        or position(v_q in lower(coalesce(po.po_number, p.po_number, p.title))) > 0
        or position(v_q in lower(coalesce(p.title, ''))) > 0
        or position(v_q in lower(coalesce(pr.name, ''))) > 0
        or position(v_q in lower(coalesce(c.name, ''))) > 0)
    order by po.created_at desc, po.id desc
    offset case when p_order_id is null then p_offset else 0 end
    limit case when p_order_id is null then 26 else 1 end;
end $$;
revoke all on function public.search_receiving_orders(text, integer, uuid) from public, anon;
grant execute on function public.search_receiving_orders(text, integer, uuid) to authenticated;
