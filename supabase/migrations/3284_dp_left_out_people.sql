-- 3284_dp_left_out_people.sql — the people whose cost is missing from a period of the daily profit (REQ-11).
-- One line for each own person with a day in the period before the archive date. The first reason that applies:
--   no_rate_no_home    no rate and no home project in the period
--   no_rate            no rate in the period
--     Both also name a person with a role or class rate by the day or hour only, whose approved hours have no amount: a role rate prices a
--     timesheet only, and a class rate attendance only.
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
declare v_workers uuid[] := array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own');
begin
  -- $1 p_org, $2 v_workers, $3 p_from, $4 p_to
  return query execute $q$
  with spans as materialized (
    select s.* from public.dp_person_spans($1, $2, $3, $4) s
  ), open as materialized (
    -- A person with an own rate or a rate by the month, and with a home project on every day, is never on the list, so the hours of the others only are read.
    select s.person, bool_or(s.home_project_id is not null) as homed, bool_or(s.basis is not null) as rated,
           coalesce(bool_or(s.source = 'own' or s.basis = 'monthly'), false) as firm from spans s                                             -- mut:dpl_firm
     group by s.person having bool_or(s.home_project_id is null) or not coalesce(bool_or(s.source = 'own' or s.basis = 'monthly'), false)                                     -- mut:dpl_open, mut:dpl_unrated
  ), worked as materialized (
    select coalesce(w.profile_id, w.id) as person, l.work_date, count(distinct l.project_id) as n, sum(l.priced) as priced
      from public.dp_people_lines($1, array(select o.id from public.people o join open on open.person = coalesce(o.profile_id, o.id) where o.org_id = $1 and o.kind = 'own'), $3, $4) l
      join public.people w on w.id = l.worker_id and w.org_id = $1
     group by 1, 2
  ), uncharged as materialized (
    select distinct s.person from spans s join public.org_working_days($1, $3, $4) c on c.is_working and c.day between s.from_day and s.to_day                     -- mut:dpl_working
     where s.basis = 'monthly' and s.home_project_id is null                                                                             -- mut:dpl_monthly
       and not exists (select 1 from worked w where w.person = s.person and w.work_date = c.day)
  ), recorded as materialized (
    select w.person, sum(w.n)::integer as n, sum(w.priced) as priced from worked w group by w.person
  ), judged as (
    select o.person, o.homed, o.rated and (o.firm or r.priced is distinct from 0) as rated, coalesce(r.n, 0) as records, u.person is not null as uncharged                            -- mut:dpl_unpriced
      from open o left join recorded r on r.person = o.person left join uncharged u on u.person = o.person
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
