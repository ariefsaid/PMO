-- #3191: a work order's scope lines show the rate that applies. The contract line's own rate is already read with the line; the
-- AREA rate of a line (boq_item_area_rates, readable only to who writes revenue) is not, so this read returns the area rates of the
-- lines on ONE work order, for the work order's own area, to whoever the existing price gate admits (actor_may_see_prices(): everyone
-- while the organisation does not hide prices, else the built-in roles holding sees_prices, e.g. the Lead Engineer). It adds no right:
-- the table's own policy is unchanged, and a person the gate refuses gets no row.
-- Rollback: rollback/2838_work_order_scope_rates_down.sql
create function public.work_order_scope_area_rates(p_work_order uuid)
returns table (boq_item_id uuid, rate text)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  if not coalesce(public.actor_may_see_prices(), false) then return; end if;                 -- mut:wsr_price_gate
  return query
  select r.boq_item_id, r.rate::text
    from public.work_orders w
    join public.work_order_lines l on l.work_order_id = w.id
    join public.boq_item_area_rates r on r.boq_item_id = l.boq_item_id and r.area_id = w.area_id   -- mut:wsr_area_join
   where w.id = p_work_order
     and w.org_id = (select public.auth_org_id())                                           -- mut:wsr_org
     and (select public.is_active_member());
end
$$;
revoke all on function public.work_order_scope_area_rates(uuid) from public, anon;
grant execute on function public.work_order_scope_area_rates(uuid) to authenticated;
