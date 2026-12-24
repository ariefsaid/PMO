-- Rollback of 3091. Reverse 3092 and 3093 first. Delete the objects through the Storage API before the bucket row goes.
drop policy if exists storage_objects_checkin_photo_read on storage.objects;
drop policy if exists storage_objects_checkin_photo_insert on storage.objects;
delete from storage.buckets where id = 'checkin-photos';
alter table public.phone_check_ins drop constraint if exists phone_check_ins_outcome_check;
alter table public.phone_check_ins add constraint phone_check_ins_outcome_check
  check (outcome in ('inside', 'outside', 'not_rostered', 'no_position'));
drop index if exists public.phone_check_ins_photo_due_idx;
drop index if exists public.phone_check_ins_photo_path_key;
alter table public.phone_check_ins drop constraint if exists phone_check_ins_photo_path_shape;
alter table public.phone_check_ins drop column if exists photo_path;
