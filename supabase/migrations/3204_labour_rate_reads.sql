-- 3204_labour_rate_reads.sql — the people with their labour rate, and one person's rates and changes (ADR-0120, amendment).
--   labour_rate_people: every own person who is active, every login with an own rate and no people row, and every former own person
--   who still has approved hours without a rate. With the rate of today, the version of the own rates and the hours without a rate.
--   labour_person_rates: one person, the rates that are theirs or that priced their hours, and the newest 50 changes.
--   Both answer one JSON value, so no row limit cuts a list. Amounts and hours are text. Admin, Finance and Executive only.
--   Hours without a rate are counted by coverage: the days on which a person has a rate are one set of date ranges, and each
--   approved day is tested against it. The same hours as the lines of labour_cost_lines without a rate, without pricing the rest.
--   The switch does not change these reads: rates are set up before the money is turned on.
-- Proven by supabase/tests/3204_labour_rate_reads.test.sql. Reverse: supabase/migrations/rollback/3204_labour_rate_reads_down.sql.

create function public.labour_rate_read_gate() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_active_member() or public.auth_role() is null or public.auth_role() not in ('Admin', 'Finance', 'Executive') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return public.auth_org_id();
end $$;
revoke all on function public.labour_rate_read_gate() from public, anon, authenticated;

