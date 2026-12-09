-- 2966_closeout_item_dependency.sql — a close-out item waits only for the item it records a dependency on (#3143).
-- 1401 made every required item wait for every earlier required item, so an owner whose item came later sat idle while other
-- roles' items were open. Position now carries no order at all: an item may be done in any order. Where a real dependency
-- exists the organisation records it: an item in the checklist may name one earlier item it waits for, and the copy on an
-- issued work order keeps that link. complete_closeout_item refuses an item whose recorded dependency is not done and accepts
-- every other order; an item that records none is free. Position order and the "next item starts" chain are gone from the
-- body, so every item is current from the issue day.
-- Proven by supabase/tests/2966_closeout_item_dependency.test.sql (and 1400_work_order_closeout.test.sql for the close guard).
-- REVERSE: rollback/2966_closeout_item_dependency_down.sql
-- drops: set_closeout_checklist(jsonb) | "insert into public.closeout_checklist_templates (org_id, position, name, required, target_days, owner_job_role)" | the item now also records the earlier item it waits for (#3143)
-- drops: set_closeout_checklist(jsonb) | "values (v_org, v_pos, btrim(v_item ->> 'name'), coalesce((v_item ->> 'required')::boolean, true), v_days::smallint, v_owner);" | the dependency position is written with the item (#3143)
-- drops: complete_closeout_item(uuid,date) | "v_prev date;" | the earlier-items order rule and its date chain are gone (#3143)
-- drops: complete_closeout_item(uuid,date) | "if v_i.required and exists (select 1 from public.work_order_closeout_items i" | position no longer decides the order (#3143)
-- drops: complete_closeout_item(uuid,date) | "where i.work_order_id = v_i.work_order_id and i.required and i.position < v_i.position and i.done_on is null) then" | position no longer decides the order (#3143)
-- drops: complete_closeout_item(uuid,date) | "raise exception 'complete the earlier close-out items first' using errcode = '55000', detail = 'item-out-of-order';" | replaced by the recorded-dependency refusal (#3143)
-- drops: complete_closeout_item(uuid,date) | "select max(i.done_on) into v_prev from public.work_order_closeout_items i" | the date chain follows the recorded dependency, not the earlier position (#3143)
-- drops: complete_closeout_item(uuid,date) | "where i.work_order_id = v_i.work_order_id and i.required and v_i.required and i.position < v_i.position;" | the date chain follows the recorded dependency, not the earlier position (#3143)
-- drops: complete_closeout_item(uuid,date) | "if p_done_on < coalesce(v_prev, v_i.started_on) then" | replaced by the started-day and dependency-day checks (#3143)
-- drops: complete_closeout_item(uuid,date) | "raise exception 'an item cannot be done before the previous one' using errcode = '22023', detail = 'item-date-invalid';" | the sentence names the item it waits for (#3143)
-- drops: complete_closeout_item(uuid,date) | "if v_i.required then" | no later item starts when one is done; every item is current from the issue day (#3143)
-- drops: complete_closeout_item(uuid,date) | "update public.work_order_closeout_items i set started_on = p_done_on" | no later item starts when one is done (#3143)
-- drops: complete_closeout_item(uuid,date) | "where i.work_order_id = v_i.work_order_id" | no later item starts when one is done (#3143)
-- drops: complete_closeout_item(uuid,date) | "and i.position = (select min(i2.position) from public.work_order_closeout_items i2" | no later item starts when one is done (#3143)
-- drops: complete_closeout_item(uuid,date) | "where i2.work_order_id = v_i.work_order_id and i2.required and i2.position > v_i.position);" | no later item starts when one is done (#3143)

-- ── the organisation's list records one earlier item to wait for, when one exists ─────────────────────────────────────────
alter table public.closeout_checklist_templates
  add column depends_on_position smallint,
  add constraint closeout_checklist_templates_depends_earlier
    check (depends_on_position is null or (depends_on_position >= 1 and depends_on_position < position)),
  add constraint closeout_checklist_templates_depends_fk
    foreign key (org_id, depends_on_position) references public.closeout_checklist_templates (org_id, position);
comment on column public.closeout_checklist_templates.depends_on_position is
  'The list position this item waits for, or null when it waits for nothing. Always an earlier item, so a list cannot wait in a circle.';
-- A work order item's dependency points at another item on the same work order: the issue-time copy is the only writer.
alter table public.work_order_closeout_items
  add column depends_on_id uuid references public.work_order_closeout_items(id) on delete set null;
create index work_order_closeout_items_depends_idx on public.work_order_closeout_items (depends_on_id)
  where depends_on_id is not null;
comment on column public.work_order_closeout_items.depends_on_id is
  'The item on the same work order this one waits for, copied when the work order was issued (#3143); null means it waits for nothing.';

-- ── set_closeout_checklist: an item may name the earlier item it waits for (restated from 2040) ─────────────────────────
create or replace function public.set_closeout_checklist(p_items jsonb) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org  uuid      := public.auth_org_id();
  v_role user_role := public.auth_role();
  v_item jsonb;
  v_pos  int := 0;
  v_days text;
  v_owner text;
  v_dep  text;
  v_dep_pos smallint;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if v_role is null or v_role <> 'Admin' then
    raise exception 'only an Admin can set the organisation''s close-out checklist' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception 'the close-out checklist is a list of at most 20 items' using errcode = '22023', detail = 'items-shape';
  end if;
  -- One list per organisation: serialise concurrent replacements on the organisation row.
  perform 1 from public.organizations o where o.id = v_org for update;
  delete from public.closeout_checklist_templates t where t.org_id = v_org;
  for v_item in select x from jsonb_array_elements(p_items) x loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_item) <> 'object' or coalesce(btrim(v_item ->> 'name'), '') = '' or length(btrim(v_item ->> 'name')) > 120 then
      raise exception 'every close-out item needs a name of 1 to 120 characters' using errcode = '23514', detail = 'item-name-invalid';
    end if;
    v_days := nullif(btrim(v_item ->> 'target_days'), '');
    if v_days is not null and (v_days !~ '^[0-9]{1,3}$' or v_days::int not between 1 and 365) then
      raise exception 'COT_TARGET_DAYS: a target is a whole number of days from 1 to 365' using errcode = '23514', detail = 'item-target-invalid';
    end if;
    v_owner := nullif(btrim(coalesce(v_item ->> 'owner_job_role', '')), '');
    if v_owner is not null and public.built_in_role_base(v_owner) is null then
      raise exception 'COT_OWNER_ROLE: the owner is not a job role' using errcode = '23514', detail = 'item-owner-invalid';
    end if;
    -- #3143: an item waits at most on one earlier item; a later position would make the list wait in a circle.
    v_dep := nullif(btrim(coalesce(v_item ->> 'depends_on', '')), '');
    if v_dep is null then
      v_dep_pos := null;
    elsif v_dep !~ '^[0-9]{1,2}$' or v_dep::int < 1 or v_dep::int >= v_pos then
      raise exception 'an item can wait only for an earlier item in the list' using errcode = '23514', detail = 'item-depends-invalid';
    else
      v_dep_pos := v_dep::smallint;
    end if;
    insert into public.closeout_checklist_templates (org_id, position, name, required, target_days, owner_job_role, depends_on_position)
    values (v_org, v_pos, btrim(v_item ->> 'name'), coalesce((v_item ->> 'required')::boolean, true), v_days::smallint, v_owner, v_dep_pos);
  end loop;
  perform public.log_audit('closeout_checklist.set', v_org, auth.uid(), v_org, jsonb_build_object('items', v_pos));
  return v_pos;
end; $$;

-- ── instantiate_work_order_closeout_items: copy the dependency onto the issued work order (restated from 2040) ──────────
create or replace function public.instantiate_work_order_closeout_items() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.work_order_closeout_items (org_id, work_order_id, project_id, position, name, required, started_on, target_days, due_on, owner_job_role)
  select new.org_id, new.id, new.project_id, t.position, t.name, t.required,
         public.native_org_today(new.org_id),   -- every item is current from the issue day; the order no longer chains them
         t.target_days,
         public.native_org_today(new.org_id) + t.target_days,   -- calendar days from the issue day; null target gives null
         t.owner_job_role
    from public.closeout_checklist_templates t
   where t.org_id = new.org_id;
  -- #3143: the dependency is copied by list position once every item exists; a list without one leaves every item free.
  update public.work_order_closeout_items c
     set depends_on_id = d.id
    from public.closeout_checklist_templates t
    join public.work_order_closeout_items d on d.work_order_id = new.id and d.position = t.depends_on_position
   where t.org_id = new.org_id and t.depends_on_position is not null
     and c.work_order_id = new.id and c.position = t.position;
  return new;
end; $$;

-- ── complete_closeout_item: only the recorded dependency holds an item back (restated from 1401) ───────────────────────
create or replace function public.complete_closeout_item(p_item uuid, p_done_on date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_i    public.work_order_closeout_items;
  v_dep  public.work_order_closeout_items;
begin
  perform public.assert_not_light();  -- 1480 added this line at run time to the earlier body; the rewrite keeps it
  perform public.assert_is_active_member();
  if p_item is null then raise exception 'close-out item not found' using errcode = 'P0002'; end if;
  v_i := public.lock_closeout_item(p_item);
  -- #3143: the item's own recorded dependency decides the order. An item that records none, and every other item around it,
  -- may be done at any time: position and requiredness hold nothing back.
  if v_i.depends_on_id is not null then
    select * into v_dep from public.work_order_closeout_items i where i.id = v_i.depends_on_id;
    if v_dep.done_on is null then
      raise exception 'this close-out item waits for another item' using errcode = '55000', detail = 'item-blocked';
    end if;
  end if;
  if v_i.document_id is null then
    raise exception 'attach a document before marking this item done' using errcode = '55000', detail = 'item-document-missing';
  end if;
  if p_done_on is null or p_done_on > public.native_org_today(v_i.org_id) then
    raise exception 'the done date cannot be in the future' using errcode = '22023', detail = 'item-date-invalid';
  end if;
  if v_dep.done_on is not null and p_done_on < v_dep.done_on then
    raise exception 'an item cannot be done before the item it waits for' using errcode = '22023', detail = 'item-date-invalid';
  end if;
  -- An item issued under the earlier order rule may carry no start day: it counts as started.
  if v_i.started_on is not null and p_done_on < v_i.started_on then
    raise exception 'an item cannot be done before it started' using errcode = '22023', detail = 'item-date-invalid';
  end if;
  update public.work_order_closeout_items i
     set done_on = p_done_on, done_by = auth.uid(), done_at = now(),
         -- an item with no start day takes the checklist's issue day (its earliest start), never after the done day
         started_on = coalesce(i.started_on, least(p_done_on,
           coalesce((select min(o.started_on) from public.work_order_closeout_items o where o.work_order_id = v_i.work_order_id), p_done_on)))
   where i.id = v_i.id;
  perform public.log_audit('closeout_item.complete', v_i.org_id, auth.uid(), v_i.work_order_id,
    jsonb_build_object('item_id', v_i.id, 'position', v_i.position, 'done_on', p_done_on));
end; $$;
revoke all on function public.complete_closeout_item(uuid, date) from public, anon;
grant execute on function public.complete_closeout_item(uuid, date) to authenticated, service_role;

-- #3143: under the earlier rule a later item started only when the one before it was done, so open checklists carry
-- items with no start day. Every open item is now current: it takes its work order's issue day (the earliest start
-- day on that checklist) and the due day that follows from its target days.
update public.work_order_closeout_items c
   set started_on = f.first_start,
       due_on = coalesce(c.due_on, f.first_start + c.target_days)
  from (select work_order_id, min(started_on) as first_start
          from public.work_order_closeout_items group by work_order_id) f
 where c.work_order_id = f.work_order_id
   and c.started_on is null and c.done_on is null and f.first_start is not null;
