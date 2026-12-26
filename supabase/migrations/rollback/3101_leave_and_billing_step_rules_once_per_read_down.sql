alter policy leave_requests_select on public.leave_requests using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and (entered_by = (select auth.uid())
       or exists (select 1 from public.people w where w.id = leave_requests.person_id and w.profile_id = (select auth.uid()))
       or (select public.leave_authority_for_request(leave_requests.id))));
alter policy work_order_billing_steps_select on public.work_order_billing_steps using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and public.wo_step_readable(assignee_id, owner_role_key, hidden_from_role_keys));
drop function if exists public.rule_decides_leave_requests();
