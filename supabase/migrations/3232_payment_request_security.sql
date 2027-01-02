-- Payment requests: who reads a request, and the records that nothing may change.
-- READERS. A request and everything under it is read by its requester, the persons of payment_request_readers (the holders of a step and the
-- persons who decided one), the Project Manager of its project, Finance, Executive and Admin. The rule is written twice: as the policy of
-- payment_requests and in payment_request_readable, which the definer functions use. 3232_payment_request_security.test.sql proves that both
-- give the same answer. The policies do not read the switch, so history stays readable.
-- The Project Manager is read from the project at the time of the question. A manager who left the project does not keep the right.
-- A signed-in person reads only the own rows of payment_request_readers, because the policy of payment_requests joins that table as the caller.
-- An operational manager sees no overheads (the rule of procurements, opm_no_overhead). The same rule holds here.
-- PRICES. A person who may not see prices (actor_may_see_prices_now) reads no amount. Two exceptions: the requester, and a person who holds or held a
-- step. payment_request_priced gives the requests whose amounts the caller reads. The functions answer null for the other amounts. A client read of the
-- tables gives such a person no row of the request and so no file of it, as a client read gives them no row of a purchase (2700).
-- WRITES. No client role writes a table. Events and files are append-only for every role; they go only when their request or organisation goes.
-- Test: supabase/tests/3232_payment_request_security.test.sql. Rollback: rollback/3232_payment_request_security_down.sql.

-- ── indexes ────────────────────────────────────────────────────────────────────────────────────────
create index payment_requests_org_status on public.payment_requests (org_id, status, sent_at);
create index payment_requests_requester on public.payment_requests (org_id, requester_id);
create index payment_requests_project on public.payment_requests (org_id, project_id);
create index payment_requests_procurement on public.payment_requests (procurement_id) where procurement_id is not null;
create index payment_requests_supplier on public.payment_requests (supplier_id) where supplier_id is not null;
create index payment_requests_invoice_number on public.payment_requests (org_id, (lower(btrim(invoice_number)))) where invoice_number is not null;
create index payment_request_steps_request on public.payment_request_steps (request_id);
create index payment_request_steps_waiting on public.payment_request_steps (org_id, request_id) where status = 'waiting';
create index payment_request_events_request on public.payment_request_events (request_id, at);
create index payment_request_files_request on public.payment_request_files (request_id);
create index payment_request_document_files_document on public.payment_request_document_files (document_id);
create index payment_request_document_files_file on public.payment_request_document_files (file_id);
create index payment_request_readers_user on public.payment_request_readers (user_id, request_id);

-- ── payment_request_readable ───────────────────────────────────────────────────────────────────────
-- The requests that the caller may read: every one of them, or p_request when the caller may read it. Internal: it runs inside definer functions.
create function public.payment_request_readable(p_request uuid default null) returns setof uuid
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id(); v_all boolean; v_no_overhead boolean;
begin
  if v_uid is null or v_org is null or not coalesce(public.is_active_member(), false) or coalesce(public.actor_is_light(), true) then return; end if;  -- mut:read_active
  v_all := coalesce(public.auth_role() in ('Admin', 'Executive', 'Finance'), false);
  v_no_overhead := public.actor_built_in_role() is not distinct from 'operational_manager';
  return query
    select r.id from public.payment_requests r
     where r.org_id = v_org and (p_request is null or r.id = p_request)                                                                 -- mut:read_org
       and (r.requester_id = v_uid or v_all
            or r.id in (select x.request_id from public.payment_request_readers x where x.user_id = v_uid and x.reason <> 'project_manager')
            or r.project_id in (select p.id from public.projects p where p.project_manager_id = v_uid and p.org_id = v_org))             -- mut:read_who
       and (not v_no_overhead or r.project_id is not null or r.requester_id = v_uid);                                                   -- mut:read_overhead
end $$;
revoke all on function public.payment_request_readable(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_priced ─────────────────────────────────────────────────────────────────────────
-- The requests whose amounts the caller reads, of all or of p_request. It does not say that the caller may read the request. Internal. The policy
-- price_hidden_deny below holds the same rule.
create function public.payment_request_priced(p_request uuid default null) returns setof uuid
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id(); v_prices boolean := coalesce(public.actor_may_see_prices_now(), false);
begin
  return query
    select r.id from public.payment_requests r
     where r.org_id = v_org and (p_request is null or r.id = p_request)
       and (v_prices or r.requester_id = v_uid                                                                                          -- mut:priced_requester
            or r.id in (select x.request_id from public.payment_request_readers x where x.user_id = v_uid and x.reason in ('holder', 'decider')));   -- mut:priced_holder
end $$;
revoke all on function public.payment_request_priced(uuid) from public, anon, authenticated, service_role;

-- The projects that the caller manages, for the policy below. It runs as the caller, once for each read (3097).
create function public.rule_managed_projects() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query select p.id from public.projects p where p.project_manager_id = (select auth.uid()); end $$;
revoke all on function public.rule_managed_projects() from public, anon;
grant execute on function public.rule_managed_projects() to authenticated;

-- ── policies ───────────────────────────────────────────────────────────────────────────────────────
create policy payment_request_readers_own on public.payment_request_readers for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and user_id = (select auth.uid()));

