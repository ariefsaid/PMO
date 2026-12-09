-- Reverses 2966_closeout_item_dependency.sql: restores the three bodies from 2040 and 1401 and drops the dependency columns.
-- The previous behaviour is back: every required item waits for the earlier required items, and a done required item starts
-- the next one.
create or replace function public.set_closeout_checklist(p_items jsonb) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org  uuid      := public.auth_org_id();
  v_role user_role := public.auth_role();
  v_item jsonb;
  v_pos  int := 0;
  v_days text;
  v_owner text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_role is null or v_role <> 'Admin' then
    raise exception 'only an Admin can set the organisation''s close-out checklist' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception 'the close-out checklist is a list of at most 20 items' using errcode = '22023', detail = 'items-shape';
  end if;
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
    insert into public.closeout_checklist_templates (org_id, position, name, required, target_days, owner_job_role)
    values (v_org, v_pos, btrim(v_item ->> 'name'), coalesce((v_item ->> 'required')::boolean, true), v_days::smallint, v_owner);
  end loop;
  perform public.log_audit('closeout_checklist.set', v_org, auth.uid(), v_org, jsonb_build_object('items', v_pos));
  return v_pos;
end; $$;

create or replace function public.instantiate_work_order_closeout_items() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.work_order_closeout_items (org_id, work_order_id, project_id, position, name, required, started_on, target_days, due_on, owner_job_role)
  select new.org_id, new.id, new.project_id, t.position, t.name, t.required,
         public.native_org_today(new.org_id),
         t.target_days,
         public.native_org_today(new.org_id) + t.target_days,
         t.owner_job_role
    from public.closeout_checklist_templates t
   where t.org_id = new.org_id;
  return new;
end; $$;

create or replace function public.complete_closeout_item(p_item uuid, p_done_on date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_i    public.work_order_closeout_items;
  v_prev date;
begin
  if p_item is null then raise exception 'close-out item not found' using errcode = 'P0002'; end if;
  v_i := public.lock_closeout_item(p_item);
  if v_i.required and exists (select 1 from public.work_order_closeout_items i
              where i.work_order_id = v_i.work_order_id and i.required and i.position < v_i.position and i.done_on is null) then
    raise exception 'complete the earlier close-out items first' using errcode = '55000', detail = 'item-out-of-order';
  end if;
  if v_i.document_id is null then
    raise exception 'attach a document before marking this item done' using errcode = '55000', detail = 'item-document-missing';
  end if;
  if p_done_on is null or p_done_on > public.native_org_today(v_i.org_id) then
    raise exception 'the done date cannot be in the future' using errcode = '22023', detail = 'item-date-invalid';
  end if;
  select max(i.done_on) into v_prev from public.work_order_closeout_items i
   where i.work_order_id = v_i.work_order_id and i.required and v_i.required and i.position < v_i.position;
  if p_done_on < coalesce(v_prev, v_i.started_on) then
    raise exception 'an item cannot be done before the previous one' using errcode = '22023', detail = 'item-date-invalid';
  end if;
  update public.work_order_closeout_items i
     set done_on = p_done_on, done_by = auth.uid(), done_at = now()
   where i.id = v_i.id;
  if v_i.required then
    update public.work_order_closeout_items i set started_on = p_done_on
     where i.work_order_id = v_i.work_order_id
       and i.position = (select min(i2.position) from public.work_order_closeout_items i2
                          where i2.work_order_id = v_i.work_order_id and i2.required and i2.position > v_i.position);
  end if;
  perform public.log_audit('closeout_item.complete', v_i.org_id, auth.uid(), v_i.work_order_id,
    jsonb_build_object('item_id', v_i.id, 'position', v_i.position, 'done_on', p_done_on));
end; $$;

drop index if exists public.work_order_closeout_items_depends_idx;
alter table public.work_order_closeout_items drop column if exists depends_on_id;
alter table public.closeout_checklist_templates
  drop constraint if exists closeout_checklist_templates_depends_fk,
  drop constraint if exists closeout_checklist_templates_depends_earlier,
  drop column if exists depends_on_position;
