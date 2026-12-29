-- 3121_clearance_summary_medical_right.sql — #3856: a checklist item can be linked to a medical document type.
-- §1 The latest medical result decides, by its issue date. An unfit result is not done, on the checklist and in the cleared count.
-- §2 The cleared count reads a medical document only for a reader of medical documents (1535), so the manpower counts of 1741 agree
--    with the checklist that the same person sees.
-- §3 A reader without that right gets no due line for a medical item, and clearance_documents_done() does not name its documents.
-- §4 The overdue notice of a medical item goes only to people with that right, and so does the row that records the notice.
-- Every function is restated from its latest definition (2900 and 2901). No grant changes, and one read policy gets narrower. Other documents count as before.
-- Proven by supabase/tests/3121_clearance_summary_medical_right.test.sql.
-- ── REVERSE: supabase/migrations/rollback/3121_clearance_summary_medical_right_down.sql ─────────────────

-- ── the checklist of one person ──
-- drops: person_clearance_items(uuid) | "case when i.document_type_id is not null then doc.issued_on else c.done_on end," | An unfit medical result shows no done date.
-- drops: person_clearance_items(uuid) | "select d.issued_on, d.expires_on from public.expiry_documents d" | The read also carries the medical result.
-- drops: person_clearance_items(uuid) | "order by d.expires_on desc limit 1) doc on true" | The latest medical result decides.
create or replace function public.person_clearance_items(p_person uuid)
  returns table (item_id uuid, name text, is_required boolean, sort_order integer, done_on date, expires_on date, note text, state text,
                 document_type_id uuid, document_type_name text, expected_on date, reference text, file_path text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with ctx as (
    select o.id as org_id, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date as today,
           (select min(d) from unnest(o.document_warning_days) d) as warn_days
      from public.organizations o where o.id = (select public.auth_org_id())
  )
  select i.id, i.name, i.is_required, i.sort_order,
         case when i.document_type_id is not null then case when doc.medical_status is distinct from 'unfit' then doc.issued_on end else c.done_on end,
         case when i.document_type_id is not null then doc.expires_on else c.expires_on end,
         case when i.document_type_id is not null then null else c.note end,
         case
           when i.document_type_id is not null and doc.expires_on is null then 'missing'
           when doc.medical_status = 'unfit' then 'missing'                                                              -- 3121. mut:unfit_item
           when i.document_type_id is null and c.id is null then 'missing'
           when i.document_type_id is null and c.done_on is null then 'waiting'
           when coalesce(case when i.document_type_id is not null then doc.expires_on else c.expires_on end, 'infinity'::date) < ctx.today then 'expired'
           when case when i.document_type_id is not null then doc.expires_on else c.expires_on end is not null
                and case when i.document_type_id is not null then doc.expires_on else c.expires_on end <= ctx.today + ctx.warn_days then 'expiring'
           else 'done'
         end,
         i.document_type_id, dt.name,
         case when i.document_type_id is null then c.expected_on end,
         case when i.document_type_id is null then c.reference end,
         case when i.document_type_id is null then c.file_path end
    from ctx
    join public.people p on p.id = p_person and p.org_id = ctx.org_id and p.archived_at is null
    join public.clearance_items i on i.org_id = ctx.org_id and i.archived_at is null
    left join public.document_types dt on dt.id = i.document_type_id
    left join public.person_clearances c on c.item_id = i.id and c.person_id = p.id
    left join lateral (
      select d.issued_on, d.expires_on, d.medical_status from public.expiry_documents d
       where i.document_type_id is not null and d.person_id = p.id and d.type_id = i.document_type_id and d.archived_at is null
       -- 3121: the latest medical result decides, and on the same day the unfit one. A fit result without an issue date,
       -- or with one in the future, never outranks a dated one. Any other document still counts by its latest date.   mut:unfit_tie
       order by case when d.medical_status = 'unfit' then coalesce(d.issued_on, d.created_at::date) when d.is_medical and d.issued_on <= ctx.today then d.issued_on end desc nulls last,
                (d.medical_status = 'unfit') desc nulls last, d.expires_on desc, d.created_at desc limit 1) doc on true
   order by i.sort_order, lower(i.name), i.id
$$;

-- ── the cleared count ──
-- drops: person_clearance_summary() | "or (r.document_type_id is not null and exists (select 1 from public.expiry_documents d" | The latest document decides, with the medical rule.
-- drops: person_clearance_summary() | "where d.person_id = p.id and d.type_id = r.document_type_id and d.archived_at is null and d.expires_on >= ctx.today))" | The latest document decides, with the medical rule.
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
                      where c.item_id = r.id and c.person_id = p.id and c.done_on is not null                                -- mut:waiting_open
                        and (c.expires_on is null or c.expires_on >= ctx.today)))
                or (r.document_type_id is not null and exists (select 1 from (
                      select d.expires_on, d.medical_status from public.expiry_documents d
                       where d.person_id = p.id and d.type_id = r.document_type_id and d.archived_at is null
                         and (not d.is_medical or (select public.actor_may_see_medical_documents()))                       -- mut:medical_right
                       order by case when d.medical_status = 'unfit' then coalesce(d.issued_on, d.created_at::date) when d.is_medical and d.issued_on <= ctx.today then d.issued_on end desc nulls last,
                (d.medical_status = 'unfit') desc nulls last, d.expires_on desc, d.created_at desc limit 1) doc
                      where doc.expires_on >= ctx.today and doc.medical_status is distinct from 'unfit'))                  -- mut:unfit_summary
           )::integer as satisfied_count
      from ctx join public.people p on p.org_id = ctx.org_id and p.archived_at is null
  )
  select person_id, required_count, satisfied_count, (required_count > 0 and satisfied_count = required_count) from per
