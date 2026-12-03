-- Restores the 2916 body.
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
