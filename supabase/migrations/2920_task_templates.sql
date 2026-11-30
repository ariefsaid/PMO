-- 2920_task_templates.sql — #3194: an organisation's reusable groups of tasks (task templates), saved whole by an Admin.
-- Spec docs/specs/task-templates.spec.md (FR-TTPL-001..007), plan docs/plans/2026-11-29-task-templates.md (slice 1).
-- Rollback: supabase/migrations/rollback/2920_task_templates_down.sql. Proven by supabase/tests/2920_task_templates.test.sql.
-- No client write grant on the three tables: writes go only through set_task_template / archive_task_template (Admin,
-- whole payload validated before anything is written). Reads: active, non-light members of the organisation; archived
-- templates only to the Admin. Applying a template is 2921; automatic triggers and the standard checks are 2922.

create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  name text not null check (char_length(btrim(name)) between 1 and 120),
  record_type text not null check (record_type in ('project','work_order','purchase','claim')),
  auto_event text check (auto_event in ('work_order_captured','project_created')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_templates_event_fits check (auto_event is null
    or (auto_event = 'work_order_captured' and record_type = 'work_order')
    or (auto_event = 'project_created' and record_type = 'project'))
);
create unique index task_templates_active_name on public.task_templates (org_id, lower(btrim(name))) where archived_at is null;
create index task_templates_auto_event_idx on public.task_templates (org_id, auto_event) where auto_event is not null and archived_at is null;

create table public.task_template_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  template_id uuid not null references public.task_templates(id) on delete cascade,
  parent_item_id uuid references public.task_template_items(id) on delete cascade,
  position integer not null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text check (description is null or char_length(description) <= 2000),
  owner_kind text not null default 'none' check (owner_kind in ('none','field','job_role')),
  owner_field text,
  owner_job_role text,
  anchor text,
  start_offset_days integer check (start_offset_days between -365 and 365),
  duration_days integer check (duration_days between 0 and 365),
  constraint task_template_items_owner_shape check ((owner_kind = 'field') = (owner_field is not null)
                                                    and (owner_kind = 'job_role') = (owner_job_role is not null)),
  constraint task_template_items_timing_shape check ((anchor is null) = (start_offset_days is null)
                                                     and (anchor is null) = (duration_days is null))
);
create index task_template_items_template_idx on public.task_template_items (template_id, position);
create index task_template_items_parent_idx on public.task_template_items (parent_item_id) where parent_item_id is not null;

create table public.task_template_item_dependencies (
  item_id uuid not null references public.task_template_items(id) on delete cascade,
  depends_on_item_id uuid not null references public.task_template_items(id) on delete cascade,
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  primary key (item_id, depends_on_item_id),
  check (item_id <> depends_on_item_id)
);
create index task_template_item_dependencies_on_idx on public.task_template_item_dependencies (depends_on_item_id);

create trigger task_templates_stamp_org_id before insert on public.task_templates
  for each row execute function public.stamp_org_id();
create trigger task_template_items_stamp_org_id before insert on public.task_template_items
  for each row execute function public.stamp_org_id();
create trigger task_template_item_dependencies_stamp_org_id before insert on public.task_template_item_dependencies
  for each row execute function public.stamp_org_id();

alter table public.task_templates enable row level security;
alter table public.task_templates force row level security;
alter table public.task_template_items enable row level security;
alter table public.task_template_items force row level security;
alter table public.task_template_item_dependencies enable row level security;
alter table public.task_template_item_dependencies force row level security;

-- Read: an active, non-light member of the organisation sees its active templates; an archived one only the Admin.
create policy task_templates_select on public.task_templates for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and not (select public.actor_is_light())
         and (archived_at is null or (select public.auth_role()) = 'Admin'));
-- Items and dependencies follow their template's visibility (the subquery is itself under task_templates_select).
create policy task_template_items_select on public.task_template_items for select to authenticated
  using (org_id = (select public.auth_org_id())
         and exists (select 1 from public.task_templates t where t.id = task_template_items.template_id));
create policy task_template_item_dependencies_select on public.task_template_item_dependencies for select to authenticated
  using (org_id = (select public.auth_org_id())
         and exists (select 1 from public.task_template_items i where i.id = task_template_item_dependencies.item_id));
