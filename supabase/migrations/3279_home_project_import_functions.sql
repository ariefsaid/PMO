-- 3279_home_project_import_functions.sql — the home project in the people import and the equipment import (REQ-09).
-- dp_home_import_cases decides the rows of one call for both. check returns the decisions. apply decides again and writes each new or
-- changed row through the save function of one row (3276), so an imported row equals a row that was saved by hand.
-- Rows of one person are decided in their order: the second start of a person sees the first.
-- Test: supabase/tests/3275_setup_writers.test.sql. Rollback: rollback/3279_home_project_import_functions_down.sql.
-- drops: people_home_project_check(jsonb) | "return (select coalesce(jsonb_agg(jsonb_build_object('index', r.v -> 'index', 'case', 'unchanged', 'reason', null, 'earlier_project', null," | dp_home_import_cases decides each row now.
-- drops: people_home_project_check(jsonb) | "'ends_on', null, 'first_allowed', null) order by r.n), '[]'::jsonb) from jsonb_array_elements(p_rows) with ordinality r(v, n));" | dp_home_import_cases decides each row now.
-- drops: equipment_home_project_check(jsonb) | "return (select coalesce(jsonb_agg(jsonb_build_object('index', r.v -> 'index', 'case', 'unchanged', 'reason', null, 'earlier_project', null," | dp_home_import_cases decides each row now.
-- drops: equipment_home_project_check(jsonb) | "'ends_on', null, 'first_allowed', null) order by r.n), '[]'::jsonb) from jsonb_array_elements(p_rows) with ordinality r(v, n));" | dp_home_import_cases decides each row now.
-- drops: people_home_project_apply(jsonb) | "return public.people_home_project_check(p_rows);" | apply writes the new and changed rows now.
-- drops: equipment_home_project_apply(jsonb) | "return public.equipment_home_project_check(p_rows);" | apply writes the new and changed rows now.

