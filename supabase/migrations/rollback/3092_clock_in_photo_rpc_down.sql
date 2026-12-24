-- Rollback of 3092: restore phone_check_in as defined in 1769 and phone_check_in_requests as defined in 1553.
drop function if exists public.phone_check_in(uuid, uuid, double precision, double precision, double precision, numeric, boolean, text);
create function public.phone_check_in(p_work_order_id uuid, p_crew_id uuid, p_lat double precision, p_lng double precision,
                                      p_accuracy double precision, p_hours numeric default 8, p_no_position boolean default false)
  returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_wo public.work_orders;
  v_today date;
  v_worker uuid;
  v_rostered boolean;
  v_follow boolean := false;
  v_dist double precision;
  v_outcome text;
  v_id uuid;
  v_existing public.phone_check_ins;
  v_row jsonb;
  v_leads boolean;
begin
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_wo from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if v_wo.id is null then
    raise exception 'work order not found' using errcode = 'P0002';   -- another org's id reads as absent
  end if;
  if p_hours is null or p_hours < 0 or p_hours > 24 then
    raise exception 'ATT_HOURS: hours run from 0 to 24' using errcode = '22023';
  end if;
  v_today := public.equipment_org_today(v_org);
  select pe.id into v_worker from public.people pe where pe.profile_id = v_uid and pe.org_id = v_org limit 1;
  v_leads := exists (
    select 1 from public.crews c join public.work_order_crews ro on ro.crew_id = c.id and ro.work_order_id = p_work_order_id
     where c.field_controller_id = v_uid and c.org_id = v_org and (p_crew_id is null or c.id = p_crew_id)    -- mut:foreman_leads
       and v_today between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date));
  if v_worker is null then
    raise exception 'PCI_NO_PERSON: this account is not in the workforce register' using errcode = '23514';
  end if;
  if p_crew_id is not null and not v_leads and not exists (
       select 1 from public.crew_members m
        where m.crew_id = p_crew_id and m.worker_id = v_worker and m.org_id = v_org
          and v_today between m.valid_from and coalesce(m.valid_to, 'infinity'::date)) then
    -- 1769: not the person's own crew. They may pick any live crew rostered on this work order today: that is a request
    -- to follow it (never recorded without a supervisor's approval, which records the picked crew).
    if not exists (select 1 from public.work_order_crews ro join public.crews c on c.id = ro.crew_id
                    where ro.work_order_id = p_work_order_id and ro.crew_id = p_crew_id and c.org_id = v_org and c.archived_at is null
                      and v_today between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date)) then
      raise exception 'PCI_CREW: you are not in that crew today' using errcode = '23514';
    end if;
    v_follow := true;
  end if;
  v_rostered := v_leads or exists (
    select 1 from public.crew_members m
      join public.work_order_crews ro on ro.crew_id = m.crew_id and ro.work_order_id = p_work_order_id
     where m.worker_id = v_worker and m.org_id = v_org and (p_crew_id is null or m.crew_id = p_crew_id)
       and v_today between m.valid_from and coalesce(m.valid_to, 'infinity'::date)
       and v_today between ro.valid_from and coalesce(ro.valid_to, 'infinity'::date));
  v_row := jsonb_build_array(jsonb_build_object('worker_id', v_worker, 'status', 'present', 'hours', p_hours));

  -- No area: exactly today's path; no position is read or stored.
  perform set_config('pmo.phone_check_in_crew', coalesce(p_crew_id::text, ''), true);
  if v_wo.area_lat is null then
    if v_follow then
      raise exception 'PCI_FOLLOW_NO_AREA: this work order has no check-in area; ask the foreman of that crew to record you' using errcode = '23514';
    end if;
    perform public.attendance_record(p_work_order_id, v_today, 'phone_check_in', v_row);
    return jsonb_build_object('status', 'recorded', 'outcome', 'no_area');
  end if;

  if p_no_position then
    v_outcome := 'no_position';
  else
    if p_lat is null and p_lng is null and p_accuracy is null then
      return jsonb_build_object('status', 'needs_position');
    end if;
    if p_lat is null or p_lng is null or p_accuracy is null
       or p_lat in ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
       or p_lng in ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
       or p_accuracy in ('NaN'::double precision, 'Infinity'::double precision)
       or p_lat not between -90 and 90 or p_lng not between -180 and 180 or p_accuracy <= 0 then
      raise exception 'PCI_POSITION: the position is missing or not valid' using errcode = '22023';
    end if;
    v_dist := public.geo_distance_m(v_wo.area_lat, v_wo.area_lng, p_lat, p_lng);   -- the unrounded input
    v_outcome := case when v_dist > v_wo.area_radius_m then 'outside'
                      when not v_rostered then 'not_rostered' else 'inside' end;
  end if;

  if v_outcome = 'inside' then
    insert into public.phone_check_ins (org_id, work_order_id, worker_id, requester_id, crew_id, work_date, hours, lat, lng,
                                        accuracy_m, distance_m, outcome, status)
    values (v_org, p_work_order_id, v_worker, v_uid, p_crew_id, v_today, p_hours, round(p_lat::numeric, 5)::double precision,
            round(p_lng::numeric, 5)::double precision, p_accuracy, round(v_dist::numeric, 1), 'inside', 'recorded')
    returning id into v_id;
    -- The attendance record names this check-in row: attendance_record accepts the phone_check_in source for a work
    -- order with an area only inside the transaction that produced it (1465).
    perform set_config('pmo.phone_check_in', v_id::text, true);
    perform public.attendance_record(p_work_order_id, v_today, 'phone_check_in', v_row);
    update public.phone_check_ins q
       set attendance_day_id = (select a.id from public.attendance_days a
                                 where a.worker_id = v_worker and a.work_order_id = p_work_order_id and a.work_date = v_today)
     where q.id = v_id;
    return jsonb_build_object('status', 'recorded', 'outcome', 'inside', 'id', v_id, 'distance_m', round(v_dist::numeric, 1));
  end if;

  -- Outside, not rostered, or no position: one pending request per person, work order and day; no attendance yet.
  select * into v_existing from public.phone_check_ins q
   where q.worker_id = v_worker and q.work_order_id = p_work_order_id and q.work_date = v_today and q.status in ('pending', 'approving');
  if v_existing.id is not null then
    return jsonb_build_object('status', 'pending', 'outcome', v_existing.outcome, 'id', v_existing.id);
  end if;
  insert into public.phone_check_ins (org_id, work_order_id, worker_id, requester_id, crew_id, work_date, hours, lat, lng,
                                      accuracy_m, distance_m, outcome, status)
  values (v_org, p_work_order_id, v_worker, v_uid, p_crew_id, v_today, p_hours,
          case when v_dist is null then null else round(p_lat::numeric, 5)::double precision end,
          case when v_dist is null then null else round(p_lng::numeric, 5)::double precision end,
          case when v_dist is null then null else p_accuracy end,
          case when v_dist is null then null else round(v_dist::numeric, 1) end, v_outcome, 'pending')
  returning id into v_id;
  perform public.log_audit('phone_check_in.requested', v_org, v_uid, v_id, jsonb_build_object('outcome', v_outcome, 'work_order_id', p_work_order_id));
  return jsonb_build_object('status', 'pending', 'outcome', v_outcome, 'id', v_id,
                            'distance_m', case when v_dist is null then null else round(v_dist::numeric, 1) end);
