-- 2917_incident_files_video.sql — #3235: issue attachments accept video as proof.
-- The incident-files bucket takes the common phone-camera video formats (mp4/mov/webm) beside photos and PDF,
-- and its size ceiling rises to 50 MB so a usable clip fits. The per-type caps move into guard_incident_file
-- (photos and documents 15 MB, videos 50 MB, read from the storage object's own metadata), so the raised
-- bucket ceiling cannot silently widen the old 15 MB rule. Rollback: rollback/2917_incident_files_video_down.sql.

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','application/pdf',
                                  'video/mp4','video/quicktime','video/webm']
 where id = 'incident-files';

-- The 1112 guard (1027 plus the kept close proof), plus the per-type size rule on the object it validates (insert and un-archive paths alike).
create or replace function public.guard_incident_file() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_object_id uuid;
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'archived_at') is distinct from (to_jsonb(old) - 'archived_at') then
      raise exception 'only archiving evidence is allowed' using errcode = '42501';
    end if;
    -- Closed issues keep their close proof: the last live close file of a closed High or Critical issue stays.
    if old.archived_at is null and new.archived_at is not null and new.kind = 'at_close' then
      perform 1 from public.incident_reports i where i.id = new.incident_id for update;
      if exists (select 1 from public.incident_reports i
                  where i.id = new.incident_id and i.status = 'Closed' and i.severity in ('High','Critical'))
         and not exists (select 1 from public.incident_files f
                          where f.incident_id = new.incident_id and f.kind = 'at_close' and f.archived_at is null
                            and f.id <> new.id) then
        raise exception 'a closed High or Critical issue keeps at least one close photo' using errcode = '23514';
      end if;
    end if;
    if old.archived_at is not null and new.archived_at is null then
      perform 1 from public.incident_reports i where i.id = new.incident_id for update;
      if (select count(*) from public.incident_files f where f.incident_id = new.incident_id
            and f.kind = new.kind and f.archived_at is null) >= (case when new.kind = 'at_close' then 5 else 10 end) then
        if new.kind = 'at_close' then
          raise exception 'an issue holds at most 5 close attachments' using errcode = '23514';
        else
          raise exception 'an issue holds at most 10 raise attachments' using errcode = '23514';
        end if;
      end if;
      if not exists (select 1 from storage.objects o where o.bucket_id = 'incident-files' and o.name = new.file_path) then
        raise exception 'evidence object is missing or invalid' using errcode = '23514';
      end if;
      perform public.guard_incident_file_size(new.file_path);
    end if;
    return new;
  end if;
  select i.org_id into v_org from public.incident_reports i where i.id = new.incident_id for update;
  if new.org_id is null or new.org_id = '00000000-0000-0000-0000-000000000001'::uuid then new.org_id := v_org; end if;
  if new.org_id is distinct from v_org then raise exception 'issue not in this org' using errcode = '42501'; end if;
  if auth.uid() is not null then
    if v_org is distinct from public.auth_org_id() then
      raise exception 'issue not in this org' using errcode = '42501';
    end if;
    new.uploaded_by_id := auth.uid();
    if new.file_path not like (new.org_id::text || '/' || new.incident_id::text || '/' || new.id::text || '/%') then
      raise exception 'evidence object is missing or invalid' using errcode = '23514';
    end if;
  end if;
  select o.id into v_object_id from storage.objects o
   where o.bucket_id = 'incident-files' and o.name = new.file_path
   order by o.created_at desc, o.id limit 1;
  if v_object_id is null then
    raise exception 'evidence object is missing or invalid' using errcode = '23514';
  end if;
  new.storage_object_id := v_object_id;
  if new.archived_at is null and (select count(*) from public.incident_files f
        where f.incident_id = new.incident_id and f.kind = new.kind and f.archived_at is null)
        >= (case when new.kind = 'at_close' then 5 else 10 end) then
    if new.kind = 'at_close' then
      raise exception 'an issue holds at most 5 close attachments' using errcode = '23514';
    else
      raise exception 'an issue holds at most 10 raise attachments' using errcode = '23514';
    end if;
  end if;
  perform public.guard_incident_file_size(new.file_path);
  return new;
end; $$;
revoke all on function public.guard_incident_file() from public, anon, authenticated;

-- The per-type size rule itself (2877): a photo or document over 15 MB, or a video over the bucket's 50 MB,
-- is refused. Objects without stored metadata (never written by a real upload) are not sized here —
-- the bucket's own ceiling still bounds every real upload.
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
