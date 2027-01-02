-- 3310_finance_report_as_text_down.sql: puts back the function of 3144, which returns jsonb. The app reads both.
drop function public.management_pack_earned_billed();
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
