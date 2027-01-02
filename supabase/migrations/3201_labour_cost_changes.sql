-- 3201_labour_cost_changes.sql — who changed a labour rate or the money switch, and when (ADR-0120, amendment).
-- One row for each change. It names the person, the day and the kind of change, never an amount: labour_record_change
-- refuses every detail key that is not on its list.
-- Read by Admin, Finance and Executive (the rate rule). Written by the database functions only. A trigger can call the
-- writer without a signed-in user, so the organisation and the actor are arguments.
-- Proven by supabase/tests/3201_labour_cost_changes.test.sql. Reverse: supabase/migrations/rollback/3201_labour_cost_changes_down.sql.
create table public.labour_cost_changes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  at         timestamptz not null default clock_timestamp(),
  actor_id   uuid references public.profiles(id),
  kind       text not null check (kind ~ '^[a-z_]{3,40}$'),
  worker_id  uuid references public.people(id),
  profile_id uuid references public.profiles(id),
  rate_id    uuid,
  detail     jsonb not null default '{}' check (jsonb_typeof(detail) = 'object')
);
create index labour_cost_changes_org_idx on public.labour_cost_changes (org_id, at desc);
create index labour_cost_changes_worker_idx on public.labour_cost_changes (worker_id, at desc) where worker_id is not null;
create index labour_cost_changes_profile_idx on public.labour_cost_changes (profile_id, at desc) where profile_id is not null;
alter table public.labour_cost_changes enable row level security;
alter table public.labour_cost_changes force row level security;
create policy labour_cost_changes_select on public.labour_cost_changes for select
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.auth_role()) in ('Admin', 'Finance', 'Executive'));
create policy light_account_deny_select on public.labour_cost_changes as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
revoke all on public.labour_cost_changes from public, anon, authenticated;
grant select on public.labour_cost_changes to authenticated;
grant all on public.labour_cost_changes to service_role;

create function public.labour_record_change(p_org uuid, p_actor uuid, p_kind text, p_worker uuid, p_profile uuid, p_rate uuid, p_detail jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_key text;
begin
  if jsonb_typeof(p_detail) is distinct from 'object' then raise exception 'detail must be a JSON object' using errcode = '22023'; end if;
  select k into v_key from jsonb_object_keys(p_detail) k
   where k not in ('effective_from', 'effective_to', 'previous_effective_to', 'class_id', 'basis', 'count_from', 'previous_count_from',
                   'projects', 'rows', 'reason') limit 1;                                                              -- mut:detail_keys
  if v_key is not null then raise exception 'a labour change does not record %', v_key using errcode = '22023'; end if;
  insert into public.labour_cost_changes (org_id, actor_id, kind, worker_id, profile_id, rate_id, detail)
    values (p_org, p_actor, p_kind, p_worker, p_profile, p_rate, p_detail);
end $$;
revoke all on function public.labour_record_change(uuid, uuid, text, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