-- The entries of the list, or the entry of one person (p_worker, or p_profile for a login without a people row).
create function public.labour_rate_entries(p_org uuid, p_as_of date, p_worker uuid default null, p_profile uuid default null)
returns table(name text, hours numeric, entry jsonb)
language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_one boolean := num_nonnulls(p_worker, p_profile) > 0;
begin
  return query
  with own as materialized (
    select * from public.labour_own_rate_persons(p_org)
  ), persons as materialized (
    -- One row for each person: a people row, or a login without one that has an own rate or approved hours.
    select w.id as person, w.id as worker_id, w.profile_id, w.name, w.code, w.archived_at is null as active
      from public.people w where w.org_id = p_org and w.kind = 'own' and (not v_one or w.id = p_worker)
    union all
    select p.id, null, p.id, p.full_name, null, p.status = 'active'
      from public.profiles p
     where p.org_id = p_org and (case when v_one then p.id = p_profile else p.id in (select r.person_id from public.labour_cost_rates r where r.org_id = p_org and r.archived_at is null)
                                      or p.id in (select t.user_id from public.timesheets t where t.org_id = p_org and t.status = 'Approved') end)
       and not exists (select 1 from public.people w where w.profile_id = p.id)
  ), logins as materialized (
    -- A login's timesheets belong to its live people row, else the newest former one, as in labour_cost_lines.
    select distinct on (s.profile_id) s.profile_id, s.person from (
      select w.profile_id, w.id as person, w.archived_at from public.people w where w.org_id = p_org and w.profile_id is not null
      union all select s.profile_id, s.person, null from persons s where s.worker_id is null) s
     order by s.profile_id, (s.archived_at is null) desc, s.archived_at desc, s.person
  ), held as materialized (
    -- The days on which each class assignment is the newest one in force.
    select a.worker_id, a.class_id, datemultirange(daterange(a.effective_from, a.effective_to, '[]'))
             - coalesce((select range_agg(daterange(b.effective_from, b.effective_to, '[]')) from public.labour_class_assignments b
                          where b.worker_id = a.worker_id and b.org_id = p_org and b.archived_at is null and b.effective_from > a.effective_from), '{}') as days
      from public.labour_class_assignments a where a.org_id = p_org and a.archived_at is null and (not v_one or a.worker_id = p_worker)
  ), shared as materialized (
    select r.subject_kind, r.role_key, r.class_id, range_agg(daterange(r.effective_from, r.effective_to, '[]')) as days
      from public.labour_cost_rates r where r.org_id = p_org and r.subject_kind in ('class', 'role') and r.archived_at is null
     group by r.subject_kind, r.role_key, r.class_id
  ), covered as materialized (
    -- The days on which a person (a people row for attendance, a login for timesheets) has a rate.
    select c.person, range_agg(c.days) as days from (
      select o.person, datemultirange(daterange(o.effective_from, o.effective_to, '[]')) as days from own o
      union all select h.worker_id, h.days * s.days from held h join shared s on s.subject_kind = 'class' and s.class_id = h.class_id
      union all select p.id, s.days from public.profiles p join shared s on s.subject_kind = 'role' and s.role_key = p.role::text where p.org_id = p_org
    ) c group by c.person
  ), sheets as materialized (
    select l.person, t.user_id, e.project_id, e.entry_date as work_date, e.hours
      from public.timesheets t
      join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = p_org and e.hours > 0 and e.entry_date is not null
      join logins l on l.profile_id = t.user_id
     where t.org_id = p_org and t.status = 'Approved' and (not v_one or t.user_id = (select s.profile_id from persons s))
  ), open_days as (
    -- The costed attendance days (labour_cost_attendance_days), with the timesheet test as one set.
    select a.worker_id as person, a.work_date, a.hours + coalesce(a.overtime_hours, 0) as hours
      from public.attendance_days a
      join persons s on s.worker_id = a.worker_id
      left join covered c on c.person = a.worker_id
      left join (select distinct x.user_id, x.project_id, x.work_date from sheets x) b
        on b.user_id = s.profile_id and b.project_id = a.project_id and b.work_date = a.work_date
     where a.org_id = p_org and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0 and (not v_one or a.worker_id = p_worker)
       and b.user_id is null and (c.days @> a.work_date) is not true
    union all
    select x.person, x.work_date, x.hours from sheets x left join covered c on c.person = x.user_id
     where (not v_one or x.person = coalesce(p_worker, p_profile)) and (c.days @> x.work_date) is not true
  ), unpriced as materialized (
    select o.person, sum(o.hours) as hours, min(o.work_date) as first_day, max(o.work_date) as last_day from open_days o group by o.person
  ), until as materialized (
    -- The day before the first hours with a price that come after the hours without one: a rate for the open days may not reach further.
    select u.person, least(
             (select min(a.work_date) from public.attendance_days a join covered c on c.person = a.worker_id
               where a.worker_id = u.person and a.org_id = p_org and a.status = 'present' and a.approved_at is not null
                 and a.hours + coalesce(a.overtime_hours, 0) > 0 and a.work_date > u.first_day and c.days @> a.work_date),
             (select min(x.work_date) from sheets x join covered c on c.person = x.user_id
               where x.person = u.person and x.work_date > u.first_day and c.days @> x.work_date)) - 1 as day
      from unpriced u
  ), versions as materialized (
    select o.person, public.labour_rates_version(array_agg(r)) as version from own o join public.labour_cost_rates r on r.id = o.rate_id group by o.person
  ), classes as materialized (
    select h.worker_id, h.class_id from held h where h.days @> p_as_of
  ), today as materialized (
    -- The rate of today: the own rate, else the role rate of a login, else the rate of the class the person holds.
    select distinct on (x.person) x.person, x.rate_id from (
      select o.person, o.rank, o.rate_id, o.effective_from from own o where p_as_of between o.effective_from and coalesce(o.effective_to, 'infinity')
      union all
      select s.person, 5, r.id, r.effective_from from persons s join public.profiles p on p.id = s.profile_id
        join public.labour_cost_rates r on r.org_id = p_org and r.subject_kind = 'role' and r.role_key = p.role::text and r.archived_at is null
         and p_as_of between r.effective_from and coalesce(r.effective_to, 'infinity')
      union all
      select h.worker_id, 6, r.id, r.effective_from from classes h
        join public.labour_cost_rates r on r.org_id = p_org and r.subject_kind = 'class' and r.class_id = h.class_id and r.archived_at is null
         and p_as_of between r.effective_from and coalesce(r.effective_to, 'infinity')
    ) x order by x.person, x.rank, x.effective_from desc, x.rate_id
  )
  select s.name, u.hours, jsonb_build_object(
      'worker_id', s.worker_id, 'profile_id', s.profile_id, 'name', s.name, 'code', s.code, 'has_login', s.profile_id is not null, 'active', s.active,
      'class_id', h.class_id, 'version', coalesce(v.version, public.labour_rates_version('{}')),
      'rate', case when r.id is not null then jsonb_build_object('id', r.id, 'source', case r.subject_kind when 'person' then 'own' else r.subject_kind end,
                'amount', r.amount::text, 'basis', r.basis, 'class_id', r.class_id, 'role_key', r.role_key, 'effective_from', r.effective_from) end,
      'unpriced_hours', round(coalesce(u.hours, 0), 2)::text, 'unpriced_from', u.first_day, 'unpriced_to', u.last_day, 'unpriced_until', n.day)
    from persons s
    left join unpriced u on u.person = s.person
    left join until n on n.person = s.person
    left join versions v on v.person = s.person
    left join classes h on h.worker_id = s.worker_id
    left join today t on t.person = s.person
    left join public.labour_cost_rates r on r.id = t.rate_id
   where v_one or u.hours > 0 or case when s.worker_id is null then v.person is not null else s.active end;
