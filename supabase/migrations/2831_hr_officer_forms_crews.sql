-- 2831_hr_officer_forms_crews.sql: the HR Officer job role forms a crew and adds or ends people's placements in it (#3155).
-- Held-only (actor_holds_job_role): a person with no job role gains nothing; access levels are unchanged.
-- Granted: crews insert, crew_standard_roles insert (create_crew_with_roles writes both), crew_members insert and update
-- (add a person, set their crew role, end a placement). Not granted: crews update, so editing and archiving a crew stay with
-- crew_can_manage, and the Admin-only delete. The HR Officer names a colleague as field controller, or none, never themselves. No separation-of-duties pair: forming a crew approves nothing.
-- Organisation isolation and active membership hold; the light-account restrictive policies (1206/1981) are untouched.
-- Restated from pg_policies at head (1035 bodies, never altered since).
-- Proven by supabase/tests/2831_hr_officer_forms_crews.test.sql. Rollback: rollback/2831_hr_officer_forms_crews_down.sql

alter policy crews_insert on public.crews
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and ((select public.crew_can_manage())
                   or ((select public.actor_holds_job_role('hr_officer'))                                        -- mut:hr_crew_form
                       and field_controller_id is distinct from (select auth.uid()))));                       -- mut:hr_crew_self
alter policy crew_standard_roles_insert on public.crew_standard_roles
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and ((select public.crew_can_manage()) or (select public.actor_holds_job_role('hr_officer'))));   -- mut:hr_crew_roles
alter policy crew_members_insert on public.crew_members
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member())
              and ((select public.crew_can_manage()) or (select public.actor_holds_job_role('hr_officer'))));   -- mut:hr_crew_place
alter policy crew_members_update on public.crew_members
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and ((select public.crew_can_manage()) or (select public.actor_holds_job_role('hr_officer'))))         -- mut:hr_crew_end
  with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
