-- 3039_work_order_cost_categories.sql — org-owned work-order cost category catalogue foundation.
-- Organisation Admins add, rename, archive and restore their own variable cost categories through
-- guarded SECURITY DEFINER RPCs. Active non-light members read only their own organisation's list.
-- Stable UUID id and code, DB-assigned org_id, live code/name uniqueness, soft archive with restore,
-- audit events, and a strictly advancing updated_at version for stale-write refusals.
-- No starter rows, no mapping to budget_category, no plan/posting/business-data change.
-- Rollback: supabase/migrations/rollback/3039_work_order_cost_categories_down.sql
-- Proven by supabase/tests/3039_work_order_cost_categories.test.sql.

create table public.work_order_cost_categories (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null default coalesce(public.auth_org_id(), '00000000-0000-0000-0000-000000000001')
                references public.organizations(id) on delete cascade,
  code        text not null check (char_length(btrim(code)) between 1 and 20),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One live code and one live name per organisation, trimmed and case-insensitive.
-- Archived rows keep their historical identifiers and do not block an active reuse.
create unique index work_order_cost_categories_code_live
  on public.work_order_cost_categories (org_id, lower(btrim(code))) where archived_at is null;
create unique index work_order_cost_categories_name_live
  on public.work_order_cost_categories (org_id, lower(btrim(name))) where archived_at is null;
create index work_order_cost_categories_org_idx
  on public.work_order_cost_categories (org_id, name);

create trigger work_order_cost_categories_stamp_org_id before insert on public.work_order_cost_categories
  for each row execute function public.stamp_org_id();

-- Identity is immutable; every update gets a strictly higher server version even inside one transaction.
create function public.work_order_cost_categories_touch_updated_at() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if new.id is distinct from old.id or new.org_id is distinct from old.org_id or new.code is distinct from old.code then
    raise exception 'work order cost category identity is immutable' using errcode = '42501';
  end if;
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end $$;
revoke all on function public.work_order_cost_categories_touch_updated_at() from public, anon, authenticated;
create trigger work_order_cost_categories_touch_updated_at before update on public.work_order_cost_categories
  for each row execute function public.work_order_cost_categories_touch_updated_at();

alter table public.work_order_cost_categories enable row level security;
alter table public.work_order_cost_categories force row level security;

-- Active members of the owning organisation read live and archived rows; light accounts read none.
create policy work_order_cost_categories_select on public.work_order_cost_categories for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member()));
create policy light_account_deny_select on public.work_order_cost_categories as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);

revoke all on public.work_order_cost_categories from public, anon, authenticated;
grant select on public.work_order_cost_categories to authenticated;
grant all on public.work_order_cost_categories to service_role;

