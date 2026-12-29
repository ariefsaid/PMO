-- 3119_expiry_document_tasks.sql — #3850: an expiry warning can start a task.
-- Adds a fourth record type, the expiry document, to the record-linked task mechanism of 1152 and 1153. It adds no second one.
-- Not a money path. It is a tenancy-sensitive read: every read below runs with the caller's rights, so a task or a
-- document the caller cannot read is a missing one. No grant or policy changes. The one added exception in the column pin (§3)
-- allows any write that runs as the function owner (never a client role) and stamps the expiry close reason on a task that
-- follows a document. In practice that is only the close function of §4.
--   §1 link column, checks, one-open-task index.   §2 end state and live status for the new type.
--   §3 the link guard and the creator column list.  §4 close on renewal or archive.
--   §5 task read for the task page.  §6 the expiry list returns the open task in the same single read.  §7 history.
-- Proven by supabase/tests/3119_expiry_document_tasks.test.sql.
-- ── REVERSE: supabase/migrations/rollback/3119_expiry_document_tasks_down.sql ──────────────────────────

-- ── §1 column, checks, indexes ───────────────────────────────────────────────────────────────────────────
-- ⚑ The FK keeps the default NO ACTION, as the other three links do: a hard delete of a document is blocked while a task names it.
alter table public.tasks add column expiry_document_id uuid references public.expiry_documents(id);

alter table public.tasks
  drop constraint tasks_one_record_link,
  drop constraint tasks_record_link_no_proof,
  drop constraint tasks_close_reason_shape;
alter table public.tasks
  add constraint tasks_one_record_link
    check (num_nonnulls(procurement_id, expense_claim_id, material_request_id, expiry_document_id) <= 1),
  add constraint tasks_record_link_no_proof
    check (not proof_required or num_nonnulls(procurement_id, expense_claim_id, material_request_id, expiry_document_id) = 0),
  add constraint tasks_close_reason_shape
    check ((closed_by_record_type is null) = (closed_by_record_status is null)
       and (closed_by_record_type is null) = (closed_by_record_at is null)
       and (closed_by_record_type is null or closed_by_record_type in ('procurement','expense_claim','material_request','expiry_document')));

create index tasks_expiry_document_link_idx on public.tasks (expiry_document_id) where expiry_document_id is not null;
create unique index tasks_expiry_document_open_uniq on public.tasks (expiry_document_id)
  where expiry_document_id is not null and status <> 'Done' and archived_at is null and tombstoned_at is null;

