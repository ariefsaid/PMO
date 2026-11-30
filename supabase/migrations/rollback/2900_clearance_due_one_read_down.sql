-- Reverse of 2875: the 1935 helper and the 1935 body of person_clearance_due; the set helper goes.
create function public.clearance_document_done(p_person uuid, p_type uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select exists (select 1 from public.expiry_documents x
                    where x.person_id = p.id and x.type_id = p_type and x.archived_at is null and x.expires_on is not null)
      from public.people p
     where public.assert_not_light() and public.is_active_member()
       and p.id = p_person and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin', 'Project Manager', 'Finance', 'Executive')
            or p.manager_id = auth.uid() or p.profile_id = auth.uid() or public.actor_has_person_documents_access())), false)
$$;
revoke all on function public.clearance_document_done(uuid, uuid) from public, anon;
grant execute on function public.clearance_document_done(uuid, uuid) to authenticated;

create or replace function public.person_clearance_due()
  returns table (person_id uuid, item_id uuid, due_on date, overdue boolean)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if public.actor_is_light() then
    raise exception 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this' using errcode = '42501';
  end if;
  return query
  with ctx as (
    select o.id as org_id, o.default_timezone as tz, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date as today
      from public.organizations o where o.id = (select public.auth_org_id())
  )
  select p.id, i.id, d.due, d.due < ctx.today
    from ctx
    join public.people p on p.org_id = ctx.org_id and p.archived_at is null
    join public.clearance_items i on i.org_id = ctx.org_id and i.archived_at is null
    cross join lateral (select public.clearance_due_on(p.created_at, i.target_set_at, i.target_days, ctx.tz) as due) d
   where d.due is not null
     and not (case when i.document_type_id is null
                   then exists (select 1 from public.person_clearances c where c.person_id = p.id and c.item_id = i.id)
                   else public.clearance_document_done(p.id, i.document_type_id) end);
end $$;
revoke all on function public.person_clearance_due() from public, anon;
grant execute on function public.person_clearance_due() to authenticated;
drop function public.clearance_documents_done();
