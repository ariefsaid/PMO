-- Reverse of 2876. Waiting rows are not done and cannot exist without the new shape, so they are removed first.
drop policy storage_objects_clearance_file_read on storage.objects;
drop policy storage_objects_clearance_file_insert on storage.objects;
drop function public.clearance_file_object_readable(text), public.clearance_file_object_writable(text);
delete from public.person_clearances where done_on is null;
drop function public.person_clearance_items(uuid);
create function public.person_clearance_items(p_person uuid)
  returns table (item_id uuid, name text, is_required boolean, sort_order integer, done_on date, expires_on date, note text, state text,
                 document_type_id uuid, document_type_name text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with ctx as (
    select o.id as org_id, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date as today,
           (select min(d) from unnest(o.document_warning_days) d) as warn_days
      from public.organizations o where o.id = (select public.auth_org_id())
  )
  select i.id, i.name, i.is_required, i.sort_order,
         case when i.document_type_id is not null then doc.issued_on else c.done_on end,
         case when i.document_type_id is not null then doc.expires_on else c.expires_on end,
         case when i.document_type_id is not null then null else c.note end,
         case
           when i.document_type_id is not null and doc.expires_on is null then 'missing'
           when i.document_type_id is null and c.id is null then 'missing'
           when coalesce(case when i.document_type_id is not null then doc.expires_on else c.expires_on end, 'infinity'::date) < ctx.today then 'expired'
           when case when i.document_type_id is not null then doc.expires_on else c.expires_on end is not null
                and case when i.document_type_id is not null then doc.expires_on else c.expires_on end <= ctx.today + ctx.warn_days then 'expiring'
           else 'done'
         end,
         i.document_type_id, dt.name
    from ctx
    join public.people p on p.id = p_person and p.org_id = ctx.org_id and p.archived_at is null
    join public.clearance_items i on i.org_id = ctx.org_id and i.archived_at is null
    left join public.document_types dt on dt.id = i.document_type_id
    left join public.person_clearances c on c.item_id = i.id and c.person_id = p.id
    left join lateral (
      select d.issued_on, d.expires_on from public.expiry_documents d
       where i.document_type_id is not null and d.person_id = p.id and d.type_id = i.document_type_id and d.archived_at is null
       order by d.expires_on desc limit 1) doc on true
   order by i.sort_order, lower(i.name), i.id
$$;


revoke all on function public.person_clearance_items(uuid) from public, anon;
grant execute on function public.person_clearance_items(uuid) to authenticated;
create or replace function public.person_clearance_summary()
  returns table (person_id uuid, required_count integer, satisfied_count integer, cleared boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with ctx as (
    select o.id as org_id, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date as today
      from public.organizations o where o.id = (select public.auth_org_id())
  ), req as (
    select i.id, i.org_id, i.document_type_id from public.clearance_items i join ctx on ctx.org_id = i.org_id
     where i.archived_at is null and i.is_required
  ), per as (
    select p.id as person_id,
           (select count(*) from req)::integer as required_count,
           (select count(*) from req r
             where (r.document_type_id is null and exists (select 1 from public.person_clearances c
                      where c.item_id = r.id and c.person_id = p.id and (c.expires_on is null or c.expires_on >= ctx.today)))
                or (r.document_type_id is not null and exists (select 1 from public.expiry_documents d
                      where d.person_id = p.id and d.type_id = r.document_type_id and d.archived_at is null and d.expires_on >= ctx.today))
           )::integer as satisfied_count
      from ctx join public.people p on p.org_id = ctx.org_id and p.archived_at is null
  )
  select person_id, required_count, satisfied_count, (required_count > 0 and satisfied_count = required_count) from per
$$;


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
                   -- 2875: from the one read above, so a reader who may not see a medical document still gets the right figure.
                   else exists (select 1 from docs where docs.person_id = p.id and docs.type_id = i.document_type_id) end);
end $$;
revoke all on function public.person_clearance_due() from public, anon;
grant execute on function public.person_clearance_due() to authenticated;


create or replace function public.notify_overdue_clearance_items() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_who uuid; v_n integer := 0; v_over integer; v_title constant text := 'Clearance item is overdue';
begin
  for r in
    select p.id as person_id, p.name as person_name, p.created_by, p.org_id, i.id as item_id, i.name as item_name, i.target_days, d.due
      from public.clearance_items i
      join public.organizations o on o.id = i.org_id and o.clearance_checklist_enabled
      join public.people p on p.org_id = i.org_id and p.archived_at is null
      cross join lateral (select public.clearance_due_on(p.created_at, i.target_set_at, i.target_days, o.default_timezone) as due) d
     where i.archived_at is null and d.due is not null and public.native_org_today(i.org_id) > d.due
       and not (case when i.document_type_id is null
                     then exists (select 1 from public.person_clearances c where c.person_id = p.id and c.item_id = i.id)
                     else exists (select 1 from public.expiry_documents x
                                   where x.person_id = p.id and x.type_id = i.document_type_id and x.archived_at is null and x.expires_on is not null) end)
       and not exists (select 1 from public.person_clearance_overdue_notices n where n.person_id = p.id and n.item_id = i.id)
     order by d.due, p.id, i.id
  loop
    insert into public.person_clearance_overdue_notices (org_id, person_id, item_id) values (r.org_id, r.person_id, r.item_id)
      on conflict (person_id, item_id) do nothing;
    if not found then continue; end if;   -- a concurrent run already told them
    v_over := public.native_org_today(r.org_id) - r.due;
    for v_who in
      select u from (
        select r.created_by as u
         where exists (select 1 from public.profiles m where m.id = r.created_by and m.org_id = r.org_id and m.status = 'active')
        union all
        select a.id from public.profiles a
         where a.org_id = r.org_id and a.role = 'Admin' and a.status = 'active'
           and not exists (select 1 from public.profiles m where m.id = r.created_by and m.org_id = r.org_id and m.status = 'active')
      ) q
    loop
      perform public.notify_workflow_user(r.org_id, v_who, v_title,
        format('Clearance item "%s" for %s is %s %s past its %s-day target.',
               r.item_name, r.person_name, v_over, case when v_over = 1 then 'day' else 'days' end, r.target_days),
        'warning', 'person_clearance', r.person_id, r.item_name);
    end loop;
    perform public.log_audit('clearance_item.overdue', r.org_id, null, r.person_id,
      jsonb_build_object('item_id', r.item_id, 'target_days', r.target_days, 'days_over', v_over));
    v_n := v_n + 1;
  end loop;
  return v_n;
end; $$;

create or replace function public.person_clearances_guard() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.people p where p.id = new.person_id and p.org_id = new.org_id)
     or not exists (select 1 from public.clearance_items i where i.id = new.item_id and i.org_id = new.org_id) then
    raise exception 'person or checklist item not found' using errcode = '22023';
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

alter table public.person_clearances drop constraint person_clearances_waiting;
alter table public.person_clearances drop column expected_on, drop column reference, drop column file_path;
alter table public.person_clearances alter column done_on set not null;
