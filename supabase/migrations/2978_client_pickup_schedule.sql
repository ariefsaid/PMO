-- A scheduled client pickup keeps the existing task and its due date on the call-off.
alter table public.client_requisitions
  add column pickup_on date,
  -- No foreign key on purpose: a key to tasks would place the call-off tables below a purchase, under the
  -- Operational Manager purchase rule (2952). csr_schedule_pickup checks the task; a deleted task leaves a stale id.
  add column pickup_task_id uuid;

-- A slip label includes the paper type and the full 200-character reference.
alter table public.stock_document_files drop constraint stock_document_files_label_check;
alter table public.stock_document_files add constraint stock_document_files_label_check
  check (label is null or length(btrim(label)) between 1 and 250);

create function public.csr_schedule_pickup(p_requisition_id uuid, p_pickup_on date, p_task_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid; r public.client_requisitions;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform public.assert_feature_on(v_org, 'stock');
  select * into r from public.client_requisitions x where x.id = p_requisition_id and x.org_id = v_org for update;
  if not found then raise exception 'CSR_NOT_FOUND: the requisition is not in your organisation' using errcode = 'P0001'; end if;
  perform public.csr_assert_author(r.created_by);
  if r.status <> 'open' then raise exception 'CSR_NOT_OPEN: only an open requisition takes a pickup' using errcode = 'P0001'; end if;
  if exists (select 1 from public.work_orders w where w.id = r.work_order_id and w.status not in ('Draft', 'Issued')) then
    raise exception 'CSR_WORK_ORDER: the work order is closed or cancelled' using errcode = 'P0001'; end if;
  if p_pickup_on is null or p_task_id is null or not exists (
    select 1 from public.tasks t join public.profiles p on p.id = t.assignee_id and p.org_id = v_org
    where t.id = p_task_id and t.org_id = v_org and t.project_id = r.project_id
      and t.created_by = auth.uid() and p.status = 'active' and p.built_in_role = 'storekeeper' and t.end_date = p_pickup_on
  ) then raise exception 'CSR_INVALID: the pickup needs your task for this project and date' using errcode = 'P0001'; end if;
  if r.pickup_task_id is not null and (r.pickup_task_id <> p_task_id or r.pickup_on <> p_pickup_on) then
    raise exception 'CSR_INVALID: a pickup is already scheduled' using errcode = 'P0001'; end if;
  update public.client_requisitions set pickup_on = p_pickup_on, pickup_task_id = p_task_id, updated_at = now() where id = r.id;
end $$;
revoke all on function public.csr_schedule_pickup(uuid, date, uuid) from public, anon;
grant execute on function public.csr_schedule_pickup(uuid, date, uuid) to authenticated;
