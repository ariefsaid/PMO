-- 3080: the capture fence reads the organisation of the row directly, not through a JSON copy of the whole row. It sits on 22 tables
-- and ran for every row written to them. Same locks: the shared lock for the organisation of the old row and of the new row, each
-- taken once, the smaller id first, none for a missing organisation. An organisations row is fenced by its own id.
-- Function name, definer status, search path and grants are unchanged. Test: tests/3080_capture_fence_reads_org_directly.test.sql.
-- Rollback: rollback/3080_capture_fence_reads_org_directly_down.sql.
-- drops: fence_capture_source_change() | "v_old := case when tg_table_name='organizations' then (to_jsonb(old)->>'id')::uuid else (to_jsonb(old)->>'org_id')::uuid end;" | The organisation was read from a JSON copy of the row and the ids sorted in a query. Now read from the row and ordered in place (3080).
-- drops: fence_capture_source_change() | "v_new := case when tg_table_name='organizations' then (to_jsonb(new)->>'id')::uuid else (to_jsonb(new)->>'org_id')::uuid end;" | The organisation was read from a JSON copy of the row and the ids sorted in a query. Now read from the row and ordered in place (3080).
-- drops: fence_capture_source_change() | "for v_org in select distinct x from unnest(array[v_old,v_new]) x where x is not null order by x loop" | The organisation was read from a JSON copy of the row and the ids sorted in a query. Now read from the row and ordered in place (3080).
-- drops: fence_capture_source_change() | "perform pg_advisory_xact_lock_shared(hashtextextended('capture-fence:' || v_org::text,0));" | The organisation was read from a JSON copy of the row and the ids sorted in a query. Now read from the row and ordered in place (3080).
-- drops: fence_capture_source_change() | "end loop;" | The organisation was read from a JSON copy of the row and the ids sorted in a query. Now read from the row and ordered in place (3080).
create or replace function public.fence_capture_source_change() returns trigger
  language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_old uuid; v_new uuid; v_org uuid;
begin
  if tg_op <> 'INSERT' then
    if tg_table_name = 'organizations' then v_old := old.id; else v_old := old.org_id; end if;
  end if;
  if tg_op <> 'DELETE' then
    if tg_table_name = 'organizations' then v_new := new.id; else v_new := new.org_id; end if;
  end if;
  -- Lock each distinct organisation once, the smaller id first (as the earlier "order by" did).
  if v_old is not null and v_new is not null and v_new < v_old then
    v_org := v_old; v_old := v_new; v_new := v_org;
  end if;
  if v_old is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('capture-fence:' || v_old::text,0));
  end if;
  if v_new is not null and v_new is distinct from v_old then
    perform pg_advisory_xact_lock_shared(hashtextextended('capture-fence:' || v_new::text,0));
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
