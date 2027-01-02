-- 3284_dp_left_out_people.sql — the people whose cost is missing from a period of the daily profit (REQ-11).
-- One line for each own person with a day in the period before the archive date. The first reason that applies:
--   no_rate_no_home    no rate and no home project in the period
--   no_rate            no rate in the period
--   no_record_no_home  a rate, no approved record and no home project in the period
--   uncharged_days     paid by the month, with a working day that has neither approved hours nor a home project, so nobody carries it
-- A vendor's worker is not listed, because the vendor's bill is the cost. records counts one for each project and day with approved hours.
-- It returns no amount and no basis. Internal: the public read decides who sees names and who learns that a rate is missing.
-- Test: supabase/tests/3284_dp_left_out_people.test.sql. Rollback: rollback/3284_dp_left_out_people_down.sql.
-- drops: dp_left_out_people(uuid,date,date) | "begin return; end" | The empty contract body of 3271.

create or replace function public.dp_left_out_people(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_zone text := coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
  v_workers uuid[] := array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own');
begin
  return query
  with who as materialized (
    select w.id, w.name, w.code, w.archived_at, coalesce(w.profile_id, w.id) as person, (w.archived_at at time zone v_zone)::date as ends_before
      from public.people w where w.id = any(v_workers)
  ), lines as (
    select distinct on (who.person) who.person, who.id, who.name, who.code from who order by who.person, (who.archived_at is null) desc, who.archived_at desc, who.id
  ), places as materialized (
    select p.person, p.work_date, p.home_project_id, p.projects from public.dp_people_places(p_org, v_workers, p_from, p_to) p
  ), rates as materialized (
    select who.person, s.basis, s.valid_from, least(s.valid_to, who.ends_before - 1) as valid_to
      from public.dp_person_rate_segments(p_org, v_workers, p_from, p_to) s join who on who.id = s.worker_id
     where who.ends_before is null or s.valid_from < who.ends_before
  ), placed as (
    select p.person, bool_or(p.home_project_id is not null) as homed, coalesce(sum(cardinality(p.projects)), 0)::integer as records from places p group by p.person
  ), uncharged as (
    select distinct p.person
      from places p
      join public.org_working_days(p_org, p_from, p_to) c on c.day = p.work_date and c.is_working                                         -- mut:dpl_working
      join rates r on r.person = p.person and p.work_date between r.valid_from and r.valid_to and r.basis = 'monthly'                     -- mut:dpl_monthly
     where p.projects is null and p.home_project_id is null
  ), judged as (
    select l.id, l.name, l.code, d.records,
           case when l.person not in (select r.person from rates r) then case when d.homed then 'no_rate' else 'no_rate_no_home' end
                when d.records = 0 and not d.homed then 'no_record_no_home'
                when l.person in (select u.person from uncharged u) then 'uncharged_days' end as reason
      from lines l join placed d on d.person = l.person
  )
  select j.id, j.name, j.code, j.reason, j.records from judged j where j.reason is not null order by j.name, j.code, j.id;
end $$;
