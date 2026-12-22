-- 3040_work_order_plan_category_partition_down.sql — reverse 3040.
-- Guarded: retire clients and allow the rollback before changing anything; refuse to discard a
-- category portion somebody saved, refuse when an entry point was replaced after 3040, and let the
-- column drop fail closed while anything else still depends on it. Audit events stay untouched.
-- Roll back 3042 first: its readers name the category column, and a dropped column would break them at run time.
-- One transaction, so the table lock below holds until the column is gone.
begin;
do $$ begin
  if current_setting('app.allow_3040_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3040_rollback to yes after retiring work-order plan category clients';
  end if;
end $$;
do $$
begin
  -- Hold off every writer until the rollback commits, so no portion lands after this check.
  if to_regclass('public.work_order_plan_lines') is not null then
    lock table public.work_order_plan_lines in share row exclusive mode;
  end if;
  if to_regclass('public.work_order_plan_lines') is not null
     and exists (select 1 from public.work_order_plan_lines where category_id is not null) then
    raise exception '3040 rollback refused: work_order_plan_lines carries category portions; remove them before rollback';
  end if;
end $$;
-- 3042 restates four readers to name category_id. Their bodies do not depend on the column in the catalogue, so the
-- column drop below would not stop for them: refuse here instead.
do $$
begin
  if exists (select 1 from pg_proc p
              where p.oid in (to_regprocedure('public.work_order_section_rollup(uuid)'),
                              to_regprocedure('public.work_order_dashboard_costs(uuid[])'),
                              to_regprocedure('public.project_work_order_panels(uuid,boolean,boolean,boolean)'),
                              to_regprocedure('public.project_plan_actual_sources(uuid[])'))
                and p.prosrc like '%category_id%') then
    raise exception '3040 rollback refused: a plan reader still names category_id; roll back 3042 first';
  end if;
end $$;
-- Refuse to remove later replacements of the entry points. These are the exact 3040 bodies.
do $$
declare v record; v_oid regprocedure; v_src text;
begin
  for v in select * from (values
    ('public.check_work_order_plan_line()', '56c30a721ebd8e74091bbeb03de5791c'),
    ('public.audit_work_order_plan_line()', 'c29df8fc5b2425364d2b16fa7e9dc55d'),
    ('public.set_work_order_plan(uuid,uuid,jsonb)', 'f6e1a042ead9b6dafd3b46dad9ccabd3'),
    ('public.check_work_order_plan_partition()', 'c3a0007e82db817651b8d85a1d876430')) as checks(signature, expected) loop
    v_oid := to_regprocedure(v.signature);
    if v_oid is null then raise exception '3040 rollback: function missing: %', v.signature; end if;
    select prosrc into v_src from pg_proc where oid = v_oid;
    if md5(v_src) is distinct from v.expected then
      raise exception '3040 rollback: function changed after 3040: %', v.signature;
    end if;
  end loop;
end $$;
-- The partition trigger goes first: the setter restored below no longer defers it, and it reads the column.
drop trigger work_order_plan_lines_partition on public.work_order_plan_lines;
drop function public.check_work_order_plan_partition();
-- Put the pre-3040 bodies back first: both work while the column still exists, so a failure below
-- leaves a consistent schema (1170 guard and audit, 2822 setter; every line kept as they were).
create or replace function public.check_work_order_plan_line() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.work_order_plan_lines := case when tg_op = 'DELETE' then old else new end;
  v_org uuid; v_project uuid; v_status public.work_order_status;
begin
  select w.org_id, w.project_id, w.status into v_org, v_project, v_status
    from public.work_orders w where w.id = v_row.work_order_id;
  if tg_op = 'UPDATE' and (new.work_order_id is distinct from old.work_order_id or new.project_id is distinct from old.project_id
                           or new.org_id is distinct from old.org_id or new.kind is distinct from old.kind
                           or new.discipline_id is distinct from old.discipline_id) then
    raise exception 'WPVA_PLAN_KEY: a plan figure keeps its work order, discipline and kind' using errcode = '23514';
  end if;
  if v_org is distinct from v_row.org_id or v_project is distinct from v_row.project_id then
    raise exception 'WPVA_PLAN_WO: the work order belongs to another project' using errcode = '23514';
  end if;
  if v_status = 'Cancelled' then
    raise exception 'WPVA_PLAN_CANCELLED: a cancelled work order''s plan is frozen' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and new.discipline_id is not null and not exists (
       select 1 from public.cost_disciplines d
        where d.id = new.discipline_id and d.org_id = new.org_id and d.archived_at is null) then
    raise exception 'WPVA_PLAN_DISCIPLINE: the discipline is not on this organisation''s list' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function public.audit_work_order_plan_line() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.work_order_plan_lines := case when tg_op = 'DELETE' then old else new end;
  pick constant text[] := array['section_id', 'discipline_id', 'kind', 'value', 'note'];
  v_before jsonb; v_after jsonb;
begin
  if tg_op <> 'INSERT' then
    select jsonb_object_agg(k, to_jsonb(old) -> k) into v_before from unnest(pick) k;
  end if;
  if tg_op <> 'DELETE' then
    select jsonb_object_agg(k, to_jsonb(new) -> k) into v_after from unnest(pick) k;
    if tg_op = 'UPDATE' and v_after = v_before then return new; end if;
  end if;
  perform public.log_audit('work_order_plan.' || lower(tg_op), v_row.org_id, auth.uid(), v_row.work_order_id,
    jsonb_build_object('plan_line_id', v_row.id, 'before', v_before, 'after', v_after));
  return null;
end $$;

create or replace function public.set_work_order_plan(p_project_id uuid, p_work_order_id uuid, p_changes jsonb)
 returns integer language plpgsql set search_path = public, pg_temp as $$
declare
  v_change jsonb;
  v_kind text;
  v_value text;
  v_note text;
  v_section uuid;
  v_id uuid;
  v_count integer := 0;
begin
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    if not (public.is_active_member() and public.actor_holds_job_role('engineer')                         -- mut:rr_eng_plan
            and (select public.actor_engineer_works_on(p_work_order_id))) then                         -- mut:rr_eng_plan_scope
      raise exception 'not authorized' using errcode = '42501';
    end if;
  end if;
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.project_id = p_project_id
                  and w.org_id = public.auth_org_id()) then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) not between 1 and 200 then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_changes) x
              where jsonb_typeof(x) <> 'object' or not x ? 'value'
                 or x->>'kind' is null or x->>'kind' not in ('direct_budget', 'indirect_budget', 'equipment_hours', 'crew_hours')
                 or (x ? 'note' and jsonb_typeof(x->'note') not in ('string', 'null'))
                 or (x ? 'section_id' and jsonb_typeof(x->'section_id') not in ('string', 'null'))
                 or jsonb_typeof(x->'value') not in ('string', 'null'))
     or (select count(*) <> count(distinct (x->>'kind', x->>'section_id')) from jsonb_array_elements(p_changes) x) then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_kind := v_change->>'kind';
    v_value := v_change->>'value';
    v_note := v_change->>'note';
    v_section := nullif(v_change->>'section_id', '')::uuid;
    if v_value is not null and v_value !~ '^\d{1,15}(\.\d{1,2})?$' then
      raise exception 'invalid plan figure' using errcode = '23514';
    end if;
    select l.id into v_id from public.work_order_plan_lines l
     where l.org_id = public.auth_org_id() and l.project_id = p_project_id and l.work_order_id = p_work_order_id
       and l.discipline_id is null and l.kind = v_kind and l.section_id is not distinct from v_section for update;
    if v_value is null then
      if v_id is not null then
        delete from public.work_order_plan_lines where id = v_id;
        v_count := v_count + 1;
      end if;
    elsif v_id is null then
      insert into public.work_order_plan_lines (project_id, work_order_id, section_id, discipline_id, kind, value, note)
        values (p_project_id, p_work_order_id, v_section, null, v_kind, v_value::numeric, v_note);
      v_count := v_count + 1;
    else
      update public.work_order_plan_lines set value = v_value::numeric, note = v_note where id = v_id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- The one-figure index, the column grant, the two column constraints and the column itself go in one
-- statement so a failure leaves no partial rollback. Dropping the column without CASCADE fails
-- closed while anything 3040 did not own still depends on it.
do $reverse$
begin
  execute 'drop index public.work_order_plan_lines_one_per_kind';
  execute $idx$create unique index work_order_plan_lines_one_per_kind on public.work_order_plan_lines
    (work_order_id, coalesce(section_id, '00000000-0000-0000-0000-000000000000'::uuid),
     coalesce(discipline_id, '00000000-0000-0000-0000-000000000000'::uuid), kind)$idx$;
  execute 'revoke insert (category_id) on public.work_order_plan_lines from authenticated';
  execute 'alter table public.work_order_plan_lines drop constraint if exists work_order_plan_lines_category_fk';
  execute 'alter table public.work_order_plan_lines drop constraint if exists work_order_plan_lines_category_whole_direct_check';
  execute 'alter table public.work_order_plan_lines drop column category_id';
end $reverse$;
commit;
