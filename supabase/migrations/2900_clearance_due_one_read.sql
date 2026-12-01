-- 2900_clearance_due_one_read.sql — #3121: the clearance due list reads the people's documents once, not once per person and item.
-- person_clearance_due asked a SECURITY DEFINER yes/no function (clearance_document_done, 1935) for every person × document-tied item;
-- each call re-ran the caller's role and capability lookups, so the list grew with people × items and on a loaded database a
-- contractor-size organisation (about 150 people, most items tied to a document type) ran into the statement limit for the HR Officer.
-- clearance_documents_done() answers the same question for every person the caller may read in ONE read: the (person, document type)
-- pairs with a live, dated document. Who may be answered about is unchanged (people_select as 1935 stated it); it answers yes or no
-- only, never a date, status or row, so a manager who cannot read medical documents still gets a done medical item right.
-- drops: clearance_document_done(uuid, uuid) — its one caller was person_clearance_due.
-- Proven by supabase/tests/1831_clearance_target_days.test.sql (AC-CTD-008). Rollback: rollback/2900_clearance_due_one_read_down.sql

create function public.clearance_documents_done() returns table (person_id uuid, type_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  -- The caller's org, role, id and document right are read once (scalar sub-selects), not per document row.
  return query
  select distinct x.person_id, x.type_id
    from public.people p
    join public.expiry_documents x on x.person_id = p.id and x.archived_at is null and x.expires_on is not null
   where (select public.is_active_member())
     and p.org_id = (select public.auth_org_id())
     and ((select public.auth_role()) in ('Admin', 'Project Manager', 'Finance', 'Executive')                  -- mut:reader
          or p.manager_id = (select auth.uid()) or p.profile_id = (select auth.uid())
          or (select public.actor_has_person_documents_access()));
end $$;
revoke all on function public.clearance_documents_done() from public, anon;
grant execute on function public.clearance_documents_done() to authenticated;

-- drops: person_clearance_due() | ")" | The per-person document-done call is replaced by one set-based read.
-- drops: person_clearance_due() | "else public.clearance_document_done(p.id, i.document_type_id) end);" | The per-person document-done call is replaced by one set-based read.
create or replace function public.person_clearance_due()
  returns table (person_id uuid, item_id uuid, due_on date, overdue boolean)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  -- Preserve the light-account refusal at this invoker read boundary.
  if public.actor_is_light() then
    raise exception 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this' using errcode = '42501';
  end if;
  return query
  with ctx as (
    select o.id as org_id, o.default_timezone as tz, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date as today
      from public.organizations o where o.id = (select public.auth_org_id())
  ), docs as materialized (select * from public.clearance_documents_done())
  select p.id, i.id, d.due, d.due < ctx.today
    from ctx
    join public.people p on p.org_id = ctx.org_id and p.archived_at is null
    join public.clearance_items i on i.org_id = ctx.org_id and i.archived_at is null
    cross join lateral (select public.clearance_due_on(p.created_at, i.target_set_at, i.target_days, ctx.tz) as due) d
   where d.due is not null
     and not (case when i.document_type_id is null
                   then exists (select 1 from public.person_clearances c where c.person_id = p.id and c.item_id = i.id)
                   -- 2900: from the one read above, so a reader who may not see a medical document still gets the right figure.
                   else exists (select 1 from docs where docs.person_id = p.id and docs.type_id = i.document_type_id) end);
end $$;
revoke all on function public.person_clearance_due() from public, anon;
grant execute on function public.person_clearance_due() to authenticated;

drop function public.clearance_document_done(uuid, uuid);