end $$;
revoke all on function public.labour_rate_entries(uuid, date, uuid, uuid) from public, anon, authenticated;

create function public.labour_rate_people() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_today date;
begin
  perform public.assert_not_light();
  v_org := public.labour_rate_read_gate();
  v_today := public.org_today(v_org);
  return (select jsonb_build_object('as_of', v_today, 'unpriced_people', count(*) filter (where e.hours > 0), 'unpriced_hours', round(coalesce(sum(e.hours), 0), 2)::text,
                                    'people', coalesce(jsonb_agg(e.entry order by lower(e.name), e.entry->>'code', e.entry->>'worker_id', e.entry->>'profile_id'), '[]'))
            from public.labour_rate_entries(v_org, v_today) e);
end $$;
revoke all on function public.labour_rate_people() from public, anon;
grant execute on function public.labour_rate_people() to authenticated, service_role;

-- One person, by people row or by login. A login with a people row answers as that person. Former people can be read.
create function public.labour_person_rates(p_worker uuid, p_profile uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; w public.people%rowtype; v_login uuid := p_profile; v_keys uuid[]; v_person jsonb;
begin
  perform public.assert_not_light();
  v_org := public.labour_rate_read_gate();
  if num_nonnulls(p_worker, p_profile) <> 1 then raise exception 'give a worker or a login' using errcode = '22023'; end if;
  select * into w from public.people x where x.org_id = v_org and (x.id = p_worker or x.profile_id = p_profile)
   order by (x.archived_at is null) desc, x.archived_at desc, x.id limit 1;
  if w.kind = 'vendor' then
    raise exception 'LCM_VENDOR_WORKER: the vendor''s bill is the cost of this person' using errcode = '23514', detail = '{}';
  end if;
  if w.id is not null then v_login := null; end if;
  select e.entry into v_person from public.labour_rate_entries(v_org, public.org_today(v_org), w.id, v_login) e where num_nonnulls(w.id, v_login) = 1;
  if v_person is null then
    raise exception 'LCM_NO_PERSON: this person is not in the people list' using errcode = '22023', detail = '{}';
  end if;
  v_keys := public.labour_person_keys(v_org, w.id, v_login);
  return jsonb_build_object(
    'person', v_person || jsonb_build_object('email', (select p.email from public.profiles p where p.id = (v_person->>'profile_id')::uuid)),
    'rates', (
      with used as (
        select l.rate_id, sum(l.hours) as hours, max(l.work_date) as last_day
          from public.labour_cost_lines(p_workers => v_keys, p_lock_org => v_org) l where l.rate_id is not null group by l.rate_id)
      select coalesce(jsonb_agg(public.labour_rate_observed(r) || jsonb_build_object(
               'source', case r.subject_kind when 'person' then 'own' else r.subject_kind end,
               'priced_hours', round(coalesce(u.hours, 0), 2)::text, 'priced_until', u.last_day) order by r.effective_from desc, r.created_at desc, r.id), '[]')
        from public.labour_cost_rates r left join used u on u.rate_id = r.id
       where r.org_id = v_org and r.archived_at is null
         and (u.rate_id is not null or r.worker_id = any(v_keys) or r.person_id = any(v_keys))),
    'changes', (
      select coalesce(jsonb_agg(jsonb_build_object('at', c.at, 'actor', p.full_name, 'kind', c.kind, 'effective_from', c.detail->'effective_from',
                                                   'effective_to', c.detail->'effective_to') order by c.at desc, c.id), '[]')
        from (select * from public.labour_cost_changes x where x.org_id = v_org and (x.worker_id = any(v_keys) or x.profile_id = any(v_keys)) order by x.at desc, x.id limit 50) c
        left join public.profiles p on p.id = c.actor_id));
end $$;
revoke all on function public.labour_person_rates(uuid, uuid) from public, anon;
grant execute on function public.labour_person_rates(uuid, uuid) to authenticated, service_role;
