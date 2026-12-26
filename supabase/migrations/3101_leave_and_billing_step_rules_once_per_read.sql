-- Two read rules asked an access question again for every row. They ask it once per read now (#3757).
-- leave_requests: the rule called leave_authority_for_request() for each request. rule_decides_leave_requests() returns the requests the
-- caller decides, from leave_request_rulings() (3100), which holds the same rule for deciders.
-- work_order_billing_steps: the rule called wo_step_readable() for each step. A person who may see
-- all billing steps is asked once. The full check stays for a step that is hidden from the person's role, and for everybody else.
-- Who sees which row does not change: 3100_leave_and_material_once_per_read.test.sql. Rollback: rollback/3101_leave_and_billing_step_rules_once_per_read_down.sql.
create function public.rule_decides_leave_requests() returns setof uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.actor_is_light() or not public.is_active_member() then return; end if;
  perform public.assert_not_light();
  return query select g.request_id from public.leave_request_rulings(array(select r.id from public.leave_requests r where r.org_id = (select public.auth_org_id()))) g where g.can_decide;
end $$;
revoke all on function public.rule_decides_leave_requests() from public, anon;
grant execute on function public.rule_decides_leave_requests() to authenticated, service_role;
comment on function public.rule_decides_leave_requests() is 'The leave requests of the caller''s organisation that the caller decides. Used by the read rule of leave_requests.';

alter policy leave_requests_select on public.leave_requests using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and (entered_by = (select auth.uid())
       or exists (select 1 from public.people w where w.id = leave_requests.person_id and w.profile_id = (select auth.uid()))
       or id in (select public.rule_decides_leave_requests())));

alter policy work_order_billing_steps_select on public.work_order_billing_steps using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and (((select public.actor_may_see_billing_steps()) and not coalesce((select public.actor_built_in_role()) = any (hidden_from_role_keys), false))
       or public.wo_step_readable(assignee_id, owner_role_key, hidden_from_role_keys)));
