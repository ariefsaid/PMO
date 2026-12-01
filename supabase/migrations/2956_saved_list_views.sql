-- 2956_saved_list_views.sql — #3280: personal saved views for every list (the list block's data
-- layer, map #3277 rule 2/4). One person's named setups (filters, sort, group, columns, layout)
-- per list key, stored per org and per person. `saved_list_views` is deliberately NOT the agent
-- panel's `user_views` entity (0045, ADR-0036): that table holds agent-composed view definitions
-- the panel lists; list-block presets have a different shape (list_key, typed config) and must not
-- pollute the panel's view list.
--
-- Tenancy: org_id via the coalesce(auth_org_id(), seed) column default + the 0074 stamp_org_id()
-- trigger (a legacy client sending the seed literal is re-stamped); user_id via the auth.uid()
-- default. RLS (the enforcement authority) gives a person their own rows in their own org — no
-- Admin override: views are personal even from Admin (map rule 4). Shared views are out of scope.
-- Names are unique per person per list (a duplicated pill name would be unresolvable in the UI);
-- the same name on a different list_key is fine. config must be a JSON object inside a 64 KiB cap,
-- and updated_at is stamped by a trigger, never by the client.
-- Reverse: rollback/2956_saved_list_views_down.sql.

create table public.saved_list_views (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null default coalesce(public.auth_org_id(),'00000000-0000-0000-0000-000000000001')
               references public.organizations(id) on delete cascade,
  user_id    uuid not null default auth.uid()
               references public.profiles(id) on delete cascade,
  list_key   text not null check (char_length(list_key) <= 120),
  name       text not null check (char_length(name) <= 120),
  config     jsonb not null default '{}'::jsonb
               -- The view's whole state must be a JSON OBJECT (an array or scalar is a client bug,
               -- not a view) inside a sane cap: a view is a few filters/sort/columns, and 64 KiB is
               -- far beyond any real one. Validated here, at the only door every write comes through.
               check (jsonb_typeof(config) = 'object')
               check (pg_column_size(config) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, list_key, name)
);

-- The only FE read: one person's pills for one list.
create index saved_list_views_user_list_idx on public.saved_list_views (user_id, list_key);

alter table public.saved_list_views enable row level security;
alter table public.saved_list_views force  row level security;

revoke all on public.saved_list_views from public, anon, authenticated;
grant select, insert, update, delete on public.saved_list_views to authenticated;
grant all on public.saved_list_views to service_role;

-- The org wall wraps the owner predicate (the 0053 lesson): a person's own row that lives in
-- another org is never visible or writable; is_active_member() keeps a disabled member out.
create policy saved_list_views_select on public.saved_list_views for select to authenticated
  using (
    user_id = (select auth.uid())
    and org_id = (select public.auth_org_id())
    and (select public.is_active_member())
  );
create policy saved_list_views_insert on public.saved_list_views for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and org_id = (select public.auth_org_id())
    and (select public.is_active_member())
  );
create policy saved_list_views_update on public.saved_list_views for update to authenticated
  using (
    user_id = (select auth.uid())
    and org_id = (select public.auth_org_id())
    and (select public.is_active_member())
  )
  with check (
    user_id = (select auth.uid())
    and org_id = (select public.auth_org_id())
    and (select public.is_active_member())
  );
create policy saved_list_views_delete on public.saved_list_views for delete to authenticated
  using (
    user_id = (select auth.uid())
    and org_id = (select public.auth_org_id())
    and (select public.is_active_member())
  );

-- stamp_org_id() (0074): an authenticated caller relying on the default (or the seed literal) gets
-- THEIR org stamped before the WITH CHECK runs; a genuinely foreign org_id is left for RLS to reject.
create trigger saved_list_views_stamp_org_id before insert on public.saved_list_views
  for each row execute function public.stamp_org_id();

-- updated_at is the server's to say. A client value (or a clock-skewed one) never survives an
-- update: the table-local trigger stamps now(). Mirrors 0417's touch pattern; the DAL never sends it.
create or replace function public.saved_list_views_touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function public.saved_list_views_touch_updated_at() from public, anon, authenticated;
create trigger saved_list_views_touch_updated_at before update on public.saved_list_views
  for each row execute function public.saved_list_views_touch_updated_at();
