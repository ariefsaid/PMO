-- 2944_incident_video_type_paper_form_remove.sql
-- 1. The incident per-type size rule no longer takes a declared video type at its word: a video type needs a video file name,
--    otherwise the 15 MB cap for photos and documents applies. 2917 body plus the name check.
-- 2. A submitted report's paper-form photo can be removed by whoever uploaded it, or an Admin, while the report keeps one
--    (validation needs one). dsr_remove_paper_form_photo deletes the row; the stored object then goes under the new bucket rule.
-- Rollback: rollback/2944_incident_video_type_paper_form_remove_down.sql.

create or replace function public.guard_incident_file_size(p_path text) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_size bigint; v_type text;
begin
  select o.metadata->>'size', o.metadata->>'mimetype' into v_size, v_type
    from storage.objects o
   where o.bucket_id = 'incident-files' and o.name = p_path
   order by o.created_at desc, o.id limit 1;
  if v_size is null then return; end if;
  if coalesce(v_type, '') like 'video/%' and lower(p_path) ~ '\.(mp4|m4v|mov|qt|webm)$' then
    if v_size > 52428800 then
      raise exception 'a video can be at most 50 MB' using errcode = '23514';
    end if;
  elsif v_size > 15728640 then
    raise exception 'an attachment can be at most 15 MB' using errcode = '23514';
  end if;
end; $$;
revoke all on function public.guard_incident_file_size(text) from public, anon, authenticated;

create or replace function public.dsr_remove_paper_form_photo(p_photo uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v dsr_photos; v_status text;
begin
  perform public.assert_not_light();
  select * into v from public.dsr_photos where id = p_photo and org_id = public.auth_org_id();
  if v.id is null or not public.is_active_member() then
    raise exception 'photo not found' using errcode = '42501';
  end if;
  select d.status into v_status from public.daily_site_reports d where d.id = v.report_id for update;
  if v_status <> 'submitted' or v.kind <> 'paper_form'
     or not (v.uploaded_by_id = auth.uid() or public.auth_role() = 'Admin') then
    raise exception 'photo cannot be removed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.dsr_photos o where o.report_id = v.report_id and o.kind = 'paper_form' and o.id <> v.id) then
    raise exception 'a submitted report keeps one paper-form photo' using errcode = '23514';
  end if;
  delete from public.dsr_photos where id = v.id;
end $$;
revoke all on function public.dsr_remove_paper_form_photo(uuid) from public, anon;
grant execute on function public.dsr_remove_paper_form_photo(uuid) to authenticated;

-- A paper-form object on a submitted report goes once no photo row points at it: its uploader or an Admin.
create policy storage_objects_site_report_photo_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-report-photos' and (select auth.uid()) is not null
         and split_part(name, '/', 1) = (select public.auth_org_id())::text
         and array_length(string_to_array(name, '/'), 1) = 4
         and (owner = (select auth.uid()) or (select public.auth_role()) = 'Admin')
         and public.dsr_photo_addable(nullif(split_part(name, '/', 2), '')::uuid, 'paper_form')
         and not exists (select 1 from public.dsr_photos ph where ph.file_path = name));
-- drops: guard_incident_file_size(text) | "if coalesce(v_type, '') like 'video/%' then" | Updated predicate.
