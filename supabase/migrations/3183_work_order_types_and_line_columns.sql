-- 3183_work_order_types_and_line_columns.sql (#3952, daily sales story 3, part a): the tables that let each organisation keep its own
-- work order types and its own extra columns for daily site report lines. No code names a customer: every difference is a row.
--   work_order_types   the organisation's list of work order types. Every active member reads it. Only an Admin adds, renames and archives.
--   work_orders        gains short_name (at most 40 characters) and work_order_type_id (same organisation, never an archived type when newly named).
--                      Both are written only by set_work_order_type_short_name, as area and group are: the table's column grants stay as they were.
--   dsr_line_columns   the organisation's extra line columns. kind is text, number or choice and cannot change after insert.
--                      An organisation has at most 12 active columns. A choice column keeps 1 to 50 options of 1 to 80 characters.
--                      Only an Admin adds, renames, reorders and archives. An archived column keeps its old values readable.
-- Field accounts (actor_is_light) have no screen for either table, so both are closed to them by a restrictive policy.
-- The values themselves (dsr_progress_lines.extra) and their check come in part b. Nothing here changes an amount.
-- Test: supabase/tests/3183_work_order_types_and_line_columns.test.sql. Rollback: rollback/3183_work_order_types_and_line_columns_down.sql.

-- ── work order types ───────────────────────────────────────────────────────────────────────────────────
create table public.work_order_types (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  label       text not null check (char_length(btrim(label)) between 1 and 80),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  -- the target of work_orders' composite foreign key: a work order can only name a type of its own organisation
  constraint work_order_types_org_id_id_key unique (org_id, id)
);
create unique index work_order_types_label on public.work_order_types (org_id, lower(btrim(label)));

-- ── the organisation's extra line columns ──────────────────────────────────────────────────────────────
create table public.dsr_line_columns (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  label       text not null check (char_length(btrim(label)) between 1 and 80),
  kind        text not null check (kind in ('text', 'number', 'choice')),
  options     jsonb,
  sort_order  integer not null default 0,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  constraint dsr_line_columns_org_id_id_key unique (org_id, id),
  -- only a choice column has options, and it has a list
  constraint dsr_line_columns_options_by_kind check (
    (kind = 'choice' and options is not null and jsonb_typeof(options) = 'array')
    or (kind <> 'choice' and options is null))
);
-- two live columns cannot carry the same name; an archived name may be taken again
create unique index dsr_line_columns_label_live on public.dsr_line_columns (org_id, lower(btrim(label))) where archived_at is null;

create function public.dsr_line_columns_guard() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_opt jsonb;
  v_live integer;
begin
  if tg_op = 'UPDATE' and new.kind is distinct from old.kind then
    raise exception 'DSR_COLUMN_KIND_FIXED: the type of a column cannot change after it is added' using errcode = '23514';
  end if;
  if new.kind = 'choice' then
    if new.options is null or jsonb_typeof(new.options) <> 'array' or jsonb_array_length(new.options) not between 1 and 50 then
      raise exception 'DSR_COLUMN_OPTIONS: a choice column has 1 to 50 choices' using errcode = '23514';
    end if;
    for v_opt in select * from jsonb_array_elements(new.options) loop
      if jsonb_typeof(v_opt) <> 'string' or char_length(btrim(v_opt #>> '{}')) not between 1 and 80 then
        raise exception 'DSR_COLUMN_OPTIONS: each choice is a text of 1 to 80 characters' using errcode = '23514';
      end if;
    end loop;
    if (select count(distinct lower(btrim(o))) from jsonb_array_elements_text(new.options) o) <> jsonb_array_length(new.options) then
      raise exception 'DSR_COLUMN_OPTIONS: a choice appears twice in the list' using errcode = '23514';
    end if;
  end if;
  -- at most 12 active columns: counted under a lock on the organisation so two saves cannot both pass
  if new.archived_at is null and (tg_op = 'INSERT' or old.archived_at is not null) then
    perform pg_advisory_xact_lock(hashtextextended('dsr_line_columns:' || new.org_id::text, 0));
    select count(*) into v_live from public.dsr_line_columns c
     where c.org_id = new.org_id and c.archived_at is null and c.id <> new.id;
    if v_live >= 12 then
      raise exception 'DSR_COLUMN_LIMIT: an organisation has at most 12 active columns' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.dsr_line_columns_guard() from public, anon, authenticated;
create trigger dsr_line_columns_zz_guard before insert or update on public.dsr_line_columns
  for each row execute function public.dsr_line_columns_guard();

-- ── org stamp, row security, grants ────────────────────────────────────────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['work_order_types', 'dsr_line_columns'] loop
    execute format('create trigger %I before insert on public.%I for each row execute function public.stamp_org_id()', t || '_stamp_org_id', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    -- every active member reads
    execute format($p$create policy %I on public.%I for select
      using (org_id = (select public.auth_org_id()) and (select public.is_active_member()))$p$, t || '_select', t);
    -- an Admin keeps the list
    execute format($p$create policy %I on public.%I for insert
      with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.auth_role()) = 'Admin')$p$, t || '_admin_insert', t);
    execute format($p$create policy %I on public.%I for update
      using (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.auth_role()) = 'Admin')
      with check (org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.auth_role()) = 'Admin')$p$, t || '_admin_update', t);
    -- no field account
    execute format('create policy light_account_deny_select on public.%I as restrictive for select to authenticated using ((select public.actor_is_light()) is not true)', t);
    execute format('create policy light_account_deny_insert on public.%I as restrictive for insert to authenticated with check ((select public.actor_is_light()) is not true)', t);
    execute format('create policy light_account_deny_update on public.%I as restrictive for update to authenticated using ((select public.actor_is_light()) is not true) with check ((select public.actor_is_light()) is not true)', t);
  end loop;
