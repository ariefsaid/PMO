-- 3069_daily_report_counts_one_read.sql: the daily report tabs get their four counts in one request.
-- The list sent one count request per status (draft, submitted, returned, validated). One function now counts all four in one pass.
-- It runs with the rights of its caller, so the row rules of the table decide what is counted, as they did for the four requests.
-- Rollback: rollback/3069_daily_report_counts_one_read_down.sql.
create or replace function public.count_daily_reports_by_status(p_crew_id uuid default null)
returns table (draft bigint, submitted bigint, returned bigint, validated bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select count(*) filter (where r.status = 'draft'),
         count(*) filter (where r.status = 'submitted'),
         count(*) filter (where r.status = 'returned'),
         count(*) filter (where r.status = 'validated')
    from public.daily_site_reports r
   where r.archived_at is null and (p_crew_id is null or r.crew_id = p_crew_id)
$$;
revoke all on function public.count_daily_reports_by_status(uuid) from public, anon;
grant execute on function public.count_daily_reports_by_status(uuid) to authenticated;
