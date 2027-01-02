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
  v_workers uuid[] := array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own');
  v_open uuid[];
begin
  -- A person with a rate and with a home project on every day is never on the list, so the hours of the others only are read.
  v_open := array(
    select w.id from public.people w
     where w.org_id = p_org and w.kind = 'own' and coalesce(w.profile_id, w.id) in (
       select h.person from public.dp_people_homes(p_org, v_workers, p_from, p_to) h where h.home_project_id is null            -- mut:dpl_open
       union all
       select coalesce(u.profile_id, u.id) from public.people u where u.org_id = p_org and u.kind = 'own'
          and u.id not in (select s.worker_id from public.dp_person_rate_segments(p_org, v_workers, p_from, p_to) s)));         -- mut:dpl_unrated
  return query
  with judged as (
    select d.person, coalesce(sum(cardinality(d.projects)), 0)::integer as records, bool_or(d.home_project_id is not null) as homed, bool_or(d.basis is not null) as rated,
           bool_or(d.is_working and d.basis = 'monthly' and d.projects is null and d.home_project_id is null) as uncharged                -- mut:dpl_working, mut:dpl_monthly
      from public.dp_person_days(p_org, v_open, p_from, p_to) d group by d.person
  ), named as (
    select j.person, j.records, case when not j.rated then case when j.homed then 'no_rate' else 'no_rate_no_home' end
                                     when j.records = 0 and not j.homed then 'no_record_no_home'
                                     when j.uncharged then 'uncharged_days' end as reason
      from judged j
  )
  select r.worker_id, r.name, r.code, n.reason, n.records
    from named n join public.dp_person_rows(p_org) r on r.person = n.person where n.reason is not null order by r.name, r.code, r.worker_id;
end $$;
