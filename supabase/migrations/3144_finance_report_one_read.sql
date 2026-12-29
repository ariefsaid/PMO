-- 3144 (#3356): the Finance report reads earned, billed, cost and project names in one request.
-- The report made three requests: management_pack_earned (1272), the project list, and get_projects_plan_actual_sources
-- (2779) for the projects that the first request named. This function calls the same two functions and returns one JSON
-- value, so every figure is the figure of the separate reads. No existing function is replaced or changed.
--   earned    the rows of management_pack_earned.
--   projects  the name of each of those projects that the caller may read.
--   sources   the answer of get_projects_plan_actual_sources for those projects. A refused source stays a refusal inside it.
-- The function runs with the caller's rights and adds no access rule. The two functions and the policy on projects decide.
-- One JSON value also avoids the API row cap.
-- Rollback: supabase/migrations/rollback/3144_finance_report_one_read_down.sql
-- Test: supabase/tests/3144_finance_report_one_read.test.sql
create function public.management_pack_earned_billed() returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_earned jsonb;
  v_ids uuid[];
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb),
         coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids
    from public.management_pack_earned() e;
  return jsonb_build_object(
    'earned', v_earned,
    'projects', (select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb)
                   from public.projects p where p.id = any (v_ids)),
    'sources', public.get_projects_plan_actual_sources(v_ids));
end $$;
comment on function public.management_pack_earned_billed() is
  'Finance report: earned rows, project names and plan-versus-actual sources in one read (#3356). Runs with the caller''s rights.';
revoke all on function public.management_pack_earned_billed() from public, anon;
grant execute on function public.management_pack_earned_billed() to authenticated;
