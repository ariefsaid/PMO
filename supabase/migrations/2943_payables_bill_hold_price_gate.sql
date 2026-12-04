-- 2943_payables_bill_hold_price_gate.sql — the payables hold read follows the hide-prices rule like the purchase rows it
-- answers about: a person the organisation hides prices from gets no row. 2916 body plus one condition. Rollback: rollback/2943_payables_bill_hold_price_gate_down.sql.

create or replace function public.payables_bill_hold(p_procurement_ids uuid[])
returns table (procurement_id uuid, has_held_bill boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return query
    select p.id, public.purchase_has_held_bill(p.id)
      from unnest(p_procurement_ids) as u (id)
      join public.procurements p on p.id = u.id
     where p.org_id = (select public.auth_org_id())
       and (select public.is_active_member())
       and (select public.actor_shown_prices());
end;
$$;

revoke all on function public.payables_bill_hold(uuid[]) from public, anon, authenticated;
grant execute on function public.payables_bill_hold(uuid[]) to authenticated;
-- drops: payables_bill_hold(uuid[]) | "and (select public.is_active_member());" | Predicate continues on the next line.
