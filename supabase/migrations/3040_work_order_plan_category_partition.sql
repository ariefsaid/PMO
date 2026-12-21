-- 3040_work_order_plan_category_partition.sql — MP3.12: a work order's direct budget is partitioned by cost category.
-- Owner rulings of 21 Dec 2026: 7 "whole work order only; category plan portions have no section" and
-- 8 "a budget reduced below its category portions is refused; the editor lowers category portions first".
--
-- The model. The whole-order direct_budget figure (no section, no discipline, no category) is the TOTAL. A
-- direct_budget figure that names a cost category (work_order_cost_categories, 3039) is a PORTION of that total.
-- The part of the total that no portion names is derived when it is read (total minus the portions) and is never stored.
--
--   • work_order_plan_lines gains a nullable category_id that references work_order_cost_categories(id). Only a
--     direct_budget figure without a section may carry one (table check). Nothing is backfilled: every existing row
--     keeps NULL, which is the whole-order figure it always was. A category is never inferred from the discipline.
--   • The one-figure index and the audit record both carry the category.
--   • set_work_order_plan takes category_id on a change. It refuses, and writes nothing, when the portions of a work
--     order would exceed its total: when a portion rises and when the total falls. A new figure takes a live category
--     of the caller's organisation only. The editor gates are the 2822 gates, line for line.
--   • The same rule holds for a direct table write. Authenticated keeps UPDATE (value, note) and DELETE on the table
--     (0997), so a client could otherwise raise a portion, lower the total or delete it without the RPC. A deferrable
--     constraint trigger re-checks each touched work order after the statement, under a per-work-order advisory lock
--     that the RPC takes first and the row guard takes before each direct-budget row. The RPC defers the trigger to its own end, so one form may move the total and the
--     portions in any order, and then checks it at once. Both refuse with WPVA_PLAN_PORTIONS.
--   • The 0997/1170 row guard covers every writer: a category is on the figure's own organisation, a new figure takes
--     a live category, and a figure keeps its category, so one archived later stays on the figures that already name it.
--   • Grants: one new column grant, INSERT (category_id), because the form RPC runs as its caller. Nothing else moves.
-- A cancelled work order's plan stays frozen (the 1170 guard, restated with every line kept).
--
-- Not here: the read side. 3042 makes every reader that sums direct_budget rows count the total once:
-- work_order_dashboard_costs, work_order_section_rollup, the project panels bundle and the management pack.
-- No screen writes a portion yet.
-- Rollback: supabase/migrations/rollback/3040_work_order_plan_category_partition_down.sql
-- Proven by supabase/tests/3040_work_order_plan_category_partition.test.sql.
--
-- Restated from the latest bodies: check_work_order_plan_line and audit_work_order_plan_line (1170), set_work_order_plan (2822).
-- drops: audit_work_order_plan_line() | "pick constant text[] := array['section_id', 'discipline_id', 'kind', 'value', 'note'];" | the audit record carries the category (3040)
-- drops: set_work_order_plan(uuid,uuid,jsonb) | "or (select count(*) <> count(distinct (x->>'kind', x->>'section_id')) from jsonb_array_elements(p_changes) x) then" | a figure is identified by its category too (3040)
-- drops: set_work_order_plan(uuid,uuid,jsonb) | "and l.discipline_id is null and l.kind = v_kind and l.section_id is not distinct from v_section for update;" | the change finds the figure of its category (3040)
-- drops: set_work_order_plan(uuid,uuid,jsonb) | "insert into public.work_order_plan_lines (project_id, work_order_id, section_id, discipline_id, kind, value, note)" | a new figure carries its category (3040)
-- drops: set_work_order_plan(uuid,uuid,jsonb) | "values (p_project_id, p_work_order_id, v_section, null, v_kind, v_value::numeric, v_note);" | a new figure carries its category (3040)

alter table public.work_order_plan_lines add column category_id uuid;
alter table public.work_order_plan_lines
  add constraint work_order_plan_lines_category_fk foreign key (category_id)
    references public.work_order_cost_categories(id);
-- A portion is a whole-order direct budget figure: never a section figure, never a discipline figure, never another kind.
alter table public.work_order_plan_lines
  add constraint work_order_plan_lines_category_whole_direct_check
    check (category_id is null or (kind = 'direct_budget' and section_id is null and discipline_id is null));

