-- 3310: the Finance report read puts its answer together as text (json), not as a tree of every value (jsonb).
-- The answer holds each cost line of each project. With 30 projects and 37,705 lines it is 16 MB of text. As jsonb the database took the whole answer
-- apart and put it together again two times, and one read needed 185 MB. As json it adds text to text, and the read needs about 50 MB less.
-- The answer, the rights and the two functions that it calls do not change. The API sends the same JSON document.
-- The return type is new, so the function is dropped and made again with the same grants.
-- drops: management_pack_earned_billed() | "return jsonb_build_object(" | json_build_object makes the same answer as text (3310)
-- drops: management_pack_earned_billed() | "'sources', public.get_projects_plan_actual_sources(v_ids));" | the same rows of project_plan_actual_sources, joined as text (3310)
-- Rollback: rollback/3310_finance_report_as_text_down.sql. Test: supabase/tests/3310_finance_report_as_text.test.sql and 3144.
drop function public.management_pack_earned_billed();
create function public.management_pack_earned_billed() returns json
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_earned jsonb;
  v_ids uuid[];
begin
  select coalesce(jsonb_agg(to_jsonb(e) order by e.project_id, e.currency), '[]'::jsonb),
         coalesce(array_agg(distinct e.project_id), '{}'::uuid[])
    into v_earned, v_ids
    from public.management_pack_earned() e;
  return json_build_object(
    'earned', v_earned,
    'projects', (select coalesce(jsonb_object_agg(p.id::text, p.name), '{}'::jsonb)
                   from public.projects p where p.id = any (v_ids)),
    -- the answer of get_projects_plan_actual_sources (2779), which makes one jsonb of all projects
    'sources', (select coalesce(json_object_agg(s.project_id::text, s.sources), '{}'::json) from public.project_plan_actual_sources(v_ids) s));
end $$;
comment on function public.management_pack_earned_billed() is
  'Finance report: earned rows, project names and plan-versus-actual sources in one read (#3356). Runs with the caller''s rights.';
revoke all on function public.management_pack_earned_billed() from public, anon;
grant execute on function public.management_pack_earned_billed() to authenticated;