end $$;
-- no delete grant: archive is the way out (ADR-0018). kind is never granted for update.
grant insert (label) on public.work_order_types to authenticated;
grant update (label, archived_at) on public.work_order_types to authenticated;
grant insert (label, kind, options, sort_order) on public.dsr_line_columns to authenticated;
grant update (label, options, sort_order, archived_at) on public.dsr_line_columns to authenticated;

-- ── work orders: short name and type ───────────────────────────────────────────────────────────────────
alter table public.work_orders
  add column short_name         text,
  add column work_order_type_id uuid;
alter table public.work_orders
  add constraint work_orders_short_name_len check (short_name is null or char_length(short_name) between 1 and 40),
  add constraint work_orders_type_same_org foreign key (org_id, work_order_type_id) references public.work_order_types (org_id, id);
create index work_orders_type_idx on public.work_orders (org_id, work_order_type_id) where work_order_type_id is not null;

-- An archived type cannot be newly named. A work order that already names it keeps it on unrelated edits.
create function public.check_work_order_type_live() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.work_order_type_id is not null and (tg_op = 'INSERT' or new.work_order_type_id is distinct from old.work_order_type_id)
     and exists (select 1 from public.work_order_types y where y.id = new.work_order_type_id and y.archived_at is not null) then
    raise exception 'WO_TYPE_ARCHIVED: the work order type is archived' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_work_order_type_live() from public, anon, authenticated;
create trigger work_orders_type_live before insert or update on public.work_orders
  for each row execute function public.check_work_order_type_live();

-- The only writer of the two columns (the table's column grants name neither, as for area and group).
-- Exactly the people set_work_order_area_group admits (its body in 2822): an active member of the work order's organisation who is
-- an Admin, Executive, Project Manager or Finance, or who holds the engineer job role. Both can create and edit a draft work order. p_set_type and p_set_short_name say which to change, so a form that sends
-- one leaves the other alone. An empty short name is stored as none.
create function public.set_work_order_type_short_name(
  p_work_order uuid, p_type uuid default null, p_short_name text default null,
  p_set_type boolean default true, p_set_short_name boolean default true) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_short text := nullif(btrim(p_short_name), '');
begin
  perform public.assert_not_light();
  if public.auth_org_id() is null or not public.is_active_member()
     or public.auth_role() not in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    if not (public.auth_org_id() is not null and public.is_active_member()
            and public.actor_holds_job_role('engineer')) then                                            -- mut:rr_eng_type_short_name
      raise exception 'only an Admin, Executive, Project Manager or Finance member can set a work order''s type or short name' using errcode = '42501';
    end if;
  end if;
  if p_set_short_name and char_length(v_short) > 40 then
    raise exception 'WO_SHORT_NAME_LIMIT: a short name has at most 40 characters' using errcode = '23514';
  end if;
  update public.work_orders w
     set work_order_type_id = case when p_set_type then p_type else w.work_order_type_id end,
         short_name         = case when p_set_short_name then v_short else w.short_name end
   where w.id = p_work_order and w.org_id = (select public.auth_org_id());
  if not found then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.set_work_order_type_short_name(uuid, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.set_work_order_type_short_name(uuid, uuid, text, boolean, boolean) to authenticated;

-- Record history: both new columns are tracked, like area_id.
update public.record_history_config
   set captured = captured || '{"short_name":"text","work_order_type_id":"ref"}'::jsonb
 where table_name = 'work_orders';