-- A field account reads none of them: the standard restrictive guard every org table carries (2711 sweep).
create policy light_account_deny_select on public.task_templates as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy light_account_deny_select on public.task_template_items as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy light_account_deny_select on public.task_template_item_dependencies as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);

revoke all on public.task_templates, public.task_template_items, public.task_template_item_dependencies from public, anon, authenticated;
grant select on public.task_templates, public.task_template_items, public.task_template_item_dependencies to authenticated;
grant all on public.task_templates, public.task_template_items, public.task_template_item_dependencies to service_role;

-- The person and date fields each record type exposes (owner rule and anchor), one place for save and apply.
create function public.task_template_record_fields(p_record_type text)
  returns table (kind text, key text) language sql immutable set search_path = public, pg_temp as $$
  select v.kind, v.key from (values
    ('project','person','project_manager'),('project','person','deputy_project_manager'),
    ('project','date','start'),('project','date','end'),('project','date','contract_date'),('project','date','applied'),
    ('work_order','person','responsible_person'),('work_order','person','project_manager'),
    ('work_order','date','order_date'),('work_order','date','start'),('work_order','date','end'),('work_order','date','applied'),
    ('purchase','person','requester'),('purchase','person','project_manager'),('purchase','date','applied'),
    ('claim','person','creator'),('claim','person','project_manager'),('claim','date','applied')
  ) v(rt, kind, key) where v.rt = p_record_type
$$;
revoke all on function public.task_template_record_fields(text) from public, anon;
grant execute on function public.task_template_record_fields(text) to authenticated, service_role;

-- Save one template whole. p_id null = new. Payload:
-- {name, record_type, auto_event, items:[{key, parent_key, name, description, owner:{kind, field|job_role},
--   timing:{anchor, start_offset_days, duration_days}|null, depends_on:[key]}]}
-- Items are re-created on every save: nothing points at them (created tasks are copies, FR-TTPL-007).
create function public.set_task_template(p_id uuid, p_payload jsonb) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_rt text; v_name text; v_event text; v_items jsonb; v_el jsonb; v_n integer := 0; v_key text; v_parent text;
  v_keys jsonb := '{}'::jsonb;   -- key -> line number
  v_top jsonb := '{}'::jsonb;    -- key -> true when top-level
  v_edges jsonb := '[]'::jsonb;  -- [[from_key, to_key]]
  v_dep jsonb; v_owner jsonb; v_timing jsonb; v_cycle integer; v_id uuid; v_map jsonb := '{}'::jsonb; v_item uuid;
