-- 3072_receiving_order_search_cheaper.sql: the order search for receiving stops early when receiving is off.
-- The search read every order of the organisation and checked the receiving switch last. The switch is now checked first.
-- The same orders come back for the same callers. Every line of the previous body is kept.
-- Rollback: rollback/3072_receiving_order_search_cheaper_down.sql.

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
  -- 3072: an organisation that has not turned order receiving on has no orders to list, so the read stops before it reads any order.
  if not exists (select 1 from public.order_receiving_settings s where s.org_id = public.auth_org_id() and s.enabled) then return; end if;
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
