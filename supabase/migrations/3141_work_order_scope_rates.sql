-- 3141_work_order_scope_rates.sql — #3191: a work order's scope lines show the rate that applies and the line value.
-- One read returns both rates of each line on ONE work order: the line's rate for the work order's own area (boq_item_area_rates) and the
-- line's contract rate. The screen takes the area rate, else the contract rate, and multiplies it by the allocated quantity.
-- Who receives a row: whoever the existing price gate admits (actor_may_see_prices, newest body in 2223_receiving_price_boundary.sql),
-- in the work order's own organisation. Anyone else receives no row, so neither rate leaves the database through this read.
-- It adds no right: no policy, no grant on a table and no other function changes. New function; it replaces none.
-- A line priced from the rate catalogue has no area rate (2132, dsr_line_rate), so one left from before is not returned.
-- Rollback: supabase/migrations/rollback/3141_work_order_scope_rates_down.sql.
-- Proven by supabase/tests/3141_work_order_scope_rates.test.sql.
create function public.work_order_scope_rates(p_work_order uuid)
returns table (boq_item_id uuid, area_rate text, contract_rate text)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  if not coalesce(public.actor_may_see_prices(), false) then return; end if;                    -- mut:wsr_price_gate
  return query
  select b.id, r.rate::text, b.rate::text
    from public.work_orders w
    join public.work_order_lines l on l.work_order_id = w.id
    join public.boq_items b on b.id = l.boq_item_id
    left join public.boq_item_area_rates r
      on r.boq_item_id = b.id and r.area_id = w.area_id                                         -- mut:wsr_area_join
     and b.catalogue_item_id is null                                                            -- mut:wsr_catalogue
   where w.id = p_work_order
     and w.org_id = (select public.auth_org_id())                                               -- mut:wsr_org
     and (select public.is_active_member());
end $$;
revoke all on function public.work_order_scope_rates(uuid) from public, anon;
grant execute on function public.work_order_scope_rates(uuid) to authenticated;