begin
  perform public.assert_not_light();
  if v_org is null or auth.uid() is null or not public.is_active_member()
     or public.auth_role() is distinct from 'Admin' then                                                 -- mut:ttpl_admin_only
    raise exception 'only an administrator can edit task templates' using errcode = '42501';
  end if;
  if p_id is not null and not exists (select 1 from public.task_templates t where t.id = p_id and t.org_id = v_org) then
    raise exception 'TTPL_TEMPLATE: this template does not exist' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'TTPL_TEMPLATE: the template must be an object' using errcode = '22023';
  end if;
  v_name := btrim(p_payload ->> 'name');
  v_rt := p_payload ->> 'record_type';
  v_event := nullif(p_payload ->> 'auto_event', '');
  v_items := p_payload -> 'items';
  if jsonb_typeof(p_payload -> 'name') is distinct from 'string' or char_length(v_name) not between 1 and 120 then
    raise exception 'TTPL_TEMPLATE: the name must be 1 to 120 characters' using errcode = '22023';
  end if;
  if v_rt is null or v_rt not in ('project','work_order','purchase','claim') then
    raise exception 'TTPL_TEMPLATE: the record type must be project, work_order, purchase or claim' using errcode = '22023';
  end if;
  if v_event is not null and not ((v_event = 'work_order_captured' and v_rt = 'work_order')
                                  or (v_event = 'project_created' and v_rt = 'project')) then
    raise exception 'TTPL_TEMPLATE: this trigger does not fit the record type' using errcode = '22023';
  end if;
  if exists (select 1 from public.task_templates t where t.org_id = v_org and t.archived_at is null
              and lower(btrim(t.name)) = lower(v_name) and t.id is distinct from p_id) then
    raise exception 'TTPL_TEMPLATE: another active template has this name' using errcode = '22023';
  end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) not between 1 and 50 then
    raise exception 'TTPL_TEMPLATE: a template holds 1 to 50 tasks' using errcode = '22023';
  end if;

  -- Pass 1: keys, names, owners, timing.
  for v_el in select * from jsonb_array_elements(v_items) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_el) <> 'object' or jsonb_typeof(v_el -> 'key') is distinct from 'string' or btrim(v_el ->> 'key') = '' then
      raise exception 'TTPL_TEMPLATE: line %: every task needs a key', v_n using errcode = '22023';
    end if;
    v_key := v_el ->> 'key';
    if v_keys ? v_key then
      raise exception 'TTPL_TEMPLATE: line %: the key is repeated', v_n using errcode = '22023';
    end if;
    v_keys := v_keys || jsonb_build_object(v_key, v_n);
    if jsonb_typeof(v_el -> 'name') is distinct from 'string' or char_length(btrim(v_el ->> 'name')) not between 1 and 200 then
      raise exception 'TTPL_TEMPLATE: line %: the task name must be 1 to 200 characters', v_n using errcode = '22023';
    end if;
    if v_el ? 'description' and v_el -> 'description' <> 'null'::jsonb
       and (jsonb_typeof(v_el -> 'description') <> 'string' or char_length(v_el ->> 'description') > 2000) then
      raise exception 'TTPL_TEMPLATE: line %: the description is at most 2000 characters', v_n using errcode = '22023';
    end if;
    if nullif(v_el ->> 'parent_key', '') is null then
      v_top := v_top || jsonb_build_object(v_key, true);
    end if;
    v_owner := coalesce(v_el -> 'owner', '{"kind":"none"}'::jsonb);
    if jsonb_typeof(v_owner) <> 'object' or coalesce(v_owner ->> 'kind', '') not in ('none','field','job_role')
       or (v_owner ->> 'kind' = 'field' and not exists (select 1 from public.task_template_record_fields(v_rt) f
                                                          where f.kind = 'person' and f.key = v_owner ->> 'field'))
       or (v_owner ->> 'kind' = 'job_role' and (public.built_in_role_base(v_owner ->> 'job_role') is null
                                                 or public.is_light_role_key(v_owner ->> 'job_role'))) then     -- mut:ttpl_no_light_owner
      raise exception 'TTPL_TEMPLATE: line %: the owner must be a person field of this record type or a job role', v_n using errcode = '22023';
    end if;
    v_timing := v_el -> 'timing';
    if v_timing is not null and v_timing <> 'null'::jsonb
       and (jsonb_typeof(v_timing) <> 'object'
            or not exists (select 1 from public.task_template_record_fields(v_rt) f where f.kind = 'date' and f.key = v_timing ->> 'anchor')
            or jsonb_typeof(v_timing -> 'start_offset_days') is distinct from 'number'
            or (v_timing ->> 'start_offset_days') !~ '^-?[0-9]+$' or (v_timing ->> 'start_offset_days')::integer not between -365 and 365
            or jsonb_typeof(v_timing -> 'duration_days') is distinct from 'number'
            or (v_timing ->> 'duration_days') !~ '^[0-9]+$' or (v_timing ->> 'duration_days')::integer not between 0 and 365) then
      raise exception 'TTPL_TEMPLATE: line %: timing needs a date of this record type, a start of -365 to 365 days and a duration of 0 to 365 days', v_n
        using errcode = '22023';
    end if;
  end loop;

  -- Pass 2: parents (one level) and dependencies (keys of this template, not itself).
  v_n := 0;
  for v_el in select * from jsonb_array_elements(v_items) loop
    v_n := v_n + 1;
    v_key := v_el ->> 'key';
    v_parent := nullif(v_el ->> 'parent_key', '');
    if v_parent is not null and (v_parent = v_key or not (v_top ? v_parent)) then                          -- mut:ttpl_one_level
      raise exception 'TTPL_TEMPLATE: line %: a subtask can sit only under a top-level task', v_n using errcode = '22023';
    end if;
    if v_el ? 'depends_on' and v_el -> 'depends_on' <> 'null'::jsonb then
      if jsonb_typeof(v_el -> 'depends_on') <> 'array' then
        raise exception 'TTPL_TEMPLATE: line %: depends_on must be a list of task keys', v_n using errcode = '22023';
      end if;
      for v_dep in select * from jsonb_array_elements(v_el -> 'depends_on') loop
        if jsonb_typeof(v_dep) <> 'string' or not (v_keys ? (v_dep #>> '{}')) then
          raise exception 'TTPL_TEMPLATE: line %: a dependency names a task not in this template', v_n using errcode = '22023';
        end if;
        if v_dep #>> '{}' = v_key then
          raise exception 'TTPL_TEMPLATE: line %: a task cannot depend on itself', v_n using errcode = '22023';
        end if;
        v_edges := v_edges || jsonb_build_array(jsonb_build_array(v_key, v_dep #>> '{}'));
      end loop;
    end if;
  end loop;

  -- Cycle: walk the dependency graph from every task; reaching the start again is a cycle (UNION stops the walk).
  with recursive e(f, t) as (select x ->> 0, x ->> 1 from jsonb_array_elements(v_edges) x),
       walk(start, cur) as (select f, t from e union select w.start, e.t from walk w join e on e.f = w.cur)
  select min((v_keys ->> start)::integer) into v_cycle from walk where start = cur;                       -- mut:ttpl_cycle
  if v_cycle is not null then
    raise exception 'TTPL_TEMPLATE: line %: these dependencies form a cycle', v_cycle using errcode = '22023';
  end if;

  -- Write.
  if p_id is null then
    insert into public.task_templates (org_id, name, record_type, auto_event)
    values (v_org, v_name, v_rt, v_event) returning id into v_id;
  else
    v_id := p_id;
    update public.task_templates set name = v_name, record_type = v_rt, auto_event = v_event, updated_at = now()
     where id = v_id and org_id = v_org;
    delete from public.task_template_items where template_id = v_id;
  end if;
  v_n := 0;
  for v_el in select * from jsonb_array_elements(v_items) loop
    v_n := v_n + 1;
    v_owner := coalesce(v_el -> 'owner', '{"kind":"none"}'::jsonb);
    v_timing := nullif(v_el -> 'timing', 'null'::jsonb);
    insert into public.task_template_items (org_id, template_id, position, name, description, owner_kind, owner_field,
                                            owner_job_role, anchor, start_offset_days, duration_days)
    values (v_org, v_id, v_n, btrim(v_el ->> 'name'), nullif(v_el ->> 'description', ''), v_owner ->> 'kind',
            case when v_owner ->> 'kind' = 'field' then v_owner ->> 'field' end,
            case when v_owner ->> 'kind' = 'job_role' then v_owner ->> 'job_role' end,
            v_timing ->> 'anchor', (v_timing ->> 'start_offset_days')::integer, (v_timing ->> 'duration_days')::integer)
    returning id into v_item;
    v_map := v_map || jsonb_build_object(v_el ->> 'key', v_item);
  end loop;
  update public.task_template_items i set parent_item_id = (v_map ->> (x.el ->> 'parent_key'))::uuid
    from jsonb_array_elements(v_items) x(el)
   where i.id = (v_map ->> (x.el ->> 'key'))::uuid and nullif(x.el ->> 'parent_key', '') is not null;
  insert into public.task_template_item_dependencies (item_id, depends_on_item_id, org_id)
  select distinct (v_map ->> (x ->> 0))::uuid, (v_map ->> (x ->> 1))::uuid, v_org from jsonb_array_elements(v_edges) x;
  return v_id;
end $$;
revoke all on function public.set_task_template(uuid, jsonb) from public, anon;
grant execute on function public.set_task_template(uuid, jsonb) to authenticated, service_role;

create function public.archive_task_template(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  if public.auth_org_id() is null or auth.uid() is null or not public.is_active_member()
     or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an administrator can edit task templates' using errcode = '42501';
  end if;
  update public.task_templates set archived_at = coalesce(archived_at, now()), updated_at = now()
   where id = p_id and org_id = public.auth_org_id();
  if not found then
    raise exception 'TTPL_TEMPLATE: this template does not exist' using errcode = '22023';
  end if;
end $$;
revoke all on function public.archive_task_template(uuid) from public, anon;
grant execute on function public.archive_task_template(uuid) to authenticated, service_role;
