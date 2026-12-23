-- 3047_already_won_project.sql — #3708. A client contract signed before PMO was in use is recorded as won.
--
-- An exception to ADR-0020 (owner, 2026-12-23): `projects.recorded_as_won` marks a project created already won.
-- The create stays a plain INSERT, so RLS, the people-field guard, the plan cap and every other trigger on
-- projects keep deciding exactly as before. assert_project_origination_insert, which owns what a create may
-- contain, gains one branch: a won status is accepted only with that marker, a contract reference and a
-- contract date that is not after the organisation's today. Without the marker nothing changes.
--
-- THE VALUE RULE. Admin, Executive or Finance (holds_won_value_authority) state the value alone. A Project
-- Manager's value is kept with `contract_value_awaiting` = true until a DIFFERENT person who holds that
-- authority confirms it. The flag is stored, not derived from the author's role: a later promotion of the
-- author must not confirm the author's own figure. No client can write it (no INSERT or UPDATE grant).
-- While it is true, an invoice or a work order cannot be added to the project (PW004). Tasks and plans can.
-- The ERP mirror (service_role) is exempt, as in assert_sales_invoice_within_work_order: that document
-- already exists. adapter-dispatch refuses the command before it reaches the ERP.
--
-- get_win_rate leaves these projects out: PMO did not record the tender.
-- Stored bodies are patched at one anchored place each, as 2785 does, so later amendments survive.
--
-- Proof: supabase/tests/3047_already_won_project.test.sql
-- Rollback: supabase/migrations/rollback/3047_already_won_project_down.sql

alter table public.projects
  add column recorded_as_won boolean not null default false,
  add column contract_value_awaiting boolean not null default false,
  add constraint projects_recorded_as_won_facts check (
    not recorded_as_won or (nullif(btrim(customer_contract_ref), '') is not null and contract_date is not null)),
  add constraint projects_value_awaiting_only_recorded check (
    not contract_value_awaiting or (recorded_as_won and contract_value > 0));

comment on column public.projects.recorded_as_won is
  '#3708: created as already won (contract signed before PMO). Left out of the win rate.';
comment on column public.projects.contract_value_awaiting is
  '#3708: the contract value was entered by someone without won-value authority and waits for a second person.';

grant select (recorded_as_won, contract_value_awaiting) on public.projects to authenticated;
-- decided_at stays ungranted: the trigger derives it. The other two are refused by the trigger without the marker.
grant insert (recorded_as_won, customer_contract_ref, contract_date) on public.projects to authenticated;

create or replace function public.assert_project_origination_insert()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- Server-side authority (postgres / service_role / supabase_admin): exempt. See 0173's header.
  if public.actor_bypasses_rls() then
    return new;
  end if;

  -- Never supplied by a client, on any path.
  new.contract_value_awaiting := false;
  if new.decided_at is not null then
    raise exception
      'projects.decided_at cannot be set when a project is created: the win artifacts (decided_at, customer_contract_ref, contract_date) are recorded only by winning the deal'
      using errcode = 'P0001';
  end if;

  -- #3708: a contract that was already won before the organisation used PMO.
  if new.recorded_as_won then
    if new.status is null or new.status not in ('Won, Pending KoM','Ongoing Project') then
      raise exception 'AWP_STATUS: an already won project starts as Won, Pending KoM or Ongoing Project' using errcode = 'P0001';
    end if;
    if nullif(btrim(new.customer_contract_ref), '') is null then
      raise exception 'AWP_REFERENCE: an already won project needs the client contract reference' using errcode = 'PW001';
    end if;
    if new.contract_date is null then
      raise exception 'AWP_DATE: an already won project needs the contract date' using errcode = 'PW002';
    end if;
    if not isfinite(new.contract_date)
       -- The caller's own organisation: the row gets its organisation in a later trigger.
       or new.contract_date > public.org_today(public.auth_org_id()) then
      raise exception 'AWP_DATE_FUTURE: the contract date of an already won project cannot be in the future' using errcode = 'PW003';
    end if;
    new.customer_contract_ref := btrim(new.customer_contract_ref);
    new.decided_at := new.contract_date::timestamptz;
    new.contract_value_awaiting := coalesce(new.contract_value, 0) > 0
      and not coalesce(public.holds_won_value_authority(public.auth_role()), false);
    return new;
  end if;

  -- FR-PCS-001: origination status only. ⚑ 0176: `is null or` — see that file's §6.
  if new.status is null or new.status not in ('Leads','Internal Project') then
    raise exception
      'projects.status "%" is not an origination status: a project can only be created as a Lead or an Internal Project, and a won project is reached only by winning the deal',
      new.status
      using errcode = 'P0001';
  end if;

  -- FR-PCS-002: the win artifacts are written by transition_project, never supplied at create.
  if new.customer_contract_ref is not null then
    raise exception
      'projects.customer_contract_ref cannot be set when a project is created: the win artifacts (decided_at, customer_contract_ref, contract_date) are recorded only by winning the deal'
      using errcode = 'P0001';
  end if;

  if new.contract_date is not null then
    raise exception
      'projects.contract_date cannot be set when a project is created: the win artifacts (decided_at, customer_contract_ref, contract_date) are recorded only by winning the deal'
      using errcode = 'P0001';
  end if;

  return new;
end; $$;