-- One figure per work order, section, discipline, kind and category. Every existing figure has no category, so the
-- key of each one is unchanged.
drop index public.work_order_plan_lines_one_per_kind;
create unique index work_order_plan_lines_one_per_kind on public.work_order_plan_lines
  (work_order_id, coalesce(section_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(discipline_id, '00000000-0000-0000-0000-000000000000'::uuid), kind,
    coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- The 1170 guard, restated with every line kept: a category is part of a figure's identity and belongs to the
-- figure's organisation.
create or replace function public.check_work_order_plan_line() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.work_order_plan_lines := case when tg_op = 'DELETE' then old else new end;
  v_org uuid; v_project uuid; v_status public.work_order_status;
begin
  -- 3040: a direct-budget write takes the work order's partition lock before anything else of this row, the key the
  -- form RPC takes first and the partition trigger takes again. A writer that comes here first holds it for its whole
  -- statement, so a form and a direct write on one work order queue in one order.
  if v_row.kind = 'direct_budget' then
    perform pg_advisory_xact_lock(hashtextextended(v_row.work_order_id::text, 0));
  end if;
  select w.org_id, w.project_id, w.status into v_org, v_project, v_status
    from public.work_orders w where w.id = v_row.work_order_id;
  if tg_op = 'UPDATE' and (new.work_order_id is distinct from old.work_order_id or new.project_id is distinct from old.project_id
                           or new.org_id is distinct from old.org_id or new.kind is distinct from old.kind
                           or new.discipline_id is distinct from old.discipline_id) then
    raise exception 'WPVA_PLAN_KEY: a plan figure keeps its work order, discipline and kind' using errcode = '23514';
  end if;
  -- 3040: like the discipline, the category is part of the figure's identity. A figure keeps the category it was given.
  if tg_op = 'UPDATE' and new.category_id is distinct from old.category_id then
    raise exception 'WPVA_PLAN_KEY: a plan figure keeps its category' using errcode = '23514';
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
  -- 3040: a category is on the figure's own organisation, and a new figure takes a live one only. Another
  -- organisation's category and an archived one are refused alike, so neither is revealed. An existing figure keeps
  -- its category, so a category archived later stays on the figures that already name it.
  if tg_op <> 'DELETE' and new.category_id is not null and not exists (
       select 1 from public.work_order_cost_categories c
        where c.id = new.category_id and c.org_id = new.org_id
          and (tg_op <> 'INSERT' or c.archived_at is null)) then
    raise exception 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- The 1170 audit, restated: the category is part of what changed.
create or replace function public.audit_work_order_plan_line() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.work_order_plan_lines := case when tg_op = 'DELETE' then old else new end;
  pick constant text[] := array['section_id', 'discipline_id', 'category_id', 'kind', 'value', 'note'];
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

-- The form RPC runs as its caller, so its insert needs the new column.
grant insert (category_id) on public.work_order_plan_lines to authenticated;

-- Owner ruling 8 for every writer. After a statement inserts, updates or deletes a direct-budget figure, the work
-- order's portions must not exceed its total, and a portion needs a total.
-- A definer, so the check sees every figure of the work order whatever the writer's row access. The advisory lock is
-- the one set_work_order_plan takes: two writers of the same work order check one after the other, and each check reads
-- the other's committed figures. Deferrable: the form RPC defers it to its own end, then checks it at once.
create or replace function public.check_work_order_plan_partition() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row public.work_order_plan_lines := case when tg_op = 'DELETE' then old else new end;
  v_total numeric;
  v_portions numeric;
begin
  -- Every direct-budget write is checked, not only whole-order rows: a figure may move between sections
  -- (UPDATE (section_id), 1170), so the total moved into a section leaves its portions without a total. The kind and
  -- the work order of a figure never change (the row guard), so the old and the new row name the same work order.
  if v_row.kind <> 'direct_budget' then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_row.work_order_id::text, 0));
  select (select t.value from public.work_order_plan_lines t
           where t.work_order_id = v_row.work_order_id and t.kind = 'direct_budget'
             and t.section_id is null and t.discipline_id is null and t.category_id is null),
         (select sum(p.value) from public.work_order_plan_lines p
           where p.work_order_id = v_row.work_order_id and p.kind = 'direct_budget' and p.category_id is not null)
    into v_total, v_portions;
  if v_portions > coalesce(v_total, -1) then
    raise exception 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first' using errcode = '23514';
  end if;
  return null;
end $$;
revoke all on function public.check_work_order_plan_partition() from public, anon, authenticated;
create constraint trigger work_order_plan_lines_partition
  after insert or update or delete on public.work_order_plan_lines
  deferrable initially immediate
  for each row execute function public.check_work_order_plan_partition();

-- set_work_order_plan (2822), restated: a change may name a category, which addresses a portion of the whole-order
-- direct budget. Editor gates, work order scope, limits and refusals are the 2822 ones.
create or replace function public.set_work_order_plan(p_project_id uuid, p_work_order_id uuid, p_changes jsonb)
 returns integer language plpgsql set search_path = public, pg_temp as $$
