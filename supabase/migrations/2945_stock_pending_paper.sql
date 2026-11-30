-- 2945_stock_pending_paper.sql — #3141 (spec docs/specs/stock-work-order-transfer.spec.md § Paper before posting).
-- A work-order transfer creates and posts its two halves in one call, so its signed paper cannot be uploaded under a document path first.
-- The storekeeper stages it at {org}/pending/{uploader}/{token}/{filename} in the stock-documents bucket; 2946 links it to both halves.
--   §1 bucket: only the uploader adds a pending object (own org, own user segment); it reads to the uploader and to readers of a document it is linked to.
--   §2 guard_stock_file_object also accepts a pending path, only when it is the caller's own (user segment = uploaded_by) in the row's org.
-- Proven by supabase/tests/2945_stock_wo_transfer_paper.test.sql. Mutation notes: mut:pend_insert_user · mut:pend_insert_org · mut:pend_link_owner ·
-- mut:pend_link_org · mut:pend_read.
-- ── REVERSE (rollback/2945_stock_pending_paper_down.sql): drop the two bucket policies and stock_pending_readable; restore 1030's guard_stock_file_object.

-- §1 ---------------------------------------------------------------------------------------------------
create or replace function public.stock_pending_readable(p_name text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_active_member()
     and split_part(p_name, '/', 1) = public.auth_org_id()::text
     and (split_part(p_name, '/', 3) = auth.uid()::text                                                -- mut:pend_read
          or exists (select 1 from public.stock_document_files f
                      where f.file_path = p_name and f.org_id = public.auth_org_id()
                        and public.stock_doc_readable(f.document_id::text))) $$;
revoke all on function public.stock_pending_readable(text) from public, anon;
grant execute on function public.stock_pending_readable(text) to authenticated;

create policy storage_stock_documents_pending_read on storage.objects for select to authenticated
  using (bucket_id = 'stock-documents' and (select auth.uid()) is not null
         and split_part(name, '/', 2) = 'pending' and array_length(string_to_array(name, '/'), 1) = 5
         and public.stock_pending_readable(name));
create policy storage_stock_documents_pending_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stock-documents' and (select auth.uid()) is not null and (select public.is_active_member())
         and split_part(name, '/', 1) = (select public.auth_org_id())::text                              -- mut:pend_insert_org
         and split_part(name, '/', 2) = 'pending'
         and split_part(name, '/', 3) = (select auth.uid())::text                                         -- mut:pend_insert_user
         and array_length(string_to_array(name, '/'), 1) = 5 and split_part(name, '/', 5) <> '');
-- No delete policy: a staged paper is never removed through the API (1030's storage delete trigger also refuses it).

-- §2 ---------------------------------------------------------------------------------------------------
create or replace function public.guard_stock_file_object() returns trigger
  language plpgsql security definer set search_path = public, storage, pg_temp as $$
begin
  if split_part(new.file_path, '/', 2) = 'pending' then                                                 -- 2945: a staged paper, the caller's own
    if split_part(new.file_path, '/', 1) is distinct from new.org_id::text                               -- mut:pend_link_org
       or split_part(new.file_path, '/', 3) is distinct from new.uploaded_by::text                       -- mut:pend_link_owner
       or array_length(string_to_array(new.file_path, '/'), 1) is distinct from 5
       or split_part(new.file_path, '/', 5) = ''
       or not exists (select 1 from storage.objects o where o.bucket_id = 'stock-documents' and o.name = new.file_path) then
      raise exception 'STK_FILE_MISSING: upload the attachment before linking it' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if split_part(new.file_path, '/', 1) is distinct from new.org_id::text
     or split_part(new.file_path, '/', 2) is distinct from new.document_id::text
     or split_part(new.file_path, '/', 3) is distinct from new.id::text
     or array_length(string_to_array(new.file_path, '/'), 1) is distinct from 4
     or split_part(new.file_path, '/', 4) = ''
     or not exists (select 1 from storage.objects o where o.bucket_id = 'stock-documents' and o.name = new.file_path) then
    raise exception 'STK_FILE_MISSING: upload the attachment before linking it' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_stock_file_object() from public, anon, authenticated;