-- The second person confirms the figure that is there. p_value is the figure they read on the screen.
create function public.confirm_project_contract_value(p_id uuid, p_value numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.projects%rowtype;
begin
  perform public.assert_not_light();
  -- Before the row is read or locked: a caller without the authority learns nothing and holds nothing.
  if not public.is_active_member()
     or not coalesce(public.holds_won_value_authority(public.auth_role()), false) then
    raise exception 'AWP_CONFIRM_ROLE: only Admin, Executive or Finance can confirm this contract value' using errcode = '42501';
  end if;
  select * into v from public.projects where id = p_id for update;
  if not found or v.org_id is distinct from public.auth_org_id() then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if not v.contract_value_awaiting then
    raise exception 'AWP_NOT_WAITING: this contract value is not awaiting confirmation' using errcode = 'PW005';
  end if;
  if v.contract_value_set_by is not distinct from auth.uid() then
    raise exception 'AWP_CONFIRM_AUTHOR: the person who entered this contract value cannot confirm it' using errcode = '42501';
  end if;
  if p_value is distinct from v.contract_value then
    raise exception 'AWP_VALUE_CHANGED: the contract value changed since it was read' using errcode = 'PW006';
  end if;
  -- Naming contract_value fires stamp_contract_value_witness: the confirmer becomes the recorded person.
  update public.projects
     set contract_value = v.contract_value, contract_value_awaiting = false, last_update = now()
   where id = p_id;
  -- The same action as a set, so the project history shows one line (record_changes) and not two.
  perform public.log_audit('project.contract_value.set', v.org_id, auth.uid(), p_id,
    jsonb_build_object('from', v.contract_value, 'to', v.contract_value, 'confirmed', true,
                       'entered_by', v.contract_value_set_by, 'entered_at', v.contract_value_set_at));
end; $$;
revoke all on function public.confirm_project_contract_value(uuid, numeric) from public, anon;
grant execute on function public.confirm_project_contract_value(uuid, numeric) to authenticated;

-- An invoice or a work order relies on the contract value, so it waits with it.
create function public.assert_project_value_confirmed()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;
  if auth.uid() is null and session_user in ('postgres', 'supabase_admin') then return new; end if;
  if new.project_id is not null and exists (
    select 1 from public.projects p
     where p.id = new.project_id and p.org_id = new.org_id and p.contract_value_awaiting) then
    raise exception 'AWP_VALUE_AWAITING: the contract value of this project awaits confirmation by Admin, Executive or Finance'
      using errcode = 'PW004';
  end if;
  return new;
end; $$;
revoke all on function public.assert_project_value_confirmed() from public, anon, authenticated;

create trigger sales_invoices_zz_value_confirmed before insert or update of project_id on public.sales_invoices
  for each row execute function public.assert_project_value_confirmed();
create trigger work_orders_zz_value_confirmed before insert or update of project_id on public.work_orders
  for each row execute function public.assert_project_value_confirmed();

update public.record_history_config
   set captured = captured || '{"contract_value_awaiting": "bool", "recorded_as_won": "bool"}'::jsonb
 where table_name = 'projects';

do $$
declare
  p record;
  v_def text;
begin
  for p in select * from (values
    -- Changing a waiting value is also a confirmation, so the same two rules hold, whatever the status.
    ('public.set_project_contract_value(uuid,numeric,text,numeric,numeric,text,integer,integer,boolean)',
     '  if v_status::text=any(v_on_hand) then',
     '  if exists (select 1 from public.projects w where w.id=p_id and w.contract_value_awaiting) then
    if not coalesce(public.holds_won_value_authority(v_role), false) then
      raise exception ''AWP_CONFIRM_ROLE: only Admin, Executive or Finance can confirm this contract value'' using errcode=''42501''; end if;
    if exists (select 1 from public.projects w where w.id=p_id and w.contract_value_set_by is not distinct from auth.uid()) then
      raise exception ''AWP_CONFIRM_AUTHOR: the person who entered this contract value cannot confirm it'' using errcode=''42501''; end if;
  end if;
  if v_status::text=any(v_on_hand) then'),
    ('public.set_project_contract_value(uuid,numeric,text,numeric,numeric,text,integer,integer,boolean)',
     'update public.projects set contract_value=p_value,',
     'update public.projects set contract_value=p_value, contract_value_awaiting=false,'),
    ('public.get_win_rate(date,date)',
     'where ((p_from is null and p_to is null) or decided_at is not null)',
     'where not recorded_as_won
      and ((p_from is null and p_to is null) or decided_at is not null)'),
    -- The history entry of the create itself says that the project started as won.
    ('public.record_change_capture()',
     E'  else\n    v_new := to_jsonb(new);\n',
     E'  else\n    v_new := to_jsonb(new);\n    if tg_table_name = ''projects'' and (v_new ->> ''recorded_as_won'')::boolean then\n      v_changes := jsonb_build_object(''recorded_as_won'', jsonb_build_object(''old'', null, ''new'', true));\n    end if;\n')
  ) x(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(p.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, p.old_text, ''))) <> length(p.old_text) then
      raise exception '3047: anchor not found exactly once in %', p.fn;
    end if;
    execute replace(v_def, p.old_text, p.new_text);
  end loop;
end $$;

notify pgrst, 'reload schema';
