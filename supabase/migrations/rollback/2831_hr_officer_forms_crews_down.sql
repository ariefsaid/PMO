-- Reverses 2831_hr_officer_forms_crews.sql: the four policies as 1035 left them.
alter policy crews_insert on public.crews
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()));
alter policy crew_standard_roles_insert on public.crew_standard_roles
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()));
alter policy crew_members_insert on public.crew_members
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()));
alter policy crew_members_update on public.crew_members
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.crew_can_manage()))
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
