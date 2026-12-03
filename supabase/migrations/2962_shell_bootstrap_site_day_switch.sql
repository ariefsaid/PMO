-- Serve the work-order safety link's module switch from the shell's existing organization read.
-- drops: shell_bootstrap() | "select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, clearance_checklist_enabled from public.organizations limit 1) o)," | Add module_site_day to the existing shell settings projection.
create or replace function public.shell_bootstrap()
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare
  v_profile jsonb;
  v_out jsonb;
  v_hide boolean;
begin
  select to_jsonb(p) into v_profile from public.profiles p where p.id = auth.uid();
  if v_profile is null then
    return jsonb_build_object('profile', null);
  end if;

  v_hide := public.get_hide_prices_enabled();
  v_out := jsonb_build_object(
    'profile', v_profile,
    'org', (select to_jsonb(o) from (
        select default_currency, default_locale, default_number_locale, default_timezone, lifecycle_state, leave_requests_enabled, leave_approver_role, module_people_crews, module_site_day, clearance_checklist_enabled from public.organizations limit 1) o),
    'terminology', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select term_key, locale, singular, plural from public.org_terminology limit 200) t),
    'role_names', (select coalesce(jsonb_agg(r), '[]'::jsonb) from (
        select role_key, locale, name from public.org_role_names limit 100) r),
    'stage_names', (select coalesce(jsonb_agg(s order by s.status), '[]'::jsonb) from (
        select status, label_en, label_id from public.pipeline_stage_config order by status limit 12) s),
    'is_operator', public.is_operator(),
    'hide_prices_enabled', v_hide
  );
  if v_hide then
    v_out := v_out || jsonb_build_object('may_see_prices', public.get_may_see_prices());
  end if;
  if public.is_active_member() then
    v_out := v_out || jsonb_build_object(
      'safety_records_enabled', public.safety_records_enabled(),
      'may_order_purchases', public.actor_may_order_purchases(),
      'ownership', (select coalesce(jsonb_agg(d order by d.external_tier), '[]'::jsonb) from (
          select id, org_id, external_tier, domain from public.external_domain_ownership) d),
      'project_bindings', (select coalesce(jsonb_agg(b order by b.id), '[]'::jsonb) from (
          select id, org_id, project_id, external_tier, external_container_id, config, linked_by, linked_at, disconnected_at
          from public.external_project_bindings where org_id = (v_profile->>'org_id')::uuid and disconnected_at is null) b),
      'features', (select coalesce(jsonb_agg(f), '[]'::jsonb) from public.resolved_org_features() f),
      'plan', (select to_jsonb(pl) from public.resolved_org_plan() pl limit 1)
    );
  end if;
  return v_out;
end $$;

revoke all on function public.shell_bootstrap() from public, anon;
grant execute on function public.shell_bootstrap() to authenticated, service_role;

comment on function public.shell_bootstrap() is
  'The signed-in shell''s start-up reads in one call. Security invoker: RLS and each called function decide every answer.';
