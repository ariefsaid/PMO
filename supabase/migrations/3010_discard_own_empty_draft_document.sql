-- 3010_discard_own_empty_draft_document.sql — #3515: a failed upload must not leave an empty Draft behind.
--
-- Today only an Admin may DELETE a project_documents row (restrictive policy 0017). The Add document form creates the
-- entry first (storage and the Microsoft folder both need its id) and, when the upload then fails, tries to remove it.
-- For Finance, Project Manager, Executive and Project Administrator that removal is refused and an empty Draft stays.
--
-- This migration adds ONE narrow action instead of widening the DELETE policy. The caller may discard only their OWN
-- Draft document that carries no file, no Microsoft link and no revision lineage. Admin deletion is unchanged.
-- The function runs as its owner, so every rule the policies would have applied is asserted again here, under a row lock.
-- Refusals all raise 42501 with one plain message, so the reply does not say whether somebody else's row exists.
--
-- "No revision" means no revision LINEAGE: the entry is not a revision of another document and has no revision of its own.
-- The free-text Revision label the form accepts is not lineage: a failed upload with a label typed must still be discardable.
--
-- rollback: supabase/migrations/rollback/3010_discard_own_empty_draft_document_down.sql

create function public.discard_own_empty_draft_document(p_doc_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_org  uuid := public.auth_org_id();
  v_role public.user_role := public.auth_role();
  d      public.project_documents%rowtype;
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();
  if v_uid is null or v_org is null or p_doc_id is null then
    raise exception 'This document cannot be discarded.' using errcode = '42501';
  end if;

  -- The caller's own organisation only, and the row stays locked until the delete: nobody can attach a file,
  -- a link or a revision between the checks and the delete.
  select * into d from public.project_documents where id = p_doc_id and org_id = v_org for update;
  if not found then
    raise exception 'This document cannot be discarded.' using errcode = '42501';
  end if;

  -- Same readers as the register: the category rule (OD-DCV-3) applies, so a hidden category stays hidden.
  if not public.document_category_visible(d.category_id, d.org_id) then
    raise exception 'This document cannot be discarded.' using errcode = '42501';
  end if;

  -- Same writers as project_documents_write (0002/0646) and the work-order Project Administrator policy (2630).
  if not (
    (v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
      and exists (select 1 from public.projects p where p.id = d.project_id and p.org_id = v_org))
    or (d.work_order_id is not null and public.actor_may_write_work_order_document(d.org_id, d.project_id, d.work_order_id))
  ) then
    raise exception 'This document cannot be discarded.' using errcode = '42501';
  end if;

  -- Only the author, only a Draft, only an entry that holds nothing yet.
  if d.author_id is distinct from v_uid
     or d.status <> 'Draft'::public.doc_status
     or d.file_path is not null
     or (d.source is not null and d.source <> 'upload'::public.doc_source)
     or d.ms_item_id is not null or d.ms_drive_id is not null or d.ms_web_url is not null or d.ms_linked_at is not null
     or d.parent_document_id is not null
     or exists (select 1 from public.project_documents c where c.parent_document_id = d.id)
  then
    raise exception 'This document cannot be discarded.' using errcode = '42501';
  end if;

  delete from public.project_documents where id = d.id;
end;
$$;

comment on function public.discard_own_empty_draft_document(uuid) is
  '#3515: the author discards their own Draft document that has no file, no Microsoft link and no revision lineage. Every other case raises 42501. Admin deletion stays the table policy.';
revoke all on function public.discard_own_empty_draft_document(uuid) from public, anon;
grant execute on function public.discard_own_empty_draft_document(uuid) to authenticated, service_role;
