-- 3093_clock_in_photo_purge.sql -- #3237: a clock-in photo is deleted 90 days after the decision (the check-in time while no decision exists),
-- the same clock as the position purge of 1467. An upload that no check-in uses is deleted after 1 day.
-- Postgres cannot delete a Storage object, so a scheduled Edge Function (checkin-photo-purge) deletes it through the Storage API and then
-- clears the path. It runs once a day, takes batches of 200 and goes on until nothing is due or its time limit is reached.
-- checkin_photo_clear clears only the paths whose object is no longer in the bucket. So an object that is already missing is cleared,
-- and a path whose delete failed stays for the next run. Both RPCs answer service_role only.
-- The due read matches the partial index phone_check_ins_photo_due_idx (3091) in predicate and order. The unused-upload read joins
-- phone_check_ins on photo_path, which the unique index phone_check_ins_photo_path_key (3091) serves.
-- The tick follows 1222 and 2955: the function URL and its own bearer secret are read from Vault (checkin_photo_purge_fn_url and
-- checkin_photo_purge_fn_secret). With either missing the tick does nothing. The function reads the same secret as CHECKIN_PHOTO_PURGE_SECRET.
-- Rollback: supabase/migrations/rollback/3093_clock_in_photo_purge_down.sql

create function public.checkin_photos_due(p_kind text, p_limit integer default 200)
  returns table (path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'limit 1..200' using errcode = '22023';
  end if;
  if p_kind = 'expired' then
    return query
      select q.photo_path
        from public.phone_check_ins q
       where q.photo_path is not null and coalesce(q.decided_at, q.checked_in_at) < now() - interval '90 days'
       order by coalesce(q.decided_at, q.checked_in_at), q.id
       limit p_limit;
  elsif p_kind = 'orphan' then
    return query
      select o.name
        from storage.objects o
       where o.bucket_id = 'checkin-photos' and o.created_at < now() - interval '1 day'
         and not exists (select 1 from public.phone_check_ins q where q.photo_path = o.name)
       order by o.created_at, o.name
       limit p_limit;
  else
    raise exception 'kind expired or orphan' using errcode = '22023';
  end if;
end $$;
revoke all on function public.checkin_photos_due(text, integer) from public, anon, authenticated;
grant execute on function public.checkin_photos_due(text, integer) to service_role;

-- Clears, in one update, the path of every check-in in the list whose object is gone from the bucket. Returns how many it cleared.
create function public.checkin_photo_clear(p_paths text[])
  returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  update public.phone_check_ins q set photo_path = null
   where q.photo_path = any (p_paths)
     and not exists (select 1 from storage.objects o where o.bucket_id = 'checkin-photos' and o.name = q.photo_path);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.checkin_photo_clear(text[]) from public, anon, authenticated;
grant execute on function public.checkin_photo_clear(text[]) to service_role;

create function public.checkin_photo_purge_tick() returns void
  language plpgsql security definer set search_path = public, vault, net, pg_temp as $$
declare v_url text; v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'checkin_photo_purge_fn_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'checkin_photo_purge_fn_secret';
  if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then
    -- The function works for up to 100 seconds, so the call waits longer than that.
    perform net.http_post(url := v_url, headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret), timeout_milliseconds := 120000);
  elsif exists (select 1 from public.checkin_photos_due('expired', 1)) then
    -- Photos are promised to be gone after 90 days, so a missing setup fails the job (cron.job_run_details) instead of passing in silence.
    raise exception 'clock-in photos are due for deletion but the Vault rows checkin_photo_purge_fn_url and checkin_photo_purge_fn_secret are not set';
  end if;
end $$;
revoke all on function public.checkin_photo_purge_tick() from public, anon, authenticated;
select cron.schedule('checkin-photo-purge-tick', '20 3 * * *', 'select public.checkin_photo_purge_tick()');
