-- #3096: interval schedules use the existing recipient and report pipeline.
-- drops: scheduled_report_tick() | "r record; v_local timestamp; v_date date; v_key text; v_from date; v_rows integer; v_total integer := 0;" | the declare line gains v_slot for hourly runs
-- drops: scheduled_report_tick() | "v_key  := r.kind || ':' || v_date::text;" | an hourly run keys on its hour, and the daily key keeps one space before :=
alter table public.scheduled_reports drop constraint scheduled_reports_frequency_check;
alter table public.scheduled_reports add constraint scheduled_reports_frequency_check check (frequency in ('daily', 'weekly', 'hourly'));
alter table public.scheduled_reports add column interval_hours integer, add column interval_end_time time;
alter table public.scheduled_reports add constraint scheduled_reports_interval_check check (
  frequency <> 'hourly' or (interval_hours between 1 and 23 and interval_end_time > send_time
    and interval_hours is not null and interval_end_time is not null)
);

-- Window is start-inclusive and end-exclusive. Ticks in the same slot share a run key.
create function public.scheduled_report_interval_slot(p_local timestamp, p_start time, p_end time, p_hours integer)
returns timestamp language sql immutable set search_path = public, pg_temp as $$
  select case when p_local::time >= p_start and p_local::time < p_end and p_hours between 1 and 23
    then p_local::date + p_start + floor(extract(epoch from (p_local::time - p_start)) / (p_hours * 3600)) * (p_hours * interval '1 hour')
    else null end
$$;
revoke all on function public.scheduled_report_interval_slot(timestamp, time, time, integer) from public, anon, authenticated;

-- Delegate all existing authorization and recipient checks to the existing save function.
create function public.save_scheduled_report_interval(
  p_id uuid, p_name text, p_kind text, p_send_time text, p_user_ids uuid[], p_roles text[], p_enabled boolean,
  p_interval_hours integer, p_interval_end_time text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_start time := p_send_time::time; v_end time := p_interval_end_time::time;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_interval_hours is null or p_interval_hours not between 1 and 23 or v_end is null
     or v_start is null or v_end <= v_start then
    raise exception 'invalid interval or working hours' using errcode = '22023';
  end if;
  v_id := public.save_scheduled_report(p_id, p_name, p_kind, 'daily', null, v_start, p_user_ids, p_roles, p_enabled);
  update public.scheduled_reports set frequency = 'hourly', interval_hours = p_interval_hours, interval_end_time = v_end
    where id = v_id;
  return v_id;
end $$;
revoke all on function public.save_scheduled_report_interval(uuid, text, text, text, uuid[], text[], boolean, integer, text) from public, anon;
grant execute on function public.save_scheduled_report_interval(uuid, text, text, text, uuid[], text[], boolean, integer, text) to authenticated;

create or replace function public.scheduled_report_tick() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record; v_local timestamp; v_slot timestamp; v_date date; v_key text; v_from date; v_rows integer; v_total integer := 0;
begin
  for r in
    select sr.*, o.default_timezone as tz, coalesce(os.locale, 'en') as loc
      from public.scheduled_reports sr
      join public.organizations o on o.id = sr.org_id
      left join public.email_org_settings os on os.org_id = sr.org_id
     where sr.enabled and sr.archived_at is null
  loop
    v_local := now() at time zone r.tz;
    v_date  := v_local::date;
    if r.frequency = 'hourly' then
      v_slot := public.scheduled_report_interval_slot(v_local, r.send_time, r.interval_end_time, r.interval_hours);
      continue when v_slot is null;
      continue when r.created_at > (v_slot at time zone r.tz);
      v_key := r.kind || ':' || to_char(v_slot, 'YYYY-MM-DD HH24:MI:SS');
    else
      continue when v_local::time < r.send_time;
      continue when r.frequency = 'weekly' and extract(isodow from v_date)::int <> r.weekday;
      continue when r.created_at > ((v_date + r.send_time) at time zone r.tz);
      v_key := r.kind || ':' || v_date::text;
    end if;
    v_from := case when r.frequency = 'weekly' then v_date - 6 else v_date end;
    insert into public.scheduled_report_runs (report_id, period_key, org_id) values (r.id, v_key, r.org_id)
      on conflict do nothing;
    get diagnostics v_rows = row_count;
    continue when v_rows = 0;
    -- A schedule an Admin created queues as 1463 has it. One the Project Control Manager role created never queues to a field
    -- account, whether the person is named or matched by role, even when they became one after the schedule was saved.
    insert into public.email_outbox (org_id, recipient_id, event_key, report_id, period_key, subject, body)
    select r.org_id, p.id, 'scheduled_report', r.id, v_key, c.subject, c.body
      from public.profiles p
      cross join lateral public.scheduled_report_content(r.kind, r.org_id, p.id, v_from, v_date, r.loc, r.name) c
     where p.org_id = r.org_id
       and (   (p.id = any (r.recipient_user_ids) and (r.managed_by = 'admin' or not public.is_light_role_key(p.built_in_role)))
            or (p.role::text = any (r.recipient_roles) and not public.is_light_role_key(p.built_in_role)))
       and nullif(btrim(p.email), '') is not null
       and public.is_active_member(p.id)
       and not exists (select 1 from public.email_user_prefs u where u.user_id = p.id and u.opted_out)
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    update public.scheduled_report_runs set queued = v_rows where report_id = r.id and period_key = v_key;
    v_total := v_total + v_rows;
  end loop;
  -- Retention: finished report rows and run records are kept 90 days.
  delete from public.email_outbox where report_id is not null and status in ('sent','failed') and created_at < now() - interval '90 days';
  delete from public.scheduled_report_runs where created_at < now() - interval '90 days';
  return v_total;
end $$;
revoke all on function public.scheduled_report_tick() from public, anon, authenticated;
grant execute on function public.scheduled_report_tick() to service_role;
