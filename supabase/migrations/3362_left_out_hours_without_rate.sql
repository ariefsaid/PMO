-- 3362_left_out_hours_without_rate.sql — the list of left-out people names each person with approved hours that have no amount (daily profit, REQ-11).
-- A person with at least one approved record without an amount, on a day without a rate by the month, is on the list: no_rate, or no_rate_no_home
-- without a home project in the period. So an own rate that starts after the first approved hours no longer keeps the person off the list, and an
-- amount on one record does not hide a record without one.
-- A rate by the month pays for every kind of record, so a day with one never counts here.
-- The hours are read for a person without an own rate or a rate by the month on some day, or without a home project on some day. The others are never listed.
-- The other reasons, the count of records, the arguments and the rights stay.
-- Test: supabase/tests/3362_left_out_hours_without_rate.test.sql and 3284_dp_left_out_people.test.sql. Rollback: rollback/3362_left_out_hours_without_rate_down.sql.
-- drops: dp_left_out_people(uuid,date,date) | "select s.person, bool_or(s.home_project_id is not null) as homed, bool_or(s.basis is not null) as rated," | every day, not one day, keeps the hours unread
-- drops: dp_left_out_people(uuid,date,date) | "coalesce(bool_or(s.source = 'own' or s.basis = 'monthly'), false) as firm from spans s" | every day, not one day, keeps the hours unread
-- drops: dp_left_out_people(uuid,date,date) | "group by s.person having bool_or(s.home_project_id is null) or not coalesce(bool_or(s.source = 'own' or s.basis = 'monthly'), false)" | every day, not one day, keeps the hours unread
-- drops: dp_left_out_people(uuid,date,date) | "select coalesce(w.profile_id, w.id) as person, l.work_date, count(distinct l.project_id) as n, sum(l.priced) as priced" | the records without an amount decide
-- drops: dp_left_out_people(uuid,date,date) | "select w.person, sum(w.n)::integer as n, sum(w.priced) as priced from worked w group by w.person" | the records without an amount decide
-- drops: dp_left_out_people(uuid,date,date) | "select o.person, o.homed, o.rated and (o.firm or r.priced is distinct from 0) as rated, coalesce(r.n, 0) as records, u.person is not null as uncharged" | one record without an amount is enough
-- drops: dp_left_out_people(uuid,date,date) | "from open o left join recorded r on r.person = o.person left join uncharged u on u.person = o.person" | the people with such a record are joined

create or replace function public.dp_left_out_people(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_workers uuid[] := array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own');
begin
  -- $1 p_org, $2 v_workers, $3 p_from, $4 p_to
  return query execute $q$
  with spans as materialized (
    select s.* from public.dp_person_spans($1, $2, $3, $4) s
  ), open as materialized (
    -- A person with an own rate or a rate by the month on every day, and with a home project on every day, is never on the list, so the hours of the others only are read.
    select s.person, bool_or(s.home_project_id is not null) as homed, bool_or(s.basis is not null) as rated from spans s
     group by s.person having bool_or(s.home_project_id is null) or not bool_and(coalesce(s.source = 'own' or s.basis = 'monthly', false))   -- mut:dpl_open, mut:dpl_every_day
  ), worked as materialized (
    select coalesce(w.profile_id, w.id) as person, l.work_date, count(distinct l.project_id) as n, sum(l.unpriced) as unpriced
      from public.dp_people_lines($1, array(select o.id from public.people o join open on open.person = coalesce(o.profile_id, o.id) where o.org_id = $1 and o.kind = 'own'), $3, $4) l
      join public.people w on w.id = l.worker_id and w.org_id = $1
     group by 1, 2
  ), uncharged as materialized (
    select distinct s.person from spans s join public.org_working_days($1, $3, $4) c on c.is_working and c.day between s.from_day and s.to_day                     -- mut:dpl_working
     where s.basis = 'monthly' and s.home_project_id is null                                                                             -- mut:dpl_monthly
       and not exists (select 1 from worked w where w.person = s.person and w.work_date = c.day)
  ), recorded as materialized (
    select w.person, sum(w.n)::integer as n from worked w group by w.person
  ), unpriced as materialized (   -- the people with approved hours without an amount. A rate by the month pays for the day, whatever the kind of record
    select distinct w.person from worked w left join spans s on s.person = w.person and w.work_date between s.from_day and s.to_day
     where w.unpriced > 0 and s.basis is distinct from 'monthly'                                                                          -- mut:dpl_unpriced, mut:dpl_unpriced_monthly
  ), judged as (
    select o.person, o.homed, o.rated and p.person is null as rated, coalesce(r.n, 0) as records, u.person is not null as uncharged
      from open o left join recorded r on r.person = o.person left join uncharged u on u.person = o.person left join unpriced p on p.person = o.person
  ), named as (
    select j.person, j.records, case when not j.rated then case when j.homed then 'no_rate' else 'no_rate_no_home' end
                                     when j.records = 0 and not j.homed then 'no_record_no_home'
                                     when j.uncharged then 'uncharged_days' end as reason
      from judged j
  )
  select r.worker_id, r.name, r.code, n.reason, n.records
    from named n join public.dp_person_rows($1) r on r.person = n.person where n.reason is not null order by r.name, r.code, r.worker_id
$q$ using p_org, v_workers, p_from, p_to;
end $$;
