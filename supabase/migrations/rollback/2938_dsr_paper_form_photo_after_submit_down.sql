drop policy dsr_photos_insert on public.dsr_photos;
create policy dsr_photos_insert on public.dsr_photos for insert
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and public.dsr_photo_writable(report_id)
              and split_part(file_path, '/', 1) = org_id::text and split_part(file_path, '/', 2) = report_id::text
              and public.dsr_photo_stored(file_path));
drop policy storage_objects_site_report_photo_write on storage.objects;
create policy storage_objects_site_report_photo_write on storage.objects for insert to authenticated
  with check (bucket_id = 'site-report-photos' and (select auth.uid()) is not null
         and split_part(name, '/', 1) = (select public.auth_org_id())::text
         and array_length(string_to_array(name, '/'), 1) = 4
         and public.dsr_photo_writable(nullif(split_part(name, '/', 2), '')::uuid));
drop function public.dsr_photo_addable(uuid, text);
