-- The harder state of the approval routes: one person may approve spending for the organisation and one for the ten projects with the most waiting decisions.
\set ON_ERROR_STOP on
set session_replication_role = replica;
insert into public.spend_approvers (org_id, project_id, profile_id)
select id, null, md5('lf-user-executive-1')::uuid from public.organizations where id = '00000000-0000-0000-0000-000000000001' on conflict do nothing;
insert into public.spend_approvers (org_id, project_id, profile_id)
select '00000000-0000-0000-0000-000000000001'::uuid, w.project_id, md5('lf-user-project_manager-1')::uuid
  from (select project_id from public.procurements where org_id = '00000000-0000-0000-0000-000000000001' and status = 'Requested' and project_id is not null
        union all select project_id from public.expense_claims where org_id = '00000000-0000-0000-0000-000000000001' and status = 'Submitted' and project_id is not null) w
 group by 1, 2, 3 order by count(*) desc, 2 limit 10 on conflict do nothing;
set session_replication_role = origin;
analyze public.spend_approvers;
select 'named', count(*) filter (where project_id is null) org, count(*) filter (where project_id is not null) projects, count(distinct p.id) people, string_agg(distinct p.role::text, ', ')
  from public.spend_approvers s join public.profiles p on p.id = s.profile_id where s.org_id = '00000000-0000-0000-0000-000000000001';
