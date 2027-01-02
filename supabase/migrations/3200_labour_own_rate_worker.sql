-- 3200_labour_own_rate_worker.sql — an own labour rate names a person of the people list (ADR-0120, amendment).
--   1. labour_cost_rates.worker_id. A person rate has exactly one key: worker_id (people), or person_id for a login that has
--      no people row.
--   2. Each person rate of a login with a people row moves to worker_id: the live row, else the newest former one. Same id,
--      amount and dates.
--   3. labour_own_rate_for: the own rate of a person on a day. labour_rate_for reads it, then the role rate.
-- Proven by supabase/tests/3200_labour_own_rate_worker.test.sql. The move is proven by the down and up run with seeded rates.
-- Reverse: supabase/migrations/rollback/3200_labour_own_rate_worker_down.sql.
-- drops: labour_rate_for(uuid,uuid,date) | "select r.* from public.labour_cost_rates r" | The own rate comes from labour_own_rate_for; the role rate is the second arm.
-- drops: labour_rate_for(uuid,uuid,date) | "where r.org_id = p_org and r.archived_at is null and r.effective_from <= p_date" | The same test, in the role arm.
-- drops: labour_rate_for(uuid,uuid,date) | "and ((r.subject_kind = 'person' and r.person_id = p_user)" | The own rate comes from labour_own_rate_for.
-- drops: labour_rate_for(uuid,uuid,date) | "or (r.subject_kind = 'role' and exists (select 1 from public.profiles pr" | The same test, in the role arm.
-- drops: labour_rate_for(uuid,uuid,date) | "where pr.id = p_user and pr.org_id = p_org and pr.role::text = r.role_key)))" | The same test, in the role arm.
-- drops: labour_rate_for(uuid,uuid,date) | "order by (r.subject_kind = 'person') desc, r.effective_from desc limit 1" | The same order: own rate first, newest start first.

alter table public.labour_cost_rates add column worker_id uuid references public.people(id);
alter table public.labour_cost_rates drop constraint labour_cost_rates_subject;
drop index public.labour_cost_rates_one_start;

do $$
declare v_moved integer; v_kept integer;
begin
  update public.labour_cost_rates r set worker_id = w.id, person_id = null
    from (select distinct on (p.profile_id) p.profile_id, p.org_id, p.id from public.people p where p.profile_id is not null
           order by p.profile_id, (p.archived_at is null) desc, p.archived_at desc, p.id) w
   where r.subject_kind = 'person' and w.profile_id = r.person_id and w.org_id = r.org_id;
  get diagnostics v_moved = row_count;
  select count(*) into v_kept from public.labour_cost_rates r where r.person_id is not null;
  raise notice 'own labour rates: % moved to a person, % kept on a login without a people row', v_moved, v_kept;
end $$;

alter table public.labour_cost_rates add constraint labour_cost_rates_subject check (
  (subject_kind = 'person' and num_nonnulls(worker_id, person_id) = 1 and role_key is null)
  or (subject_kind = 'role' and num_nonnulls(worker_id, person_id) = 0 and role_key is not null)
  or (subject_kind = 'class' and num_nonnulls(worker_id, person_id) = 0 and role_key is null));
create unique index labour_cost_rates_one_start on public.labour_cost_rates
  (org_id, subject_kind, coalesce(worker_id::text, person_id::text, role_key, class_id::text), effective_from) where archived_at is null;
create index labour_cost_rates_worker_idx on public.labour_cost_rates (worker_id, effective_from) where worker_id is not null;
-- The lookup of a login goes through every people row of it. people_profile_live holds only the live ones.
create index people_profile_idx on public.people (profile_id) where profile_id is not null;

-- The own rate of a person on a day. Give p_worker (a people row), p_profile (a login), or both. The rate that carries the
-- given key comes first. Then the other rows of the same person: the live people row, former ones (so that a settled price
-- never disappears), and the login.
create function public.labour_own_rate_for(p_org uuid, p_worker uuid, p_profile uuid, p_date date)
returns setof public.labour_cost_rates
language sql stable security definer set search_path = public, pg_temp as $$
  with who as (select coalesce(p_profile, (select w.profile_id from public.people w where w.id = p_worker and w.org_id = p_org)) as login)
  select r.* from public.labour_cost_rates r
    join (select p_worker as worker_id, null::uuid as person_id, 0 as rank
          union all select null, p_profile, 1
          union all select w.id, null, case when w.archived_at is null then 2 else 3 end
                      from public.people w join who on who.login = w.profile_id where w.org_id = p_org
          union all select null, who.login, 4 from who) k on k.worker_id = r.worker_id or k.person_id = r.person_id
   where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null and r.effective_from <= p_date
     and (r.effective_to is null or r.effective_to >= p_date)
   order by k.rank, r.effective_from desc, r.id limit 1
$$;
revoke all on function public.labour_own_rate_for(uuid, uuid, uuid, date) from public, anon, authenticated;

create or replace function public.labour_rate_for(p_org uuid, p_user uuid, p_date date)
returns setof public.labour_cost_rates
language sql stable security definer set search_path = public, pg_temp as $$
  select x.* from (
    select o.* from public.labour_own_rate_for(p_org, null, p_user, p_date) o
    union all
    (select r.* from public.labour_cost_rates r join public.profiles pr on pr.id = p_user and pr.org_id = p_org
      where r.org_id = p_org and r.subject_kind = 'role' and r.role_key = pr.role::text and r.archived_at is null and r.effective_from <= p_date
     and (r.effective_to is null or r.effective_to >= p_date)
      order by r.effective_from desc limit 1)
  ) x order by (x.subject_kind = 'person') desc limit 1
$$;
revoke all on function public.labour_rate_for(uuid, uuid, date) from public, anon, authenticated;
