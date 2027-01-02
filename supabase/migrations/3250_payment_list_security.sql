-- Payment lists, third story: who reads the rows of a list.
-- Finance, Executive and Admin read every list of their organisation. The decider and the sender read their own list, also after their role changed.
-- The requester of a line reads the line through the request and not through the list. A person from whom the organisation hides prices reads no list,
-- as they read no bill (2700). Every write goes through the functions of 3251 and 3252, so no client role gets a write right.
-- The Billing Officer reads no payment (2895), so that job role reads no list either.
-- The policies do not read the switch, so a list stays readable when payment requests are off.
-- Test: supabase/tests/3250_payment_list_security.test.sql. Rollback: rollback/3250_payment_list_security_down.sql.

create policy payment_lists_select on public.payment_lists for select to authenticated using (
  org_id = (select public.auth_org_id())                                                                                              -- mut:pl_sec_org
  and (select public.is_active_member())                                                                                              -- mut:pl_sec_active
  and (select public.actor_may_see_prices_now())                                                                                            -- mut:pl_sec_prices
  and not (select public.actor_holds_job_role('billing_officer'))                                                                     -- mut:pl_sec_billing
  and ((select public.auth_role()) in ('Finance', 'Executive', 'Admin')                                                               -- mut:pl_sec_role
       or decider_id = (select auth.uid()) or sender_id = (select auth.uid())));                                                      -- mut:pl_sec_named
-- A line and an event follow their list. The function runs as the caller, once for each read (3097), so the policy above decides inside it.
create function public.rule_sees_payment_lists() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query select l.id from public.payment_lists l; end $$;
revoke all on function public.rule_sees_payment_lists() from public, anon;
grant execute on function public.rule_sees_payment_lists() to authenticated;
create policy payment_list_lines_select on public.payment_list_lines for select to authenticated using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and list_id in (select public.rule_sees_payment_lists()));
create policy payment_list_events_select on public.payment_list_events for select to authenticated using (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and list_id in (select public.rule_sees_payment_lists()));
-- A line carries the amount that was decided and the amount that was paid, so it names the price rule itself, as a step of a request does (3232).
create policy price_hidden_deny on public.payment_list_lines as restrictive for select to authenticated
  using ((select public.actor_may_see_prices_now()));                                                                                 -- mut:pl_sec_line_prices
-- The Operational Manager does not see the finance module, and a list holds overhead (2952). That holds also for a list that the person decided or sent
-- in an earlier role.
create policy opm_no_overhead on public.payment_lists as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager');                                               -- mut:pl_sec_opm
create policy opm_no_overhead on public.payment_list_lines as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager');
create policy opm_no_overhead on public.payment_list_events as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager');
grant select on public.payment_lists, public.payment_list_lines, public.payment_list_events to authenticated;

create index payment_list_lines_list_idx on public.payment_list_lines (list_id, position);
create index payment_list_events_list_idx on public.payment_list_events (list_id, at);
create index payment_lists_org_created_idx on public.payment_lists (org_id, created_at desc, id desc);

-- ── who acts ───────────────────────────────────────────────────────────────────────────────────────
-- Two internal parts that the list functions (3251 to 3253), the references (3258) and the export (3259) share. Each raises or answers nothing.
-- p_step completes the sentence: only Finance changes payment lists.
create function public.payment_request_require_role(p_roles text[], p_step text) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not coalesce((select public.auth_role())::text = any (p_roles), false) then                                                      -- mut:pl_role
    raise exception 'only % %', array_to_string(p_roles, ' or '), p_step using errcode = '42501';
  end if;
  perform public.payment_request_refuse_billing_officer(p_step);                                                                      -- mut:pl_role_billing
end $$;
revoke all on function public.payment_request_require_role(text[], text) from public, anon, authenticated, service_role;
create function public.payment_request_require_prices() returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not coalesce((select public.actor_may_see_prices_now()), false) then                                                             -- mut:pl_role_prices
    raise exception 'not authorized: your organisation hides prices from you' using errcode = '42501';
  end if;
end $$;
revoke all on function public.payment_request_require_prices() from public, anon, authenticated, service_role;
