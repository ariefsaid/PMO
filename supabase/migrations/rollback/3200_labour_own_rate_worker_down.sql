-- reverse 3200_labour_own_rate_worker.sql. Puts each own rate back on the login. Refuses while a rate names a person without
-- a login, because the old table cannot hold it.
do $$
declare v_count integer;
begin
  select count(*) into v_count from public.labour_cost_rates r join public.people w on w.id = r.worker_id where w.profile_id is null;
  if v_count > 0 then
    raise exception 'cannot reverse 3200: % labour cost rates name a person without a login; the old table has no place for them', v_count;
  end if;
end $$;
alter table public.labour_cost_rates drop constraint labour_cost_rates_subject;
drop index public.labour_cost_rates_one_start;
update public.labour_cost_rates r set person_id = w.profile_id, worker_id = null from public.people w where w.id = r.worker_id;
alter table public.labour_cost_rates add constraint labour_cost_rates_subject check (
  (subject_kind = 'person' and person_id is not null and role_key is null)
  or (subject_kind = 'role' and person_id is null and role_key is not null)
  or (subject_kind = 'class' and person_id is null and role_key is null));
create unique index labour_cost_rates_one_start on public.labour_cost_rates
  (org_id, subject_kind, coalesce(person_id::text, role_key, class_id::text), effective_from) where archived_at is null;

create or replace function public.labour_rate_for(p_org uuid, p_user uuid, p_date date)
returns setof public.labour_cost_rates
language sql stable security definer set search_path = public, pg_temp as $$
  select r.* from public.labour_cost_rates r
   where r.org_id = p_org and r.archived_at is null and r.effective_from <= p_date
     and (r.effective_to is null or r.effective_to >= p_date)
     and ((r.subject_kind = 'person' and r.person_id = p_user)
          or (r.subject_kind = 'role' and exists (select 1 from public.profiles pr
               where pr.id = p_user and pr.org_id = p_org and pr.role::text = r.role_key)))
   order by (r.subject_kind = 'person') desc, r.effective_from desc limit 1
$$;
drop function public.labour_own_rate_for(uuid, uuid, uuid, date);
drop index public.people_profile_idx;
drop index public.labour_cost_rates_worker_idx;
alter table public.labour_cost_rates drop column worker_id;
