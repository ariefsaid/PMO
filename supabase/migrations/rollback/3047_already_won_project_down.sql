-- Rollback 3047_already_won_project.sql. Refuses while a contract value waits: dropping the flag would confirm it silently.
do $$
declare
  p record;
  v_def text;
begin
  if exists (select 1 from public.projects where contract_value_awaiting) then
    raise exception '3047 rollback: a contract value still awaits confirmation. Confirm it first';
  end if;
  for p in select * from (values
    ('public.set_project_contract_value(uuid,numeric,text,numeric,numeric,text,integer,integer,boolean)',
     '  if exists (select 1 from public.projects w where w.id=p_id and w.contract_value_awaiting) then
    if not coalesce(public.holds_won_value_authority(v_role), false) then
      raise exception ''AWP_CONFIRM_ROLE: only Admin, Executive or Finance can confirm this contract value'' using errcode=''42501''; end if;
    if exists (select 1 from public.projects w where w.id=p_id and w.contract_value_set_by is not distinct from auth.uid()) then
      raise exception ''AWP_CONFIRM_AUTHOR: the person who entered this contract value cannot confirm it'' using errcode=''42501''; end if;
  end if;
', ''),
    ('public.set_project_contract_value(uuid,numeric,text,numeric,numeric,text,integer,integer,boolean)',
     'contract_value=p_value, contract_value_awaiting=false,', 'contract_value=p_value,'),
    ('public.get_win_rate(date,date)', 'where not recorded_as_won
      and ((p_from', 'where ((p_from'),
    ('public.record_change_capture()',
     E'    if tg_table_name = ''projects'' and (v_new ->> ''recorded_as_won'')::boolean then\n      v_changes := jsonb_build_object(''recorded_as_won'', jsonb_build_object(''old'', null, ''new'', true));\n    end if;\n', '')
  ) x(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(p.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, p.old_text, ''))) <> length(p.old_text) then
      raise exception '3047 rollback: anchor not found exactly once in %', p.fn;
    end if;
    execute replace(v_def, p.old_text, p.new_text);
  end loop;
end $$;

drop trigger sales_invoices_zz_value_confirmed on public.sales_invoices;
drop trigger work_orders_zz_value_confirmed on public.work_orders;
drop function public.assert_project_value_confirmed();
drop function public.confirm_project_contract_value(uuid, numeric);
revoke insert (customer_contract_ref, contract_date) on public.projects from authenticated;
update public.record_history_config
   set captured = captured - 'contract_value_awaiting' - 'recorded_as_won'
 where table_name = 'projects';

CREATE OR REPLACE FUNCTION public.assert_project_origination_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- Server-side authority (postgres / service_role / supabase_admin): exempt. See 0173's header.
  if public.actor_bypasses_rls() then
    return new;
  end if;

  -- FR-PCS-001: origination status only. ⚑ 0176: `is null or` — see this file's §6.
  if new.status is null or new.status not in ('Leads','Internal Project') then
    raise exception
      'projects.status "%" is not an origination status: a project can only be created as a Lead or an Internal Project, and a won project is reached only by winning the deal',
      new.status
      using errcode = 'P0001';
  end if;

  -- FR-PCS-002: the win artifacts are written by transition_project, never supplied at create.
  if new.decided_at is not null then
    raise exception
      'projects.decided_at cannot be set when a project is created: the win artifacts (decided_at, customer_contract_ref, contract_date) are recorded only by winning the deal'
      using errcode = 'P0001';
  end if;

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
end; $function$;

alter table public.projects
  drop constraint projects_value_awaiting_only_recorded,
  drop constraint projects_recorded_as_won_facts,
  drop column contract_value_awaiting,
  drop column recorded_as_won;

notify pgrst, 'reload schema';