-- ── §2 end state and live status ─────────────────────────────────────────────────────────────────────────
-- ⚑ The end states of an expiry document are 'renewed' (the expiry date moved later) and 'archived'. They are the close
-- reasons the trigger in §4 passes. The live status read says 'archived' or 'current', never 'renewed'.
CREATE OR REPLACE FUNCTION public.record_status_is_end(p_type text, p_status text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $$
  select case p_type
    when 'procurement'      then p_status in ('Paid','Cancelled')
    when 'expense_claim'    then p_status in ('Paid','Cancelled')
    when 'material_request' then p_status in ('fulfilled','rejected','cancelled')
    when 'expiry_document'  then p_status in ('renewed','archived')
    else false end
$$;

CREATE OR REPLACE FUNCTION public.record_link_status(p_type text, p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v text;
begin
  if p_type = 'procurement' then
    select status::text into v from public.procurements where id = p_id;
  elsif p_type = 'expense_claim' then
    select status::text into v from public.expense_claims where id = p_id;
  elsif p_type = 'material_request' then
    select status into v from public.material_requests where id = p_id;
  elsif p_type = 'expiry_document' then
    select case when archived_at is not null then 'archived' else 'current' end into v from public.expiry_documents where id = p_id;
  end if;
  return v;
end $$;

-- The Done exception of the column pin reads the end state with four link columns, so the three-column form is replaced.
CREATE FUNCTION public.task_link_record_ended(p_procurement uuid, p_expense uuid, p_material uuid, p_expiry uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_type text; v_id uuid; v_status text;
begin
  if p_procurement is not null then v_type := 'procurement';      v_id := p_procurement;
  elsif p_expense is not null then  v_type := 'expense_claim';    v_id := p_expense;
  elsif p_material is not null then v_type := 'material_request'; v_id := p_material;
  elsif p_expiry is not null then   v_type := 'expiry_document';  v_id := p_expiry;
  else return false; end if;
  v_status := public.record_link_status(v_type, v_id);
  return v_status is not null and public.record_status_is_end(v_type, v_status);
end $$;
revoke all on function public.task_link_record_ended(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.task_link_record_ended(uuid, uuid, uuid, uuid) to authenticated, service_role;

-- ── §3 the link guard and the column pin ─────────────────────────────────────────────────────────────────
-- ⚑ Both restate the LIVE body (check_task_record_link as 2700 left it; enforce_assignee_status_only with the planner
-- exception). INVOKER rights on purpose: a medical document the caller cannot read gets the same answer as a missing one.
-- drops: check_task_record_link() | "or (new.procurement_id, new.expense_claim_id, new.material_request_id)" | the line gains the fourth link column or its select (#3850)
-- drops: check_task_record_link() | "is distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id) then" | the line gains the fourth link column or its select (#3850)
-- drops: check_task_record_link() | "or (new.procurement_id, new.expense_claim_id, new.material_request_id)" | the line gains the fourth link column or its select (#3850)
-- drops: check_task_record_link() | "is distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id)" | the line gains the fourth link column or its select (#3850)
-- drops: check_task_record_link() | "or (v_type = 'material_request' and t.material_request_id = v_id))" | the line gains the fourth link column or its select (#3850)
CREATE OR REPLACE FUNCTION public.check_task_record_link()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_type text; v_id uuid; v_org uuid; v_project uuid; v_status text;
  v_clash_id uuid; v_clash_name text;
  v_open boolean;
begin
  -- Close columns: written only by the database's close function (current_user is its owner there). A client role
  -- (authenticated / anon / service_role) can never forge a system close; no session value is consulted (FR-RLT-014/020).
  if ((tg_op = 'INSERT' and new.closed_by_record_type is not null)
      or (tg_op = 'UPDATE' and (new.closed_by_record_type, new.closed_by_record_status, new.closed_by_record_at)
            is distinct from (old.closed_by_record_type, old.closed_by_record_status, old.closed_by_record_at)))
     and current_user in ('authenticated', 'anon', 'service_role') then
    raise exception 'the close reason is set by the system only' using errcode = '42501';
  end if;

  if new.procurement_id is not null then v_type := 'procurement';      v_id := new.procurement_id;
  elsif new.expense_claim_id is not null then v_type := 'expense_claim';    v_id := new.expense_claim_id;
  elsif new.material_request_id is not null then v_type := 'material_request'; v_id := new.material_request_id;
  elsif new.expiry_document_id is not null then v_type := 'expiry_document'; v_id := new.expiry_document_id;
  else return new; end if;

  v_open := new.status <> 'Done' and new.archived_at is null and new.tombstoned_at is null;
  -- the link set or changed?
  if tg_op = 'INSERT'
     or (new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
        is distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id, old.expiry_document_id) then
    if v_type = 'procurement' then
      select r.org_id, r.project_id, r.status::text into v_org, v_project, v_status from public.procurements r where r.id = v_id;
      if v_org is null then   -- 2700: a person who may not see prices reads the request through the masked view (same rows)
        select r.org_id, r.project_id, r.status::text into v_org, v_project, v_status from public.procurements_masked r where r.id = v_id;
      end if;
    elsif v_type = 'expense_claim' then
      select r.org_id, r.project_id, r.status::text into v_org, v_project, v_status from public.expense_claims r where r.id = v_id;
    elsif v_type = 'material_request' then
      select r.org_id, r.project_id, r.status into v_org, v_project, v_status from public.material_requests r where r.id = v_id;
    else   -- 3119: a medical document the caller cannot read is a missing one (same message)
      select r.org_id, null::uuid, case when r.archived_at is not null then 'archived' else 'current' end into v_org, v_project, v_status from public.expiry_documents r where r.id = v_id;
    end if;
    -- One message for "missing", "not readable" and "another organisation" (no existence oracle).
    if v_org is null or v_org is distinct from new.org_id then
      raise exception 'choose a record you can open' using errcode = '42501';
    end if;
    if v_project is not null and new.project_id is not null and v_project is distinct from new.project_id then
      raise exception 'the record belongs to a different project than the task' using errcode = '23514';
    end if;
    if public.record_status_is_end(v_type, v_status) then
      raise exception 'this record is already finished' using errcode = '23514';
    end if;
  end if;

  -- One open task per link (FR-RLT-006): a pre-insert guard names the existing task; the partial unique index is the
  -- concurrency backstop (a bare 23505 is mapped to the same wording by the app).
  if v_open and (tg_op = 'INSERT'
      or (new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
         is distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id, old.expiry_document_id)
      or old.status = 'Done' or old.archived_at is not null or old.tombstoned_at is not null) then
    select t.id, t.name into v_clash_id, v_clash_name
      from public.tasks t
     where t.id <> new.id
       and t.status <> 'Done' and t.archived_at is null and t.tombstoned_at is null
       and ((v_type = 'procurement' and t.procurement_id = v_id)
         or (v_type = 'expense_claim' and t.expense_claim_id = v_id)
         or (v_type = 'material_request' and t.material_request_id = v_id)
         or (v_type = 'expiry_document' and t.expiry_document_id = v_id))
     limit 1;
    if v_clash_id is not null then
      raise exception 'an open task already exists for this record' using errcode = '23505',
        detail = v_clash_id::text, hint = v_clash_name;
    end if;
  end if;
  return new;
end $$;

-- drops: enforce_assignee_status_only() | "'procurement_id','expense_claim_id','material_request_id'];" | the line gains the fourth link column or its select (#3850)
-- drops: enforce_assignee_status_only() | "and num_nonnulls(new.procurement_id, new.expense_claim_id, new.material_request_id) = 1" | the line gains the fourth link column or its select (#3850)
-- drops: enforce_assignee_status_only() | "and (new.procurement_id, new.expense_claim_id, new.material_request_id)" | the line gains the fourth link column or its select (#3850)
-- drops: enforce_assignee_status_only() | "is not distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id)" | the line gains the fourth link column or its select (#3850)
-- drops: enforce_assignee_status_only() | "and public.task_link_record_ended(new.procurement_id, new.expense_claim_id, new.material_request_id) then" | the line gains the fourth link column or its select (#3850)
CREATE OR REPLACE FUNCTION public.enforce_assignee_status_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
declare
  k_external_allowed constant text[] :=
    array['milestone_id','completed_at','tombstoned_at','source_updated_at'];
  k_assignee_allowed constant text[] := array['status','completed_at'];
  k_creator_allowed constant text[] :=
    array['name','description','priority','status','assignee_id','milestone_id','parent_task_id',
          'project_id','start_date','end_date','completed_at','last_update','meeting_id',
          'procurement_id','expense_claim_id','material_request_id','expiry_document_id'];
  k_close_allowed constant text[] :=
    array['status','completed_at','closed_by_record_type','closed_by_record_status','closed_by_record_at'];
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role'
     and public.task_domain_externally_owned(new.project_id) then
    return new;
  end if;

  if public.task_domain_externally_owned(new.project_id) then
    if to_jsonb(new) - k_external_allowed is distinct from to_jsonb(old) - k_external_allowed then
      -- Message byte-preserved from 0093/0140/0146/0199 — asserted verbatim elsewhere.
      raise exception 'task native fields are read-only while tasks are externally-owned'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- FR-RLT-014: a linked task may move to Done while its record is in an end state (status + close columns only).
  if new.status = 'Done' and old.status is distinct from 'Done'
     and num_nonnulls(new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id) = 1
     and (new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
         is not distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id, old.expiry_document_id)
     and to_jsonb(new) - k_close_allowed is not distinct from to_jsonb(old) - k_close_allowed
     and (public.task_link_record_ended(new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
          -- 3119: a renewal is a date moving later, which no stored status shows. This allows ANY write that runs as the function
          -- owner (current_user is never a client role there), not only the close trigger. It is limited to a write that stamps
          -- the expiry close reason (renewed or archived) on a task that follows a document: the other owner-run writers to
          -- tasks.status (crew tool report close, incident task, ordering and move functions) never stamp that reason.
          or (new.expiry_document_id is not null and new.closed_by_record_type = 'expiry_document'
              and new.closed_by_record_status in ('renewed', 'archived')
              and current_user not in ('authenticated', 'anon', 'service_role'))) then
    return new;
  end if;

  if auth_role() in ('Admin','Executive','Project Manager') then
    return new;
  end if;

  -- The planner's one extra write: the work-order link.
  if public.actor_holds_job_role('planner')
     and to_jsonb(new) - 'work_order_id' is not distinct from to_jsonb(old) - 'work_order_id' then      -- mut:rr_planner_link_only
    return new;
  end if;

  if old.created_by is not null and old.created_by = (select auth.uid()) then
    if to_jsonb(new) - k_creator_allowed is distinct from to_jsonb(old) - k_creator_allowed then
      raise exception 'creator may edit task fields, not lifecycle or provenance columns'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if auth.uid() is null then
    return new;
  end if;

  if to_jsonb(new) - k_assignee_allowed is distinct from to_jsonb(old) - k_assignee_allowed then
    -- Message byte-preserved from 0016 onward — first_class_tasks.test.sql matches it verbatim.
    raise exception 'only the task status may be changed by its assignee' using errcode = '42501';
  end if;
  return new;
end; $$;

drop function public.task_link_record_ended(uuid, uuid, uuid);

-- ── §4 close on renewal or archive ───────────────────────────────────────────────────────────────────────
-- drops: close_tasks_for_record(text,uuid,text) | "or (p_type = 'material_request' and t.material_request_id = p_id))" | the line gains the fourth link column or its select (#3850)
CREATE OR REPLACE FUNCTION public.close_tasks_for_record(p_type text, p_id uuid, p_status text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_n integer := 0;
begin
  if not public.record_status_is_end(p_type, p_status) then
    return 0;
  end if;
  begin
    update public.tasks t
       set status = 'Done',
           closed_by_record_type = p_type,
           closed_by_record_status = p_status,
           closed_by_record_at = now()
     where t.status <> 'Done' and t.archived_at is null and t.tombstoned_at is null
       and ((p_type = 'procurement' and t.procurement_id = p_id)
         or (p_type = 'expense_claim' and t.expense_claim_id = p_id)
         or (p_type = 'material_request' and t.material_request_id = p_id)
         or (p_type = 'expiry_document' and t.expiry_document_id = p_id))
       and not public.task_domain_externally_owned(t.project_id);
    get diagnostics v_n = row_count;
  exception when others then
    raise warning 'close_tasks_for_record(%, %): skipped: %', p_type, p_id, sqlerrm;
    return 0;
  end;
  return v_n;
end $$;

-- ⚑ A renewal is an expiry date moved later; an archive is archived_at set. Nothing else on the document closes a task.
create function public.trg_close_expiry_document_tasks() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    perform public.close_tasks_for_record('expiry_document', new.id, 'archived');
  elsif new.expires_on > old.expires_on then
    perform public.close_tasks_for_record('expiry_document', new.id, 'renewed');
  end if;
  return null;
end $$;
revoke all on function public.trg_close_expiry_document_tasks() from public, anon, authenticated, service_role;

create trigger expiry_documents_close_linked_tasks
  after update of expires_on, archived_at on public.expiry_documents
  for each row when (old.expires_on is distinct from new.expires_on or old.archived_at is distinct from new.archived_at)
  execute function public.trg_close_expiry_document_tasks();
comment on trigger expiry_documents_close_linked_tasks on public.expiry_documents is
  '#3850 close the open linked task when the document is renewed or archived; list = record_status_is_end()';

-- ── §5 the task page reads the linked document ───────────────────────────────────────────────────────────
-- drops: task_linked_records(uuid[]) | "coalesce(p.id, e.id, m.id)," | the line gains the fourth link column or its select (#3850)
-- drops: task_linked_records(uuid[]) | "coalesce(coalesce(p.po_number, p.pr_number, p.code, p.title), coalesce(e.claim_number, e.title), m.number)," | the line gains the fourth link column or its select (#3850)
-- drops: task_linked_records(uuid[]) | "coalesce(p.status::text, e.status::text, m.status)," | the line gains the fourth link column or its select (#3850)
-- drops: task_linked_records(uuid[]) | "when m.id is not null then public.record_status_is_end('material_request', m.status) end," | the line gains the fourth link column or its select (#3850)
-- drops: task_linked_records(uuid[]) | "coalesce(p.id, e.id, m.id) is not null" | the line gains the fourth link column or its select (#3850)
-- drops: task_linked_records(uuid[]) | "and num_nonnulls(t.procurement_id, t.expense_claim_id, t.material_request_id) = 1" | the line gains the fourth link column or its select (#3850)
CREATE OR REPLACE FUNCTION public.task_linked_records(p_task_ids uuid[])
 RETURNS TABLE(task_id uuid, link_type text, record_id uuid, label text, status text, is_end_state boolean, readable boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $$
  select t.id,
         case when t.procurement_id is not null then 'procurement'
              when t.expense_claim_id is not null then 'expense_claim'
              when t.expiry_document_id is not null then 'expiry_document'
              else 'material_request' end,
         coalesce(p.id, e.id, m.id, x.id),
         coalesce(coalesce(p.po_number, p.pr_number, p.code, p.title), coalesce(e.claim_number, e.title), m.number, dt.name || ' · ' || coalesce(xp.name, xa.name)),
         coalesce(p.status::text, e.status::text, m.status, case when x.id is null then null when x.archived_at is not null then 'archived' else 'current' end),
         case when p.id is not null then public.record_status_is_end('procurement', p.status::text)
              when e.id is not null then public.record_status_is_end('expense_claim', e.status::text)
              when m.id is not null then public.record_status_is_end('material_request', m.status)
              when x.id is not null then x.archived_at is not null end,
         coalesce(p.id, e.id, m.id, x.id) is not null
    from public.tasks t
    left join public.procurements p on p.id = t.procurement_id
    left join public.expense_claims e on e.id = t.expense_claim_id
    left join public.material_requests m on m.id = t.material_request_id
    left join public.expiry_documents x on x.id = t.expiry_document_id
    left join public.document_types dt on dt.id = x.type_id
    left join public.people xp on xp.id = x.person_id
    left join public.equipment_assets xa on xa.id = x.asset_id
   where t.id = any (p_task_ids)
     and num_nonnulls(t.procurement_id, t.expense_claim_id, t.material_request_id, t.expiry_document_id) = 1
$$;

-- ── §6 the expiry list carries the open task: ONE read, no read per row ──────────────────────────────────
-- SECURITY INVOKER as before: row security of expiry_documents, tasks and profiles decides what each caller sees, so a task
-- the caller cannot read shows as no task, and its assignee and status are never returned. The return type changes, so the
-- function is dropped and created again.
drop function public.list_expiring_documents(integer, date);
-- drops: list_expiring_documents(integer,date) | "x.number, x.expires_on, (x.expires_on - v_today)::integer, x.medical_status, x.location_note" | the line gains the fourth link column or its select (#3850)
-- drops: list_expiring_documents(integer,date) | "from public.organizations o where o.id = public.auth_org_id();" | the caller is read once per statement, not once per row (check:slow-sql)
-- drops: list_expiring_documents(integer,date) | "where x.archived_at is null and x.org_id = public.auth_org_id() and x.expires_on <= v_today + p_days" | the caller is read once per statement, not once per row (check:slow-sql)
create function public.list_expiring_documents(p_days integer default 30, p_today date default null)
  returns table (id uuid, subject_kind text, subject_id uuid, subject_name text, type_name text, is_medical boolean,
                 number text, expires_on date, days_left integer, medical_status text, location_note text,
                 task_id uuid, task_name text, task_status text, task_assignee_name text, task_end_date date)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_today date;
begin
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'days must be between 1 and 365' using errcode = '22023';
  end if;
  select coalesce(p_today, (now() at time zone coalesce(o.default_timezone, 'UTC'))::date) into v_today
    from public.organizations o where o.id = (select public.auth_org_id());
  return query
    select x.id, x.subject_kind, coalesce(x.person_id, x.asset_id), coalesce(pe.name, a.name)::text, t.name::text, x.is_medical,
           x.number, x.expires_on, (x.expires_on - v_today)::integer, x.medical_status, x.location_note,
           tk.id, tk.name, tk.status::text, pr.full_name::text, tk.end_date
      from public.expiry_documents x
      join public.document_types t on t.id = x.type_id
      left join public.people pe on pe.id = x.person_id
      left join public.equipment_assets a on a.id = x.asset_id
      left join lateral (
        select k.id, k.name, k.status, k.assignee_id, k.end_date from public.tasks k
         where k.expiry_document_id = x.id and k.status <> 'Done' and k.archived_at is null and k.tombstoned_at is null
         limit 1) tk on true
      left join public.profiles pr on pr.id = tk.assignee_id
     where x.archived_at is null and x.org_id = (select public.auth_org_id()) and x.expires_on <= v_today + p_days
     order by x.expires_on, 4, x.id;
end $$;
revoke all on function public.list_expiring_documents(integer, date) from public, anon;
grant execute on function public.list_expiring_documents(integer, date) to authenticated;

-- ── §7 change history (record_changes_catalog_gate: every column is captured, flagged or omitted) ─────────
update public.record_history_config
   set captured = captured || '{"expiry_document_id":"ref"}'::jsonb
 where entity_type = 'task' and not (captured ? 'expiry_document_id');
