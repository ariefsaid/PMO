-- All authenticated edits and deletes of existing timesheet entries use the guarded week RPC.
-- Direct inserts of new cells remain available and retain the existing RLS and constraints.
-- Rollback: supabase/migrations/rollback/3025_timesheet_direct_write_guard_down.sql
create function public.guard_timesheet_direct_mutation() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  -- A definer RPC runs with its owner's current_user; a direct table request does not.
  if current_user in ('authenticated', 'anon') then
    raise exception 'Reload the week before changing this entry.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_timesheet_direct_mutation() from public, anon, authenticated;
create trigger a1_timesheet_direct_mutation before update or delete on public.timesheet_entries
  for each row execute function public.guard_timesheet_direct_mutation();

-- One database transaction preserves the former batch operation across several weeks or sheets.
-- Each group is still authorized and preimage-checked by save_timesheet_week itself.
create function public.save_timesheet_entries_batch(p_groups jsonb) returns integer
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_group jsonb;
  v_count integer := 0;
  v_week date;
begin
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' then
    raise exception 'A list of timesheet groups is required.' using errcode = '22023';
  end if;
  for v_group in select value from jsonb_array_elements(p_groups)
    order by value->>'timesheet_id' loop
    if nullif(v_group->>'timesheet_id', '') is null or jsonb_typeof(v_group->'upserts') is distinct from 'array' then
      raise exception 'Each group needs its sheet and entries.' using errcode = '22023';
    end if;
    -- Do not assume historical sheets start on Monday. RLS applies to this read,
    -- and save_timesheet_week rechecks ownership and the stored week under lock.
    select t.week_start_date into v_week from public.timesheets t where t.id = (v_group->>'timesheet_id')::uuid;
    if not found then raise exception 'timesheet not found' using errcode = 'P0002'; end if;
    perform public.save_timesheet_week((v_group->>'timesheet_id')::uuid,
      v_week, v_group->'upserts', '{}'::uuid[]);
    v_count := v_count + jsonb_array_length(v_group->'upserts');
  end loop;
  return v_count;
end $$;
revoke all on function public.save_timesheet_entries_batch(jsonb) from public, anon;
grant execute on function public.save_timesheet_entries_batch(jsonb) to authenticated;
