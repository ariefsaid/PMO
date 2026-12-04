drop policy storage_objects_site_report_photo_delete on storage.objects;
drop function public.dsr_remove_paper_form_photo(uuid);
create or replace function public.guard_incident_file_size(p_path text) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_size bigint; v_type text;
begin
  select o.metadata->>'size', o.metadata->>'mimetype' into v_size, v_type
    from storage.objects o
   where o.bucket_id = 'incident-files' and o.name = p_path
   order by o.created_at desc, o.id limit 1;
  if v_size is null then return; end if;
  if coalesce(v_type, '') like 'video/%' then
    if v_size > 52428800 then
      raise exception 'a video can be at most 50 MB' using errcode = '23514';
    end if;
  elsif v_size > 15728640 then
    raise exception 'an attachment can be at most 15 MB' using errcode = '23514';
  end if;
end; $$;
revoke all on function public.guard_incident_file_size(text) from public, anon, authenticated;