declare
  v_change jsonb;
  v_kind text;
  v_value text;
  v_note text;
  v_section uuid;
  v_category uuid;
  v_id uuid;
  v_count integer := 0;
  v_total numeric;
  v_portions numeric;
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
  -- 3040: take the work order's partition lock before the first write, the same key the partition trigger takes. Two
  -- forms, or a form and a direct write, then check the partition one after the other, not each against a figure the
  -- other has not written yet. The trigger waits for the end of this form, so the changes may come in any order.
  perform pg_advisory_xact_lock(hashtextextended(p_work_order_id::text, 0));
  set constraints public.work_order_plan_lines_partition deferred;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) not between 1 and 200 then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_changes) x
              where jsonb_typeof(x) <> 'object' or not x ? 'value'
                 or x->>'kind' is null or x->>'kind' not in ('direct_budget', 'indirect_budget', 'equipment_hours', 'crew_hours')
                 or (x ? 'note' and jsonb_typeof(x->'note') not in ('string', 'null'))
                 or (x ? 'section_id' and jsonb_typeof(x->'section_id') not in ('string', 'null'))
                 or jsonb_typeof(x->'value') not in ('string', 'null'))
     or (select count(*) <> count(distinct (x->>'kind', lower(nullif(x->>'section_id', '')), lower(nullif(x->>'category_id', ''))))
           from jsonb_array_elements(p_changes) x) then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  -- 3040: a category names a portion of the whole-order direct budget (owner ruling 7). It is a uuid, it never comes
  -- with a section, and it never comes with another kind. Absent, empty or null means the figure has no category.
  if exists (select 1 from jsonb_array_elements(p_changes) x
              where (x ? 'category_id' and jsonb_typeof(x->'category_id') not in ('string', 'null'))
                 or (nullif(x->>'category_id', '') is not null
                     and (x->>'category_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                          or x->>'kind' <> 'direct_budget'
                          or nullif(x->>'section_id', '') is not null))) then
    raise exception 'invalid plan changes' using errcode = '22023';
  end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_kind := v_change->>'kind';
    v_value := v_change->>'value';
    v_note := v_change->>'note';
    v_section := nullif(v_change->>'section_id', '')::uuid;
    v_category := nullif(v_change->>'category_id', '')::uuid;
    if v_value is not null and v_value !~ '^\d{1,15}(\.\d{1,2})?$' then
      raise exception 'invalid plan figure' using errcode = '23514';
    end if;
    select l.id into v_id from public.work_order_plan_lines l
     where l.org_id = public.auth_org_id() and l.project_id = p_project_id and l.work_order_id = p_work_order_id
       and l.discipline_id is null and l.kind = v_kind and l.section_id is not distinct from v_section
       and l.category_id is not distinct from v_category for update;
    if v_value is null then
      if v_id is not null then
        delete from public.work_order_plan_lines where id = v_id;
        v_count := v_count + 1;
      end if;
    elsif v_id is null then
      -- 3040: a new portion takes a live category of the caller's organisation. Another organisation's category and
      -- an archived one are refused alike.
      if v_category is not null and not exists (
           select 1 from public.work_order_cost_categories c
            where c.id = v_category and c.org_id = public.auth_org_id() and c.archived_at is null) then
        raise exception 'WPVA_PLAN_CATEGORY: choose a live cost category of your organisation' using errcode = '23514';
      end if;
      insert into public.work_order_plan_lines (project_id, work_order_id, section_id, discipline_id, category_id, kind, value, note)
        values (p_project_id, p_work_order_id, v_section, null, v_category, v_kind, v_value::numeric, v_note);
      v_count := v_count + 1;
    else
      update public.work_order_plan_lines set value = v_value::numeric, note = v_note where id = v_id;
      v_count := v_count + 1;
    end if;
  end loop;
  -- 3040, owner ruling 8: the portions never exceed the whole-order direct budget. Checked once every change is
  -- applied, so one form may move the total and the portions together. A refusal raises, and nothing is written.
  -- Portions without a total are refused too: the total is removed only after its portions are.
  select (select t.value from public.work_order_plan_lines t
           where t.org_id = public.auth_org_id() and t.work_order_id = p_work_order_id and t.kind = 'direct_budget'
             and t.section_id is null and t.discipline_id is null and t.category_id is null),
         (select sum(p.value) from public.work_order_plan_lines p
           where p.org_id = public.auth_org_id() and p.work_order_id = p_work_order_id and p.kind = 'direct_budget'
             and p.section_id is null and p.category_id is not null)
    into v_total, v_portions;
  if v_portions > coalesce(v_total, -1) then
    raise exception 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first' using errcode = '23514';
  end if;
  -- Run the deferred trigger checks now, inside the form, and leave the check immediate for the rest of the transaction.
  set constraints public.work_order_plan_lines_partition immediate;
  return v_count;
end $$;