end $$;
revoke all on function public.phone_check_in(uuid, uuid, double precision, double precision, double precision, numeric, boolean) from public, anon;
grant execute on function public.phone_check_in(uuid, uuid, double precision, double precision, double precision, numeric, boolean) to authenticated;
drop function if exists public.phone_check_in_requests();
create function public.phone_check_in_requests()
  returns table (id uuid, work_order_id uuid, work_order_title text, worker_name text, crew_id uuid, crew_name text, work_date date,
                 hours numeric, outcome text, distance_m numeric, accuracy_m double precision, checked_in_at timestamptz,
                 area_lat double precision, area_lng double precision, area_radius_m double precision)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();
  return query
    select q.id, q.work_order_id, w.title, pe.name, q.crew_id, c.name, q.work_date, q.hours, q.outcome, q.distance_m, q.accuracy_m, q.checked_in_at,
           w.area_lat, w.area_lng, w.area_radius_m
      from public.phone_check_ins q
      join public.work_orders w on w.id = q.work_order_id
      join public.people pe on pe.id = q.worker_id
      left join public.crews c on c.id = q.crew_id
     where q.org_id = public.auth_org_id() and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
     order by q.checked_in_at, q.id
     limit 200;
end $$;
revoke all on function public.phone_check_in_requests() from public, anon;
grant execute on function public.phone_check_in_requests() to authenticated;