-- Add one category. Admin only; the organisation always comes from the caller.
create function public.create_work_order_cost_category(p_code text, p_name text)
returns public.work_order_cost_categories
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_code text := btrim(coalesce(p_code, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.work_order_cost_categories%rowtype;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or v_uid is null or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin can manage work order cost categories' using errcode = '42501';
  end if;
  if char_length(v_code) not between 1 and 20 then
    raise exception 'code must be 1 to 20 characters' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'name must be 1 to 120 characters' using errcode = '22023';
  end if;
  if exists (select 1 from public.work_order_cost_categories c
              where c.org_id = v_org and c.archived_at is null
                and lower(btrim(c.code)) = lower(v_code)) then
    raise exception 'an active work order cost category already uses this code' using errcode = '23505';
  end if;
  if exists (select 1 from public.work_order_cost_categories c
              where c.org_id = v_org and c.archived_at is null
                and lower(btrim(c.name)) = lower(v_name)) then
    raise exception 'an active work order cost category already uses this name' using errcode = '23505';
  end if;
  begin
    insert into public.work_order_cost_categories (org_id, code, name)
      values (v_org, v_code, v_name)
      returning * into v_row;
  exception when unique_violation then
    raise exception 'an active work order cost category already uses this code or name' using errcode = '23505';
  end;
  perform public.log_audit('work_order_cost_category.create', v_org, v_uid, v_row.id,
    jsonb_build_object('code', v_row.code, 'name', v_row.name));
  return v_row;
end $$;
revoke all on function public.create_work_order_cost_category(text, text) from public, anon;
grant execute on function public.create_work_order_cost_category(text, text) to authenticated;

-- Rename if the caller observed the current updated_at version.
create function public.rename_work_order_cost_category_if_current(
  p_id uuid, p_expected_updated_at timestamp with time zone, p_name text
)
returns public.work_order_cost_categories
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_old_name text;
  v_row public.work_order_cost_categories%rowtype;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or v_uid is null or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin can manage work order cost categories' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'work order cost category id is required' using errcode = '22023';
  end if;
  if p_expected_updated_at is null then
    raise exception 'expected updated_at is required' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'name must be 1 to 120 characters' using errcode = '22023';
  end if;
  select * into v_row from public.work_order_cost_categories
   where id = p_id and org_id = v_org
   for update;
  if not found then
    raise exception 'work order cost category not found' using errcode = 'P0002';
  end if;
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'work order cost category changed' using errcode = '40001';
  end if;
  if v_row.name = v_name then
    return v_row;
  end if;
  if exists (select 1 from public.work_order_cost_categories c
              where c.org_id = v_org and c.archived_at is null and c.id <> p_id
                and lower(btrim(c.name)) = lower(v_name)) then
    raise exception 'an active work order cost category already uses this name' using errcode = '23505';
  end if;
  v_old_name := v_row.name;
  begin
    update public.work_order_cost_categories
       set name = v_name
     where id = p_id and org_id = v_org
    returning * into v_row;
  exception when unique_violation then
    raise exception 'an active work order cost category already uses this name' using errcode = '23505';
  end;
  perform public.log_audit('work_order_cost_category.rename', v_org, v_uid, p_id,
    jsonb_build_object('code', v_row.code, 'from_name', v_old_name, 'to_name', v_row.name));
  return v_row;
end $$;
revoke all on function public.rename_work_order_cost_category_if_current(uuid, timestamp with time zone, text) from public, anon;
grant execute on function public.rename_work_order_cost_category_if_current(uuid, timestamp with time zone, text) to authenticated;

-- Archive or restore if the caller observed the current updated_at version.
create function public.set_work_order_cost_category_archived_if_current(
  p_id uuid, p_expected_updated_at timestamp with time zone, p_archived boolean
)
returns public.work_order_cost_categories
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_row public.work_order_cost_categories%rowtype;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or v_uid is null or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin can manage work order cost categories' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'work order cost category id is required' using errcode = '22023';
  end if;
  if p_expected_updated_at is null then
    raise exception 'expected updated_at is required' using errcode = '22023';
  end if;
  if p_archived is null then
    raise exception 'archived state is required' using errcode = '22023';
  end if;
  select * into v_row from public.work_order_cost_categories
   where id = p_id and org_id = v_org
   for update;
  if not found then
    raise exception 'work order cost category not found' using errcode = 'P0002';
  end if;
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'work order cost category changed' using errcode = '40001';
  end if;
  if p_archived and v_row.archived_at is not null then
    return v_row;
  end if;
  if not p_archived and v_row.archived_at is null then
    return v_row;
  end if;
  if p_archived then
    update public.work_order_cost_categories
       set archived_at = now()
     where id = p_id and org_id = v_org
    returning * into v_row;
    perform public.log_audit('work_order_cost_category.archive', v_org, v_uid, p_id,
      jsonb_build_object('code', v_row.code, 'name', v_row.name));
  else
    if exists (select 1 from public.work_order_cost_categories c
                where c.org_id = v_org and c.archived_at is null and c.id <> p_id
                  and lower(btrim(c.code)) = lower(btrim(v_row.code))) then
      raise exception 'an active work order cost category already uses this code' using errcode = '23505';
    end if;
    if exists (select 1 from public.work_order_cost_categories c
                where c.org_id = v_org and c.archived_at is null and c.id <> p_id
                  and lower(btrim(c.name)) = lower(btrim(v_row.name))) then
      raise exception 'an active work order cost category already uses this name' using errcode = '23505';
    end if;
    begin
      update public.work_order_cost_categories
         set archived_at = null
       where id = p_id and org_id = v_org
      returning * into v_row;
    exception when unique_violation then
      raise exception 'an active work order cost category already uses this code or name' using errcode = '23505';
    end;
    perform public.log_audit('work_order_cost_category.restore', v_org, v_uid, p_id,
      jsonb_build_object('code', v_row.code, 'name', v_row.name));
  end if;
  return v_row;
end $$;
revoke all on function public.set_work_order_cost_category_archived_if_current(uuid, timestamp with time zone, boolean) from public, anon;
grant execute on function public.set_work_order_cost_category_archived_if_current(uuid, timestamp with time zone, boolean) to authenticated;