$$;

-- ── which documents are there ──
-- drops: clearance_documents_done() | "or (select public.actor_has_person_documents_access()));" | The same line continues with the medical rule.
create or replace function public.clearance_documents_done() returns table (person_id uuid, type_id uuid)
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
          or (select public.actor_has_person_documents_access()))
     and (not x.is_medical or (select public.actor_may_see_medical_documents()));                               -- mut:medical_done
end $$;

-- ── the due list ──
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
     -- 3121: a reader without the medical right gets no line for a medical item, so no line shows whether a document exists.
     and (not exists (select 1 from public.document_types dt where dt.id = i.document_type_id and dt.is_medical)
          or (select public.actor_may_see_medical_documents()))                                                            -- mut:medical_due
     and not (case when i.document_type_id is null
                   then exists (select 1 from public.person_clearances c where c.person_id = p.id and c.item_id = i.id and c.done_on is not null)   -- a waiting item is still due
                   else exists (select 1 from docs where docs.person_id = p.id and docs.type_id = i.document_type_id) end);
end $$;

-- ── the overdue notice ──
-- drops: notify_overdue_clearance_items() | "select p.id as person_id, p.name as person_name, p.created_by, p.org_id, i.id as item_id, i.name as item_name, i.target_days, d.due" | The line gains the medical mark.
-- drops: notify_overdue_clearance_items() | "and not exists (select 1 from public.profiles m where m.id = r.created_by and m.org_id = r.org_id and m.status = 'active')" | The Admins are also told when the creator has no medical right.
create or replace function public.notify_overdue_clearance_items() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_who uuid; v_n integer := 0; v_over integer; v_title constant text := 'Clearance item is overdue';
begin
  for r in
    select p.id as person_id, p.name as person_name, p.created_by, p.org_id, i.id as item_id, i.name as item_name, i.target_days, d.due,
           exists (select 1 from public.document_types dt where dt.id = i.document_type_id and dt.is_medical) as is_medical
      from public.clearance_items i
      join public.organizations o on o.id = i.org_id and o.clearance_checklist_enabled
      join public.people p on p.org_id = i.org_id and p.archived_at is null
      cross join lateral (select public.clearance_due_on(p.created_at, i.target_set_at, i.target_days, o.default_timezone) as due) d
     where i.archived_at is null and d.due is not null and public.native_org_today(i.org_id) > d.due
       and not (case when i.document_type_id is null
                     then exists (select 1 from public.person_clearances c where c.person_id = p.id and c.item_id = i.id and c.done_on is not null)  -- a waiting item is still open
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
           and (not r.is_medical or public.may_see_medical_documents(r.created_by))                                       -- mut:medical_notice
        union all
        select a.id from public.profiles a
         where a.org_id = r.org_id and a.role = 'Admin' and a.status = 'active'
           and not (exists (select 1 from public.profiles m where m.id = r.created_by and m.org_id = r.org_id and m.status = 'active')
                    and (not r.is_medical or public.may_see_medical_documents(r.created_by)))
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

-- The row that records a notice shows that no result existed on the target day.
alter policy person_clearance_overdue_notices_select on public.person_clearance_overdue_notices using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and (select public.auth_role()) in ('Admin','Project Manager','Finance','Executive')
  and ((select public.actor_may_see_medical_documents())
       or not exists (select 1 from public.clearance_items i join public.document_types dt on dt.id = i.document_type_id
                       where i.id = item_id and dt.is_medical)));                                                         -- mut:medical_marker
