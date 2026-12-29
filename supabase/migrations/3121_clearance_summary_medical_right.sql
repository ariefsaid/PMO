-- 3121_clearance_summary_medical_right.sql — #3856: a medical document counts toward a person's clearance only for a reader of medical documents.
-- An Admin can link a checklist item to a medical document type. The summary now asks the one medical rule (1535) itself, so every read
-- built on it, the manpower counts of 1741 included, agrees on a medical item with the checklist that the same person sees. The rule is evaluated once per
-- read, not once per document.
-- Restated from 2901 (its latest definition). One condition is added and nothing else changes: no grant, no policy, no non-medical count.
-- Its only other caller is manpower_need_progress. my_manpower_to_fill and my_home_needs read that function's open places alone, which
-- count linked people and not clearance. No scheduled job or notice reads the summary: without a signed-in person it returns no rows.
-- drops: person_clearance_summary() | "where d.person_id = p.id and d.type_id = r.document_type_id and d.archived_at is null and d.expires_on >= ctx.today))" | The same line continues with the medical rule.
-- Proven by supabase/tests/3121_clearance_summary_medical_right.test.sql.
-- ── REVERSE: supabase/migrations/rollback/3121_clearance_summary_medical_right_down.sql ─────────────────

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
                or (r.document_type_id is not null and exists (select 1 from public.expiry_documents d
                      where d.person_id = p.id and d.type_id = r.document_type_id and d.archived_at is null and d.expires_on >= ctx.today
                        and (not d.is_medical or (select public.actor_may_see_medical_documents()))))                       -- mut:medical_right
           )::integer as satisfied_count
      from ctx join public.people p on p.org_id = ctx.org_id and p.archived_at is null
  )
  select person_id, required_count, satisfied_count, (required_count > 0 and satisfied_count = required_count) from per
$$;
