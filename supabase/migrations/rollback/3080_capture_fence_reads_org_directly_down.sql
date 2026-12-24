-- Restores the 2690 body of fence_capture_source_change.
create or replace function public.fence_capture_source_change() returns trigger
  language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_old uuid; v_new uuid; v_org uuid;
begin
  if tg_op <> 'INSERT' then
    v_old := case when tg_table_name='organizations' then (to_jsonb(old)->>'id')::uuid else (to_jsonb(old)->>'org_id')::uuid end;
  end if;
  if tg_op <> 'DELETE' then
    v_new := case when tg_table_name='organizations' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'org_id')::uuid end;
  end if;
  for v_org in select distinct x from unnest(array[v_old,v_new]) x where x is not null order by x loop
    perform pg_advisory_xact_lock_shared(hashtextextended('capture-fence:' || v_org::text,0));
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