create policy payment_requests_select on public.payment_requests for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (requester_id = (select auth.uid())
              or (select public.auth_role()) in ('Admin', 'Executive', 'Finance')
              or id in (select x.request_id from public.payment_request_readers x where x.user_id = (select auth.uid()) and x.reason <> 'project_manager')
              or project_id in (select public.rule_managed_projects())));
create policy opm_no_overhead on public.payment_requests as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or project_id is not null or requester_id = (select auth.uid()));

-- The price rule of payment_request_priced. It holds the records of the request too, because they ask the request.
create policy price_hidden_deny on public.payment_requests as restrictive for select to authenticated
  using ((select public.actor_may_see_prices_now()) or requester_id = (select auth.uid())
         or id in (select x.request_id from public.payment_request_readers x where x.user_id = (select auth.uid()) and x.reason in ('holder', 'decider')));   -- mut:price_policy

-- The records of a request follow the request. These functions run as the caller and give the keys that the policies of the parent let the caller read,
-- once for each read (3097).
create function public.rule_sees_payment_requests() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query select z.id from public.payment_requests z; end $$;
create function public.rule_sees_payment_request_documents() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query select z.id from public.payment_request_documents z; end $$;
revoke all on function public.rule_sees_payment_requests(), public.rule_sees_payment_request_documents() from public, anon;
grant execute on function public.rule_sees_payment_requests(), public.rule_sees_payment_request_documents() to authenticated;

do $policies$
declare t text;
begin
  foreach t in array array['payment_request_documents', 'payment_request_files', 'payment_request_steps', 'payment_request_events'] loop
    execute format('create policy %I on public.%I for select to authenticated
      using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
             and request_id in (select public.rule_sees_payment_requests()))', t || '_select', t);
  end loop;
end $policies$;
create policy payment_request_document_files_select on public.payment_request_document_files for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and document_id in (select public.rule_sees_payment_request_documents()));

-- A step carries the withheld tax, so it names the price rule itself.
create policy price_hidden_deny on public.payment_request_steps as restrictive for select to authenticated
  using (request_id in (select public.rule_sees_payment_requests()));

-- The overhead rule of the Operational Manager on each record of a request (2911). The records ask the request, which applies the rule itself.
-- A reader row names only a request id, and a person reads only the own rows. Its rule cannot ask the request, because the request asks it.
do $overhead$
declare t text;
begin
  foreach t in array array['payment_request_documents', 'payment_request_files', 'payment_request_steps', 'payment_request_events'] loop
    execute format('create policy opm_no_overhead on public.%I as restrictive for select to authenticated
      using ((select public.actor_built_in_role()) is distinct from ''operational_manager''
             or request_id in (select public.rule_sees_payment_requests()))', t);
  end loop;
end $overhead$;
create policy opm_no_overhead on public.payment_request_document_files as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or document_id in (select public.rule_sees_payment_request_documents()));
create policy opm_no_overhead on public.payment_request_readers as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or user_id = (select auth.uid()));

create policy payment_request_settings_select on public.payment_request_settings for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.auth_role()) = 'Admin');
create policy payment_required_documents_select on public.payment_required_documents for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));

grant select on public.payment_requests, public.payment_request_documents, public.payment_request_files, public.payment_request_document_files,
  public.payment_request_steps, public.payment_request_events, public.payment_request_readers, public.payment_request_settings,
  public.payment_required_documents to authenticated;

-- ── nothing disappears ─────────────────────────────────────────────────────────────────────────────
-- An event or a file never changes. A row goes only together with its request or its organisation.
create function public.guard_payment_request_append_only() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' and (not exists (select 1 from public.payment_requests r where r.id = old.request_id)
                           or not exists (select 1 from public.organizations o where o.id = old.org_id)) then
    return old;
  end if;
  raise exception 'payment request history is append-only' using errcode = '42501';                                                     -- mut:append_only
end $$;
revoke all on function public.guard_payment_request_append_only() from public, anon, authenticated, service_role;
create trigger payment_request_events_append_only before update or delete on public.payment_request_events
  for each row execute function public.guard_payment_request_append_only();
create trigger payment_request_files_append_only before update or delete on public.payment_request_files
  for each row execute function public.guard_payment_request_append_only();
create trigger payment_request_steps_keep before delete on public.payment_request_steps
  for each row execute function public.guard_payment_request_append_only();

-- A link between a document and a file only ends. Its other facts stay.
create function public.guard_payment_request_link() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if old.unlinked_at is not null or new.unlinked_at is null
     or (new.id, new.org_id, new.document_id, new.file_id, new.linked_at) is distinct from (old.id, old.org_id, old.document_id, old.file_id, old.linked_at) then
    raise exception 'a file link of a payment request only ends' using errcode = '42501';                                               -- mut:link_only_ends
  end if;
  return new;
end $$;
revoke all on function public.guard_payment_request_link() from public, anon, authenticated, service_role;
create trigger payment_request_document_files_only_end before update on public.payment_request_document_files
  for each row execute function public.guard_payment_request_link();
