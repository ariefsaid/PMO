-- Rollback of 3278: the bodies of 3271 return, and the functions that it added go. Saved rows stay in their tables.
create or replace function public.get_dp_bill_covers(p_invoice uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.procurement_invoices i where i.id = p_invoice and i.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return '[]'::jsonb;
end $$;
create or replace function public.remove_dp_bill_cover(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.dp_bill_covers c join public.procurement_invoices i on i.id = c.invoice_id
   where c.id = p_id and c.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this cover does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;
create or replace function public.save_dp_bill_cover(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.procurement_invoices i
   where i.id = (p ->> 'invoice_id')::uuid and i.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return '{"id": null}'::jsonb;
end $$;
create or replace function public.dp_may_record_bill(p_procurement uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.is_active_member()) and exists (
    select 1 from public.procurements x
     where x.id = p_procurement and x.org_id = (select public.auth_org_id())
       and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or ((select public.actor_bill_job_role()) = 'equipment_officer' and public.actor_bill_purchase_scope(x.id) and (select public.actor_shown_prices()))
            or ((select public.actor_holds_job_role('project_administrator')) and (select public.actor_shown_prices()) and x.approved_by_id is not null))), false)
$$;
