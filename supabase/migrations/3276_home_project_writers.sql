-- 3276_home_project_writers.sql — the home project of a person and of a machine, by start date (REQ-07, REQ-08).
--   save_people_home_project, save_equipment_home_project and the two reads get their real bodies.
--   cancel_people_home_project and cancel_equipment_home_project are new. Each removes one move that has not started.
--   dp_home_rows reads either table in one shape. dp_project_takes_homes is the one test of a project that can be a home project.
-- Refusal: DP_NOT_FUTURE 23514, a cancel of a move that starts today or earlier, by the local day of the organisation.
-- The same start replaces the project on the same row, unless the form was opened on another one (id of the save, 3275): DP_STALE 40001. Every other row stays, so a past day keeps its home project.
-- Test: supabase/tests/3275_setup_writers.test.sql. Rollback: rollback/3276_home_project_writers_down.sql.
-- drops: save_people_home_project(jsonb) | "return '{\"id\": null}'::jsonb;" | The empty answer of 3271 gives way to the saved row.
-- drops: save_equipment_home_project(jsonb) | "return '{\"id\": null}'::jsonb;" | The empty answer of 3271 gives way to the saved row.
-- drops: get_people_home_projects(uuid) | "return '[]'::jsonb;" | The empty answer of 3271 gives way to the rows.
-- drops: get_equipment_home_projects(uuid) | "return '[]'::jsonb;" | The empty answer of 3271 gives way to the rows.

-- A project of the organisation that is not archived, lost or declined.
create function public.dp_project_takes_homes(p_org uuid, p_project uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.projects j where j.id = p_project and j.org_id = p_org and j.archived_at is null and j.status not in ('Loss Tender', 'Declined'))  -- mut:dp_home_closed
$$;
comment on function public.dp_project_takes_homes(uuid, uuid) is 'True for a project that can be a home project. The save of one row and both imports ask it.';

-- p_kind: people or equipment. p_subject: the person or the machine.
create function public.dp_home_rows(p_org uuid, p_kind text, p_subject uuid)
  returns table (id uuid, project_id uuid, project_name text, starts_on date, created_by uuid, created_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select h.id, h.project_id, j.name, h.starts_on, h.created_by, h.created_at
    from (select w.id, w.project_id, w.starts_on, w.created_by, w.created_at from public.people_home_projects w
           where p_kind = 'people' and w.org_id = p_org and w.worker_id = p_subject
          union all
          select e.id, e.project_id, e.starts_on, e.created_by, e.created_at from public.equipment_home_projects e
           where p_kind = 'equipment' and e.org_id = p_org and e.asset_id = p_subject) h
    left join public.projects j on j.id = h.project_id
$$;
comment on function public.dp_home_rows(uuid, text, uuid) is 'The home projects of one person or machine. The two reads and the two imports read it.';

-- The answer of both reads: HomeProjectRow of contract.ts, newest start first.
create function public.dp_home_answer(p_org uuid, p_kind text, p_subject uuid) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'projectId', h.project_id, 'projectName', h.project_name, 'startsOn', h.starts_on,
                                               'changedBy', u.full_name, 'changedAt', h.created_at) order by h.starts_on desc), '[]'::jsonb)
    from public.dp_home_rows(p_org, p_kind, p_subject) h left join public.profiles u on u.id = h.created_by
