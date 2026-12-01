-- 2916_payables_bill_hold.sql — #3232: the payables list shows each bill's payment state, including the
-- three-way-match hold, in one read. This is the set-based caller for the gate's one question
-- (`purchase_has_held_bill`, 1018): the rule itself stays there, unchanged. Reads are scoped to the
-- caller's own organisation and active membership; ids of other organisations return no row at all.
-- A light account (foreman / field user) is refused, like every client-callable definer read (1209).
-- Registrations: anon-definer fragment 2916-payables-bill-hold.txt, isolation denominator
-- payables-bill-status.json. Rollback: rollback/2916_payables_bill_hold_down.sql.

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
       and (select public.is_active_member());
end;
$$;

revoke all on function public.payables_bill_hold(uuid[]) from public, anon, authenticated;
grant execute on function public.payables_bill_hold(uuid[]) to authenticated;