-- p_kind: people or equipment. p_may_write false: a row that carries a project or a start is refused with no_right, and nothing is looked up.
-- p_allow_new: a row with new_person true may name a person that the same file adds. Only a check allows it.
-- One row out for each row in, in order. subject_id, project_id and starts_on are for apply. answer is what the caller of the import gets.
create function public.dp_home_import_cases(p_org uuid, p_kind text, p_rows jsonb, p_may_write boolean, p_allow_new boolean)
  returns table (n bigint, verdict text, subject_id uuid, project_id uuid, starts_on date, answer jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r record; v_code text; v_project_code text; v_start_text text; v_subject uuid; v_kind text; v_project uuid; v_project_name text; v_start date;
  v_latest jsonb; v_check record; v_case text; v_reason text; v_earlier text; v_ends date; v_first date;
  v_seen jsonb := '{}';                -- code -> the latest home project, with the rows above already counted
  v_added jsonb := '{}';               -- code -> rows admitted earlier in this call, passed to dp_home_start_check
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'an import call holds an array of at most 500 rows' using errcode = '22023';
  end if;
  for r in select x.v, x.ord from jsonb_array_elements(p_rows) with ordinality x(v, ord) order by x.ord loop
    v_code := lower(btrim(coalesce(r.v ->> 'code', '')));
    v_project_code := nullif(btrim(r.v ->> 'project_code'), '');
    v_start_text := nullif(btrim(r.v ->> 'starts_on'), '');
    v_case := 'unchanged'; v_reason := null; v_subject := null; v_kind := null; v_project := null; v_start := null; v_earlier := null; v_ends := null; v_first := null;
    if (v_project_code is not null or v_start_text is not null) and not p_may_write then  -- mut:dp_import_right
      v_reason := 'no_right';
    elsif v_project_code is not null or v_start_text is not null then
      if p_kind = 'people' then
        select w.id, w.kind into v_subject, v_kind from public.people w where w.org_id = p_org and lower(btrim(w.code)) = v_code and w.archived_at is null;
      else
        select a.id into v_subject from public.equipment_assets a where a.org_id = p_org and lower(btrim(a.code)) = v_code and a.archived_at is null;
      end if;
      -- the exact code wins where two codes differ only in case
      select j.id, j.name into v_project, v_project_name from public.projects j
       where j.org_id = p_org and lower(j.code) = lower(v_project_code) order by (j.code = v_project_code) desc limit 1;
      begin v_start := public.dp_require_date(v_start_text); exception when check_violation then v_start := null; end;
      if not v_seen ? v_code then
        v_seen := v_seen || jsonb_build_object(v_code, (select jsonb_build_object('project', h.project_id, 'name', h.project_name, 'start', h.starts_on)
                                                          from public.dp_home_rows(p_org, p_kind, v_subject) h order by h.starts_on desc limit 1));
      end if;
      v_latest := nullif(v_seen -> v_code, 'null'::jsonb);
      v_reason := case
        when v_subject is null and not (p_allow_new and coalesce(r.v ->> 'new_person', '') = 'true') then 'unknown_person'
        when v_kind = 'vendor' then 'vendor_worker'
        when v_project_code is null then 'project_missing'
        when v_start_text is null then 'start_missing'
        when v_project is null then 'unknown_project'
        else null end;
      if v_reason is null then
        select c.* into v_check from public.dp_home_start_check(p_org, p_kind, v_subject, v_project, v_start, coalesce(v_added -> v_code, '[]'::jsonb)) c;
        v_reason := case
          -- a row that is already saved, also an earlier one, needs no other test
          when v_check.verdict = 'unchanged' then null
          when not public.dp_project_takes_homes(p_org, v_project) then 'project_closed'
          when v_start is null then 'bad_start'
          when v_check.verdict = 'refused' then 'not_after_current'  -- mut:dp_import_after
          else 'write' end;
      end if;
      if v_reason = 'write' then
        v_reason := null;
        v_case := case when v_latest is null then 'new' else 'changed' end;
        v_earlier := v_latest ->> 'name';
        v_ends := case when v_earlier is not null then v_start - 1 end;
        v_seen := v_seen || jsonb_build_object(v_code, jsonb_build_object('project', v_project, 'name', v_project_name, 'start', v_start));
        v_added := v_added || jsonb_build_object(v_code, coalesce(v_added -> v_code, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('project_id', v_project, 'starts_on', v_start)));
      elsif v_reason = 'not_after_current' then
        v_first := v_check.first_allowed;
      end if;
    end if;
    if v_reason is not null then v_case := 'refused'; end if;
    return query select r.ord, v_case, v_subject, v_project, v_start,
      jsonb_build_object('index', r.v -> 'index', 'case', v_case, 'reason', v_reason, 'earlier_project', v_earlier, 'ends_on', v_ends, 'first_allowed', v_first);
  end loop;
end $$;
comment on function public.dp_home_import_cases(uuid, text, jsonb, boolean, boolean) is 'What one call of a home project import does with each row. The check and the save of both imports read it.';
revoke all on function public.dp_home_import_cases(uuid, text, jsonb, boolean, boolean) from public, anon, authenticated;
grant execute on function public.dp_home_import_cases(uuid, text, jsonb, boolean, boolean) to service_role;

create or replace function public.people_home_project_check(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not (public.dp_may_write_people_home() or public.actor_may_write_people()) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(c.answer order by c.n), '[]'::jsonb)
            from public.dp_home_import_cases(public.auth_org_id(), 'people', p_rows, public.dp_may_write_people_home(), true) c);
end $$;

create or replace function public.people_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; c record; v_out jsonb := '[]';
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not (public.dp_may_write_people_home() or public.actor_may_write_people()) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  perform pg_advisory_xact_lock(hashtextextended('dp_home_import:' || v_org, 0));   -- one import at a time decides and saves
  for c in select d.* from public.dp_home_import_cases(v_org, 'people', p_rows, public.dp_may_write_people_home(), false) d order by d.n loop
    if c.verdict in ('new', 'changed') then
      perform public.save_people_home_project(jsonb_build_object('worker_id', c.subject_id, 'project_id', c.project_id, 'starts_on', c.starts_on));
    end if;
    v_out := v_out || jsonb_build_array(c.answer);
  end loop;
  return v_out;
end $$;

create or replace function public.equipment_home_project_check(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(c.answer order by c.n), '[]'::jsonb)
            from public.dp_home_import_cases(public.auth_org_id(), 'equipment', p_rows, true, true) c);
end $$;

create or replace function public.equipment_home_project_apply(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; c record; v_out jsonb := '[]';
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  perform pg_advisory_xact_lock(hashtextextended('dp_home_import:' || v_org, 0));   -- one import at a time decides and saves
  for c in select d.* from public.dp_home_import_cases(v_org, 'equipment', p_rows, true, false) d order by d.n loop
    if c.verdict in ('new', 'changed') then
      perform public.save_equipment_home_project(jsonb_build_object('asset_id', c.subject_id, 'project_id', c.project_id, 'starts_on', c.starts_on));
    end if;
    v_out := v_out || jsonb_build_array(c.answer);
  end loop;
  return v_out;
end $$;
