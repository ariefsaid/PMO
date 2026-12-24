-- 3091_clock_in_photo_store.sql -- #3237: where the clock-in selfie is kept, and who may read it.
-- phone_check_ins.photo_path names the object in the private bucket checkin-photos (jpeg and webp, 1 MB at most). The path is
-- <organisation id>/<uploader's user id>/<random name>. Two new outcomes: 'no_area' (a work order with no check-in area, recorded at once)
-- and 'no_photo' (camera blocked, a request for the supervisor).
-- Rights on the object: a signed-in active member inserts only under their own organisation and user id (a field account included). Nobody
-- updates or deletes through the client: no policy exists for either. A member reads an object when it is under their own user id, or
-- when they may read the phone_check_ins row that names it (the policy of 1211 applies inside the subquery). Another organisation,
-- an unrelated member, another field account, an inactive member and anon read nothing.
-- Deletion after 90 days is 3093. The check-in functions are 3092.
-- Rollback: supabase/migrations/rollback/3091_clock_in_photo_store_down.sql

alter table public.phone_check_ins add column photo_path text;
alter table public.phone_check_ins add constraint phone_check_ins_photo_path_shape
  check (photo_path is null or (array_length(string_to_array(photo_path, '/'), 1) = 3 and split_part(photo_path, '/', 3) <> ''));
create unique index phone_check_ins_photo_path_key on public.phone_check_ins (photo_path) where photo_path is not null;
-- The photos due for deletion (3093) are read in this order and with this predicate, so the read is an index range scan.
create index phone_check_ins_photo_due_idx on public.phone_check_ins ((coalesce(decided_at, checked_in_at)), id) where photo_path is not null;

do $$
declare c record;
begin
  for c in select con.conname from pg_constraint con
            where con.conrelid = 'public.phone_check_ins'::regclass and con.contype = 'c'
              and pg_get_constraintdef(con.oid) like '%outcome%' and pg_get_constraintdef(con.oid) like '%no_position%' loop
    execute format('alter table public.phone_check_ins drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.phone_check_ins add constraint phone_check_ins_outcome_check
  check (outcome in ('inside', 'outside', 'not_rostered', 'no_position', 'no_area', 'no_photo'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('checkin-photos', 'checkin-photos', false, 1048576, array['image/jpeg', 'image/webp'])
  on conflict (id) do nothing;

create policy storage_objects_checkin_photo_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'checkin-photos' and (select public.is_active_member())
              and array_length(string_to_array(name, '/'), 1) = 3
              and split_part(name, '/', 1) = (select public.auth_org_id())::text
              and split_part(name, '/', 2) = (select auth.uid())::text
              and split_part(name, '/', 3) <> '');
create policy storage_objects_checkin_photo_read on storage.objects for select to authenticated
  using (bucket_id = 'checkin-photos' and (select public.is_active_member())
         and split_part(name, '/', 1) = (select public.auth_org_id())::text
         and (split_part(name, '/', 2) = (select auth.uid())::text
              or exists (select 1 from public.phone_check_ins q where q.photo_path = objects.name)));
