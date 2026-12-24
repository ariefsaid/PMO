-- 3093_clock_in_photo_purge.sql -- #3237: a clock-in photo is deleted 90 days after the decision (the check-in time while no decision exists),
-- the same clock as the position purge of 1467. An upload that no check-in uses is deleted after 1 day.
-- Postgres cannot delete a Storage object, so a scheduled Edge Function (checkin-photo-purge) deletes it through the Storage API and then
-- clears the path. A failed delete leaves the path, so the next run tries again. Both RPCs answer service_role only.
-- The tick follows 1222 and 2955: the function URL and its own bearer secret are read from Vault (checkin_photo_purge_fn_url and
-- checkin_photo_purge_fn_secret). With either missing the tick does nothing. The function reads the same secret as CHECKIN_PHOTO_PURGE_SECRET.
-- Rollback: supabase/migrations/rollback/3093_clock_in_photo_purge_down.sql

create function public.checkin_photos_due(p_limit integer default 100)
  returns table (kind text, id uuid, path text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'limit 1..200' using errcode = '22023';
  end if;
  return query
    (select 'expired'::text, q.id, q.photo_path
       from public.phone_check_ins q
      where q.photo_path is not null and coalesce(q.decided_at, q.checked_in_at) < now() - interval '90 days'
      order by coalesce(q.decided_at, q.checked_in_at), q.id
      limit p_limit)
    union all
    (select 'orphan'::text, null::uuid, o.name
       from storage.objects o
      where o.bucket_id = 'checkin-photos' and o.created_at < now() - interval '1 day'
        and not exists (select 1 from public.phone_check_ins q where q.photo_path = o.name)
      order by o.created_at, o.name
      limit p_limit);
end $$;
revoke all on function public.checkin_photos_due(integer) from public, anon, authenticated;
grant execute on function public.checkin_photos_due(integer) to service_role;

create function public.checkin_photo_clear(p_id uuid, p_path text)
  returns void
  language sql security definer set search_path = public, pg_temp as $$
  update public.phone_check_ins set photo_path = null where id = p_id and photo_path = p_path
$$;
revoke all on function public.checkin_photo_clear(uuid, text) from public, anon, authenticated;
grant execute on function public.checkin_photo_clear(uuid, text) to service_role;

create function public.checkin_photo_purge_tick() returns void
  language plpgsql security definer set search_path = public, vault, net, pg_temp as $$
declare v_url text; v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'checkin_photo_purge_fn_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'checkin_photo_purge_fn_secret';
  if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then
    perform net.http_post(url := v_url, headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret));
  end if;
end $$;
revoke all on function public.checkin_photo_purge_tick() from public, anon, authenticated;
select cron.schedule('checkin-photo-purge-tick', '20 * * * *', 'select public.checkin_photo_purge_tick()');
