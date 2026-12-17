-- 3008_dsr_save_draft_expected_revision.sql — a report save can say which revision it was based on (#3570).
-- dsr_save_draft(p jsonb) keeps its signature. Saving an EXISTING report now needs the key `expected_revision` (the report's updated_at as last read):
-- a missing or null revision, or one that differs from the stored updated_at, is refused with DS002 / 'DSR_STALE: ...'. The comparison runs after the
-- existing `for update` row lock and after the not-found, status and membership checks (those refusals are unchanged and still win), in the same
-- transaction as the update and the line replacement, so it is atomic. A create (no id) and the replay of a create by client_request_id need no revision.
-- Every earlier line of the 2132 definition is kept; the three additions are the v_expected declaration, its parse, and the check.
-- A retry whose first write already landed is refused too (its updated_at moved): the client reads the report and treats it as saved only when the contents match.
-- Reversal: rollback/3008_dsr_save_draft_expected_revision_down.sql. Proven by supabase/tests/3008_dsr_stale_write.test.sql.
CREATE OR REPLACE FUNCTION public.dsr_save_draft(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_id uuid; v_req uuid; v_wo record; v_date date; r public.daily_site_reports;
  v_variant uuid; v_weather uuid; v_start time; v_end time; v_crew uuid; v_person uuid; v_area uuid;
  v_expected timestamptz;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.dsr_require_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'report must be an object' using errcode = '22023'; end if;
  begin v_id := (p->>'id')::uuid; v_req := (p->>'client_request_id')::uuid; v_variant := (p->>'variant_id')::uuid;
        v_weather := (p->>'weather_id')::uuid; v_start := (p->>'start_time')::time; v_end := (p->>'end_time')::time;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- The link is optional and a payload without the keys leaves it as it is (a queued older client never wipes it).
  begin v_crew := (p->>'crew_id')::uuid; v_person := (p->>'person_id')::uuid; v_area := (p->>'area_id')::uuid;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  -- 3008: an optional revision the caller last read (the report's updated_at). Absent = the old behaviour, so an older client is unchanged.
  begin v_expected := (p->>'expected_revision')::timestamptz;
  exception when others then raise exception 'malformed report field' using errcode = '22023'; end;

  if v_id is null then
    -- NFR-DSR-004: a retried create returns the report it already made.
    if v_req is not null then
      select id into v_id from public.daily_site_reports where org_id = v_org and client_request_id = v_req;
      if v_id is not null then return v_id; end if;
    end if;
    begin v_date := (p->>'work_date')::date; exception when others then v_date := null; end;
    if v_date is null then raise exception 'work_date is required' using errcode = '22023'; end if;
    select w.id, w.project_id, w.status into v_wo from public.work_orders w
     where w.id = (p->>'work_order_id')::uuid and w.org_id = v_org;
    if v_wo.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
    if not public.dsr_may_enter(v_wo.project_id) then
      raise exception 'you cannot enter site reports on this project' using errcode = '42501';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('dsr:' || v_wo.id::text || ':' || v_date::text, 0));
    if exists (select 1 from public.daily_site_reports d where d.work_order_id = v_wo.id and d.work_date = v_date
                and d.supersedes_id is null and d.archived_at is null) then
      raise exception 'A report exists for this date' using errcode = '23505';
    end if;
    insert into public.daily_site_reports (org_id, project_id, work_order_id, work_date, author_id, client_request_id)
    values (v_org, v_wo.project_id, v_wo.id, v_date, v_uid, v_req) returning * into r;
    perform public.dsr_log(r.id, v_org, 'created', null);
  else
    select * into r from public.daily_site_reports where id = v_id and org_id = v_org for update;
    if r.id is null then raise exception 'report not found' using errcode = 'P0002'; end if;
    if r.status not in ('draft','returned') then
      raise exception 'only a draft or returned report can be edited' using errcode = '42501';
    end if;
    if r.author_id <> v_uid and not public.dsr_may_enter(r.project_id) then
      raise exception 'you cannot edit this report' using errcode = '42501';
    end if;
    -- Checked under the row lock taken above, so a second writer cannot slip between this check and the update below.
    if v_expected is null or r.updated_at is distinct from v_expected then
      raise exception 'DSR_STALE: read the report again before saving it' using errcode = 'DS002';
    end if;
  end if;

  if v_variant is not null and not exists (select 1 from public.rate_catalogue_variants v where v.id = v_variant and v.project_id = r.project_id) then
    raise exception 'work location must belong to this contract' using errcode = '23514';
  end if;
  if v_weather is not null and not exists (select 1 from public.dsr_weather_conditions w where w.id = v_weather and w.org_id = v_org) then
    raise exception 'unknown weather' using errcode = '23503';
  end if;
  if p ? 'crew_id' or p ? 'person_id' then
    if v_crew is not null and v_person is not null then
      raise exception 'SR_LINK: link a report to a crew or to a person, not both' using errcode = '23514';
    end if;
    if v_crew is not null and not exists (select 1 from public.crews c where c.id = v_crew and c.org_id = v_org) then
      raise exception 'SR_LINK: unknown crew' using errcode = '23503';
    end if;
    if v_person is not null and not exists (select 1 from public.people pe where pe.id = v_person and pe.org_id = v_org) then
      raise exception 'SR_LINK: unknown person' using errcode = '23503';
    end if;
    update public.daily_site_reports set crew_id = v_crew, person_id = v_person where id = r.id;
  end if;
  if p ? 'area_id' then
    if v_area is not null and not exists (select 1 from public.work_order_areas a where a.id = v_area and a.org_id = v_org) then
      raise exception 'AREA_UNKNOWN: unknown area' using errcode = '23503';
    end if;
    update public.daily_site_reports set area_id = v_area where id = r.id;
  end if;
  update public.daily_site_reports set variant_id = v_variant, start_time = v_start, end_time = v_end, weather_id = v_weather,
         weather_note = nullif(btrim(coalesce(p->>'weather_note', '')), ''), note = nullif(btrim(coalesce(p->>'note', '')), ''),
         updated_at = now()
   where id = r.id returning * into r;
  perform public.dsr_replace_lines(r, p);
  return r.id;
end $function$;
