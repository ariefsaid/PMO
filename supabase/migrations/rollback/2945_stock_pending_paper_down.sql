-- 2945_stock_pending_paper_down.sql — reverse 2945. Run after 2946's rollback. Linked pending files stay as rows; their objects stay in the bucket.
drop policy if exists storage_stock_documents_pending_insert on storage.objects;
drop policy if exists storage_stock_documents_pending_read on storage.objects;
drop function if exists public.stock_pending_readable(text);
create or replace function public.guard_stock_file_object() returns trigger
  language plpgsql security definer set search_path = public, storage, pg_temp as $$
begin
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
