-- The materials page shows one figure per material: its quantity over all locations (#3757). It read every balance of the organisation, with
-- names, units, locations and values, and added them up on the device. This returns only the sums, so the read stays small and starts
-- together with the list. Same guards and same organisation filter as get_stock_on_hand (1300); no amounts, so no price rule applies.
-- A material without a balance has no key: the page shows 0. Proven by supabase/tests/3099_stock_item_quantities.test.sql.
-- Rollback: rollback/3099_stock_item_quantities_down.sql
create function public.get_stock_item_quantities() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  return (select coalesce(jsonb_object_agg(q.item_id, q.qty), '{}'::jsonb)
            from (select b.item_id, trim_scale(sum(b.qty_on_hand))::text as qty
                    from public.stock_balances b where b.org_id = v_org group by b.item_id) q);
end $$;
revoke all on function public.get_stock_item_quantities() from public, anon;
grant execute on function public.get_stock_item_quantities() to authenticated;
