-- drops: mrq_waiting_for_me() | "declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();" | the step authority is computed once per distinct step and reused
-- drops: mrq_waiting_for_me() | "select r.id as request_id, s.position, s.role, s.job_role, s.label, a.acting_for, r.submitted_at, r.round, s.id as step_id" | the step authority is computed once per distinct step and reused
-- drops: mrq_waiting_for_me() | "cross join lateral public.mrq_step_authority(v_org, v_uid, s.role, s.job_role, r.created_by," | the step authority is computed once per distinct step and reused
-- drops: mrq_waiting_for_me() | "public.mrq_pinned_to(r.project_id, s.position, s.role, s.job_role)) a" | the step authority is computed once per distinct step and reused
-- drops: mrq_waiting_for_me() | "where r.org_id = v_org and r.status = 'pending' and r.created_by <> v_uid and a.ok" | the step authority is computed once per distinct step and reused
-- Material-request queue: reuse identical pin and authority lookups across open requests.
-- When the caller has any unrevoked stand-in, the author remains part of the authority key.
-- Rollback: rollback/2988_mrq_waiting_authority_reuse_down.sql.
create or replace function public.mrq_waiting_for_me()
  returns table (request_id uuid, step_position integer, role public.user_role, job_role text, label text, acting_for uuid,
                 submitted_at timestamptz)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_has_stand_ins boolean;
begin
  perform public.assert_not_light();
  if v_org is null or not public.is_active_member() then return; end if;
  -- Without a stand-in the helper cannot use the request author, so one result per
  -- role, job role and pin serves every request with those inputs.
  select exists (select 1 from public.approval_stand_ins s
                 where s.org_id = v_org and s.stand_in_id = v_uid and s.revoked_at is null)
    into v_has_stand_ins;
  return query
  with candidates as materialized (
    select r.id as request_id, r.project_id, r.created_by, r.submitted_at, r.round,
           s.id as step_id, s.position, s.role, s.job_role, s.label
      from public.material_requests r
      join public.material_request_steps s on s.request_id = r.id and s.round = r.round and s.status = 'open'
     where r.org_id = v_org and r.status = 'pending' and r.created_by <> v_uid
  ), pins as materialized (
    select d.*, public.mrq_pinned_to(d.project_id, d.position, d.role, d.job_role) as pin
    from (select distinct project_id, position, role, job_role from candidates) d
  ), inputs as materialized (
    select c.*, p.pin
      from candidates c join pins p
        on p.project_id is not distinct from c.project_id
       and p.position is not distinct from c.position
       and p.role is not distinct from c.role
       and p.job_role is not distinct from c.job_role
  ), authority_keys as materialized (
    select distinct role, job_role, pin, case when v_has_stand_ins then created_by end as author
    from inputs
  ), authority as materialized (
    select k.*, a.acting_for
      from authority_keys k
      cross join lateral public.mrq_step_authority(v_org, v_uid, k.role, k.job_role, coalesce(k.author, v_uid), k.pin) a
     where a.ok
  )
  select q.request_id, q.position, q.role, q.job_role, q.label, q.acting_for, q.submitted_at
    from (
      select i.*, a.acting_for
      from inputs i join authority a
        on a.role is not distinct from i.role
       and a.job_role is not distinct from i.job_role
       and a.pin is not distinct from i.pin
       and a.author is not distinct from (case when v_has_stand_ins then i.created_by end)
    ) q
   where not exists (select 1 from public.material_request_steps x
                      where x.request_id = q.request_id and x.id <> q.step_id and x.status in ('approved','returned','rejected')
                        and (x.round = q.round or (x.position, x.role, x.job_role, x.label) is distinct from (q.position, q.role, q.job_role, q.label))
                        and (x.decided_by = any(array_remove(array[v_uid, q.acting_for], null))
                             or x.acted_for = any(array_remove(array[v_uid, q.acting_for], null))))
   order by q.submitted_at, q.request_id;
end $$;
