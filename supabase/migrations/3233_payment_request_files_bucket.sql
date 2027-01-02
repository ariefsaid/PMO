-- Payment requests: the private bucket of their files. A path is <organisation>/<request>/<file>/<name>.
-- Upload: the requester, while the request is a draft or returned. Read: a reader of the request, by the policy of payment_requests (3232).
-- Nobody changes or deletes an object: a replaced file stays readable. The MIME list is the one of procurement-files. The limit is 10 MB.
-- Test: supabase/tests/3233_payment_request_files_bucket.test.sql. Rollback: rollback/3233_payment_request_files_bucket_down.sql.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select 'payment-request-files', 'payment-request-files', false, 10485760, b.allowed_mime_types from storage.buckets b where b.id = 'procurement-files'
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
do $check$
begin
  if not exists (select 1 from storage.buckets where id = 'payment-request-files' and not public and file_size_limit = 10485760 and cardinality(allowed_mime_types) > 0) then
    raise exception '3233: the bucket payment-request-files was not created';
  end if;
end $check$;

-- The request that an object path names, or null for a path of another shape. Internal to the two policies and the attach function.
create function public.payment_request_path_request(p_path text) returns uuid
  language sql immutable set search_path = public, pg_temp as $$
  select case when array_length(string_to_array(p_path, '/'), 1) = 4                                                                    -- mut:path_segments
               and split_part(p_path, '/', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               and split_part(p_path, '/', 3) <> '' and split_part(p_path, '/', 4) <> ''
              then split_part(p_path, '/', 2)::uuid end
$$;
revoke all on function public.payment_request_path_request(text) from public, anon, service_role;
grant execute on function public.payment_request_path_request(text) to authenticated;

create policy storage_payment_request_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-request-files' and split_part(name, '/', 1) = (select public.auth_org_id())::text
    and (select public.is_active_member()) and not (select public.actor_is_light())
    and (select public.org_feature_enabled((select public.auth_org_id()), 'procurement'))
    and exists (select 1 from public.payment_requests r
                 where r.id = public.payment_request_path_request(objects.name)
                   and r.requester_id = (select auth.uid()) and r.status in ('draft', 'returned')));                                    -- mut:upload_own
create policy storage_payment_request_files_select on storage.objects for select to authenticated
  using (bucket_id = 'payment-request-files' and split_part(name, '/', 1) = (select public.auth_org_id())::text
    and (select public.is_active_member()) and not (select public.actor_is_light())
    and exists (select 1 from public.payment_requests r where r.id = public.payment_request_path_request(objects.name)));               -- mut:read_file
