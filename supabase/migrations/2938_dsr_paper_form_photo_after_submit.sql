-- #3162: validation needs the paper-form photo; a submitted report takes it without being withdrawn first.
-- Only the paper-form kind, only by the author or an enterer, and the photo rows stay undeletable once submitted.
create or replace function public.dsr_photo_addable(p_report uuid, p_kind text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  return coalesce(exists (select 1 from public.daily_site_reports d
    where d.id = p_report and d.org_id = public.auth_org_id() and public.is_active_member()
      and (d.author_id = auth.uid() or public.dsr_may_enter(d.project_id))
      and (d.status in ('draft','returned') or (d.status = 'submitted' and p_kind = 'paper_form'))), false);
end $$;
revoke all on function public.dsr_photo_addable(uuid, text) from public, anon;
grant execute on function public.dsr_photo_addable(uuid, text) to authenticated;

drop policy dsr_photos_insert on public.dsr_photos;
create policy dsr_photos_insert on public.dsr_photos for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and public.dsr_photo_addable(report_id, kind)
              and split_part(file_path, '/', 1) = org_id::text and split_part(file_path, '/', 2) = report_id::text
              and public.dsr_photo_stored(file_path));

-- The object is written before its row, so the bucket cannot see the kind: a submitted report's bucket accepts the upload,
-- and the row policy above is what refuses anything but the paper form.
drop policy storage_objects_site_report_photo_write on storage.objects;
create policy storage_objects_site_report_photo_write on storage.objects for insert to authenticated
  with check (bucket_id = 'site-report-photos' and (select auth.uid()) is not null
         and split_part(name, '/', 1) = (select public.auth_org_id())::text
         and array_length(string_to_array(name, '/'), 1) = 4
         and public.dsr_photo_addable(nullif(split_part(name, '/', 2), '')::uuid, 'paper_form'));