$$;
revoke all on function public.dp_project_takes_homes(uuid, uuid) from public, anon, authenticated;
revoke all on function public.dp_home_rows(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.dp_home_answer(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.dp_project_takes_homes(uuid, uuid) to service_role;
grant execute on function public.dp_home_rows(uuid, text, uuid) to service_role;
grant execute on function public.dp_home_answer(uuid, text, uuid) to service_role;

-- ── the writes ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.save_people_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_worker uuid; v_kind text; v_project uuid; v_starts date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_write_people_home() then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select w.id, w.kind into v_worker, v_kind from public.people w where w.id = (p ->> 'worker_id')::uuid and w.org_id = v_org for no key update;
  if not found then raise exception 'DP_NOT_FOUND: this person does not exist' using errcode = 'P0002'; end if;
  if v_kind = 'vendor' then  -- mut:dp_home_vendor
    raise exception 'DP_VENDOR_WORKER: a person of a vendor has no home project' using errcode = '23514';
  end if;
  v_project := (p ->> 'project_id')::uuid;
  if v_project is not null and not public.dp_project_takes_homes(v_org, v_project) then
    raise exception 'DP_NOT_FOUND: this project does not exist or is closed' using errcode = 'P0002';
  end if;
  v_starts := public.dp_require_date(p ->> 'starts_on');
  insert into public.people_home_projects as h (org_id, worker_id, project_id, starts_on) values (v_org, v_worker, v_project, v_starts)
    on conflict (worker_id, starts_on) do update set project_id = excluded.project_id, created_by = (select auth.uid()), created_at = now()
      where not (p ? 'id') or h.id = (p ->> 'id')::uuid returning h.id into v_id;  -- mut:dp_stale_home
  if v_id is null then raise exception 'DP_STALE: this changed since the form was opened' using errcode = '40001'; end if;
  perform public.log_audit('people_home_project.save', v_org, auth.uid(), v_id, jsonb_build_object('worker_id', v_worker, 'project_id', v_project, 'starts_on', v_starts));
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.save_equipment_home_project(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_asset uuid; v_project uuid; v_starts date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select a.id into v_asset from public.equipment_assets a where a.id = (p ->> 'asset_id')::uuid and a.org_id = v_org for no key update;
  if not found then raise exception 'DP_NOT_FOUND: this machine does not exist' using errcode = 'P0002'; end if;
  v_project := (p ->> 'project_id')::uuid;
  if v_project is not null and not public.dp_project_takes_homes(v_org, v_project) then
    raise exception 'DP_NOT_FOUND: this project does not exist or is closed' using errcode = 'P0002';
  end if;
  v_starts := public.dp_require_date(p ->> 'starts_on');
  insert into public.equipment_home_projects as h (org_id, asset_id, project_id, starts_on) values (v_org, v_asset, v_project, v_starts)
    on conflict (asset_id, starts_on) do update set project_id = excluded.project_id, created_by = (select auth.uid()), created_at = now()
      where not (p ? 'id') or h.id = (p ->> 'id')::uuid returning h.id into v_id;  -- mut:dp_stale_home
  if v_id is null then raise exception 'DP_STALE: this changed since the form was opened' using errcode = '40001'; end if;
  perform public.log_audit('equipment_home_project.save', v_org, auth.uid(), v_id, jsonb_build_object('asset_id', v_asset, 'project_id', v_project, 'starts_on', v_starts));
  return jsonb_build_object('id', v_id);
end $$;

-- p_id: a row of people_home_projects. Right: the right of the save. Refusals: DP_ROLE, DP_NOT_FOUND, DP_NOT_FUTURE.
create function public.cancel_people_home_project(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_row public.people_home_projects;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.dp_may_write_people_home() then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select h.* into v_row from public.people_home_projects h where h.id = p_id and h.org_id = v_org for update;
  if not found then raise exception 'DP_NOT_FOUND: this home project does not exist' using errcode = 'P0002'; end if;
  if v_row.starts_on <= public.org_today(v_org) then  -- mut:dp_cancel_future
    raise exception 'DP_NOT_FUTURE: only a move that has not started can be cancelled' using errcode = '23514';
  end if;
  delete from public.people_home_projects h where h.id = p_id;
  perform public.log_audit('people_home_project.cancel', v_org, auth.uid(), p_id, jsonb_build_object('worker_id', v_row.worker_id, 'project_id', v_row.project_id, 'starts_on', v_row.starts_on));
end $$;

-- p_id: a row of equipment_home_projects. Right: the right of the save. Refusals: DP_ROLE, DP_NOT_FOUND, DP_NOT_FUTURE.
create function public.cancel_equipment_home_project(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_row public.equipment_home_projects;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_manager_rights(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select h.* into v_row from public.equipment_home_projects h where h.id = p_id and h.org_id = v_org for update;
  if not found then raise exception 'DP_NOT_FOUND: this home project does not exist' using errcode = 'P0002'; end if;
  if v_row.starts_on <= public.org_today(v_org) then  -- mut:dp_cancel_future
    raise exception 'DP_NOT_FUTURE: only a move that has not started can be cancelled' using errcode = '23514';
  end if;
  delete from public.equipment_home_projects h where h.id = p_id;
  perform public.log_audit('equipment_home_project.cancel', v_org, auth.uid(), p_id, jsonb_build_object('asset_id', v_row.asset_id, 'project_id', v_row.project_id, 'starts_on', v_row.starts_on));
end $$;
revoke all on function public.cancel_people_home_project(uuid), public.cancel_equipment_home_project(uuid) from public, anon;
grant execute on function public.cancel_people_home_project(uuid), public.cancel_equipment_home_project(uuid) to authenticated, service_role;

-- ── the reads ───────────────────────────────────────────────────────────────────────────────────────
-- The test of people_select (1536): the planning roles, the people documents right, the manager of the person and the person.
create or replace function public.get_people_home_projects(p_worker uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not exists (select 1 from public.people w where w.id = p_worker and w.org_id = (select public.auth_org_id())
                  and ((select public.auth_role()) in ('Admin', 'Project Manager', 'Finance', 'Executive') or w.manager_id = (select auth.uid()) or w.profile_id = (select auth.uid())  -- mut:dp_home_read
                       or public.actor_has_person_documents_access())) then
    return '[]'::jsonb;
  end if;
  return public.dp_home_answer(public.auth_org_id(), 'people', p_worker);
end $$;

create or replace function public.get_equipment_home_projects(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.dp_home_answer(public.auth_org_id(), 'equipment', p_asset);
end $$;
