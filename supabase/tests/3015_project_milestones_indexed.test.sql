-- 3015_project_milestones_indexed.test.sql — the lateral union join returns the rows the OR join returned.
-- Fixture namespace 30150000-…. The 1971 bodies are restated as t3015_old_* inside this transaction and compared by role.
begin;
select plan(20);

\set A '00000000-0000-0000-0000-000000000001'
\set B '30150000-0000-0000-0000-000000000002'
\set PM '30150000-0000-0000-0000-0000000000a1'
\set ENG '30150000-0000-0000-0000-0000000000a2'
\set FIN '30150000-0000-0000-0000-0000000000a3'
\set EXE '30150000-0000-0000-0000-0000000000a4'
\set ADM '30150000-0000-0000-0000-0000000000a5'
\set PMB '30150000-0000-0000-0000-0000000000b1'
\set P1 '30150000-0000-0000-0000-000000000021'
\set PB '30150000-0000-0000-0000-000000000023'
\set M1 '30150000-0000-0000-0000-000000000031'
\set M2 '30150000-0000-0000-0000-000000000032'
\set MB '30150000-0000-0000-0000-000000000034'
\set G1 '30150000-0000-0000-0000-000000000041'
\set GA '30150000-0000-0000-0000-000000000042'

create function public.t3015_old_milestones(p_project_id uuid)
  returns table (
    id uuid, project_id uuid, name text, sort_order integer, target_date date,
    weight numeric, input_pct numeric, task_count integer,
    calculated_pct numeric, effective_pct numeric
  )
  language sql stable security invoker set search_path = public as $$
  select m.id, m.project_id, m.name, m.sort_order, m.target_date, m.weight, m.input_pct,
         count(t.id)::int as task_count,
         (count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0)) as calculated_pct,
         coalesce(
           m.input_pct,
           count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
           0
         ) as effective_pct
    from project_milestones m
    left join tasks t on (t.milestone_id = m.id
                          or exists (select 1 from task_groups g          -- #2679: a task in an active group linked to m
                                      where g.id = t.task_group_id and g.milestone_id = m.id and g.archived_at is null))
                     and t.archived_at is null
                     and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based (inline, not a per-row call)
   where m.project_id = p_project_id
   group by m.id
   order by m.sort_order, m.created_at;
$$;

grant execute on function public.t3015_old_milestones(uuid) to authenticated;

create function public.t3015_old_delivery(p_ids uuid[])
  returns table (
    project_id    uuid,
    delivery_pct  numeric,
    committed_spend numeric,
    budget        numeric
  )
  language sql stable security invoker set search_path = public as $$
  with eff as (
    select
      m.project_id,
      m.weight,
      coalesce(
        m.input_pct,
        count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
        0
      ) as effective_pct,
      (m.input_pct is not null or count(t.id) > 0) as has_signal
    from project_milestones m
    left join tasks t on (t.milestone_id = m.id
                          or exists (select 1 from task_groups g          -- #2679: a task in an active group linked to m
                                      where g.id = t.task_group_id and g.milestone_id = m.id and g.archived_at is null))
                     and t.archived_at is null
                     and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based (inline, not a per-row call)
    where m.project_id = any(p_ids)
    group by m.id
  ),
  -- The 0396 body selected the requested projects without an explicit org filter: under the caller's RLS that
  -- is the caller's org, and under service_role it is the requested set (the commitment figure stays NULL there,
  -- exactly as the per-project function returned). Keep that row set: rows are returned for EVERY requested
  -- project; only the commitment figure needs the four money roles, so that gate sits on its own CTE.
  proj as (
    select p.id, p.currency
      from public.projects p
     where p.id = any(p_ids)
  ),
  -- The per-project commitment position is exactly `sum(procurement_open_commitment)` over the project's
  -- committed-status purchases, in the project currency. 0723 already computes that CASE for many purchases
  -- in one set-based call (proved row for row by supabase/tests/0651_committed_spend_equivalence.test.sql),
  -- so the delivery read reuses it instead of calling the position once per project.
  cprocs as (
    select pr.id, pr.project_id, pr.currency, pr.total_value
      from public.procurements pr
      join proj on proj.id = pr.project_id
     where pr.org_id = public.auth_org_id()
       and pr.status::text = any (public.committed_procurement_statuses())
  ),
  open_commitment as materialized (
    select o.procurement_id, o.amount
      from public.procurement_open_commitments((select array_agg(id) from cprocs)) o
  ),
  commitment as (
    select proj.id as project_id,
           -- project_pmo_commitment_position: the project-currency open commitment, ignoring other currencies.
           coalesce(sum(o.amount) filter (where p.currency = proj.currency), 0) as amount,
           -- ...and complete only while every committed purchase is in the project currency and readable.
           coalesce(bool_and(coalesce(p.currency = proj.currency, false) and p.total_value is not null
                             and p.total_value::text not in ('NaN','Infinity','-Infinity')) filter (where p.id is not null), true) as complete
      from proj
      left join cprocs p on p.project_id = proj.id
      left join open_commitment o on o.procurement_id = p.id
     where public.auth_role() in ('Admin','Executive','Project Manager','Finance')
     group by proj.id
  ),
  committed as (
    select
      proj.id as project_id,
      coalesce((select sum(li.budgeted_amount)
                from budget_versions v join budget_line_items li on li.budget_version_id = v.id
                where v.project_id = proj.id and v.status = 'Active'), 0) as budget,
      case when cm.complete then cm.amount else null end as committed_spend
    from proj
    left join commitment cm on cm.project_id = proj.id

  )
  select
    c.project_id,
    case
      when bool_or(e.has_signal) then sum(e.weight * e.effective_pct) / nullif(sum(e.weight), 0)
      else null
    end as delivery_pct,
    c.committed_spend,
    c.budget
  from committed c
  left join eff e on e.project_id = c.project_id
  group by c.project_id, c.committed_spend, c.budget;
$$;

grant execute on function public.t3015_old_delivery(uuid[]) to authenticated;

insert into organizations (id, name) values (:'B','T3015 Org B');
insert into auth.users (id, email) values
  (:'PM','t3015-pm@example.com'),(:'ENG','t3015-eng@example.com'),(:'FIN','t3015-fin@example.com'),
  (:'EXE','t3015-exe@example.com'),(:'ADM','t3015-adm@example.com'),(:'PMB','t3015-pmb@example.com');
insert into profiles (id, org_id, full_name, email, role) values
  (:'PM',:'A','T3015 PM','t3015-pm@example.com','Project Manager'),
  (:'ENG',:'A','T3015 Eng','t3015-eng@example.com','Engineer'),
  (:'FIN',:'A','T3015 Fin','t3015-fin@example.com','Finance'),
  (:'EXE',:'A','T3015 Exe','t3015-exe@example.com','Executive'),
  (:'ADM',:'A','T3015 Adm','t3015-adm@example.com','Admin'),
  (:'PMB',:'B','T3015 PM B','t3015-pmb@example.com','Project Manager');
insert into companies (id, org_id, name, type) values
  ('30150000-0000-0000-0000-000000000010',:'A','T3015 Client','Client'),
  ('30150000-0000-0000-0000-000000000011',:'B','T3015 Client B','Client');
insert into projects (id, org_id, code, name, status, client_id, project_manager_id, budget, contract_value, tax_treatment, tax_amount) values
  (:'P1',:'A','T3015-1','T3015 One','Ongoing Project','30150000-0000-0000-0000-000000000010',:'PM',1000,1000,'exclusive',0),
  (:'PB',:'B','T3015-B','T3015 B','Ongoing Project','30150000-0000-0000-0000-000000000011',:'PMB',1000,1000,'exclusive',0);
insert into project_milestones (id, org_id, project_id, name, weight, input_pct) values
  (:'M1',:'A',:'P1','M1',1,null),(:'M2',:'A',:'P1','M2',2,null),(:'MB',:'B',:'PB','MB',1,null);
insert into task_groups (id, org_id, project_id, name, milestone_id) values
  (:'G1',:'A',:'P1','G1',:'M1'),(:'GA',:'A',:'P1','GA',:'M1');
-- Direct tasks of M1: d1 Done, d2 To Do, a1 archived (excluded), parent p1 with a live child c1 (parent excluded, child counted).
insert into tasks (id, org_id, project_id, milestone_id, name, status) values
  ('30150000-0000-0001-0000-000000000001',:'A',:'P1',:'M1','d1','Done'),
  ('30150000-0000-0001-0000-000000000002',:'A',:'P1',:'M1','d2','To Do'),
  ('30150000-0000-0001-0000-000000000003',:'A',:'P1',:'M1','p1','To Do');
insert into tasks (id, org_id, project_id, milestone_id, name, status, parent_task_id) values
  ('30150000-0000-0001-0000-000000000004',:'A',:'P1',:'M1','c1','Done','30150000-0000-0001-0000-000000000003');
insert into tasks (id, org_id, project_id, milestone_id, name, status, archived_at) values
  ('30150000-0000-0001-0000-000000000005',:'A',:'P1',:'M1','a1','Done',now());
-- Group path: g1 Done in the linked group, tw is linked twice (milestone M1 and group G1), x1 sits in a group linked to M1 that is then archived.
insert into tasks (id, org_id, project_id, name, status, task_group_id) values
  ('30150000-0000-0001-0000-000000000011',:'A',:'P1','g1','Done',:'G1');
insert into tasks (id, org_id, project_id, milestone_id, name, status, task_group_id) values
  ('30150000-0000-0001-0000-000000000012',:'A',:'P1',:'M1','tw','To Do',:'G1');
insert into tasks (id, org_id, project_id, name, status, task_group_id) values
  ('30150000-0000-0001-0000-000000000013',:'A',:'P1','x1','Done',:'GA');
update task_groups set archived_at = now() where id = :'GA';
-- M2 stays empty; M2 has a Done task of its own so the weighted delivery figure moves.
insert into tasks (id, org_id, project_id, milestone_id, name, status) values
  ('30150000-0000-0001-0000-000000000021',:'A',:'P1',:'M2','m2a','Done'),
  ('30150000-0000-0001-0000-000000000022',:'A',:'P1',:'M2','m2b','To Do');
insert into tasks (id, org_id, project_id, milestone_id, name, status) values
  ('30150000-0000-0001-0000-000000000031',:'B',:'PB',:'MB','b1','Done');

set local role authenticated;

-- Project Manager: new output equals the old body's output, for both functions and the overview column.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select results_eq($$ select id, name, task_count, calculated_pct, effective_pct from public.get_project_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  $$ select id, name, task_count, calculated_pct, effective_pct from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  'Project Manager: get_project_milestones equals the old body');
select results_eq($$ select * from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  $$ select * from public.t3015_old_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  'Project Manager: get_projects_delivery equals the old body');
select is((select milestones from public.get_project_overview_read('30150000-0000-0000-0000-000000000021')),
  (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') m),
  'Project Manager: the overview milestones column equals the old rows');

-- Engineer: new output equals the old body's output, for both functions and the overview column.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select results_eq($$ select id, name, task_count, calculated_pct, effective_pct from public.get_project_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  $$ select id, name, task_count, calculated_pct, effective_pct from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  'Engineer: get_project_milestones equals the old body');
select results_eq($$ select * from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  $$ select * from public.t3015_old_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  'Engineer: get_projects_delivery equals the old body');
select is((select milestones from public.get_project_overview_read('30150000-0000-0000-0000-000000000021')),
  (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') m),
  'Engineer: the overview milestones column equals the old rows');

-- Finance: new output equals the old body's output, for both functions and the overview column.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select results_eq($$ select id, name, task_count, calculated_pct, effective_pct from public.get_project_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  $$ select id, name, task_count, calculated_pct, effective_pct from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  'Finance: get_project_milestones equals the old body');
select results_eq($$ select * from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  $$ select * from public.t3015_old_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  'Finance: get_projects_delivery equals the old body');
select is((select milestones from public.get_project_overview_read('30150000-0000-0000-0000-000000000021')),
  (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') m),
  'Finance: the overview milestones column equals the old rows');

-- Executive: new output equals the old body's output, for both functions and the overview column.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select results_eq($$ select id, name, task_count, calculated_pct, effective_pct from public.get_project_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  $$ select id, name, task_count, calculated_pct, effective_pct from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  'Executive: get_project_milestones equals the old body');
select results_eq($$ select * from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  $$ select * from public.t3015_old_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  'Executive: get_projects_delivery equals the old body');
select is((select milestones from public.get_project_overview_read('30150000-0000-0000-0000-000000000021')),
  (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') m),
  'Executive: the overview milestones column equals the old rows');

-- Admin: new output equals the old body's output, for both functions and the overview column.
set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select results_eq($$ select id, name, task_count, calculated_pct, effective_pct from public.get_project_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  $$ select id, name, task_count, calculated_pct, effective_pct from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') order by sort_order, id $$,
  'Admin: get_project_milestones equals the old body');
select results_eq($$ select * from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  $$ select * from public.t3015_old_delivery(array['30150000-0000-0000-0000-000000000021'::uuid]) $$,
  'Admin: get_projects_delivery equals the old body');
select is((select milestones from public.get_project_overview_read('30150000-0000-0000-0000-000000000021')),
  (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb) from public.t3015_old_milestones('30150000-0000-0000-0000-000000000021') m),
  'Admin: the overview milestones column equals the old rows');

set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000a1","role":"authenticated"}';
-- M1 holds d1, d2, c1 (direct), g1 (group), tw (once, linked twice): 5 tasks, 3 Done. Parent p1, archived a1 and the archived group's x1 are out.
select results_eq($$ select task_count, calculated_pct::numeric(6,2) from public.get_project_milestones('30150000-0000-0000-0000-000000000021') where id = '30150000-0000-0000-0000-000000000031' $$,
  $$ values (5, 60.00) $$, 'direct and group links count, a twice-linked task counts once, excluded rows stay out');
select is((select task_count from public.get_project_milestones('30150000-0000-0000-0000-000000000021') where id = '30150000-0000-0000-0000-000000000032'), 2,
  'a milestone without a group link counts only its direct tasks');
select is((select count(*)::int from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid])), 1, 'the delivery read returns one row for the project');

set local request.jwt.claims = '{"sub":"30150000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.get_project_milestones('30150000-0000-0000-0000-000000000021')), 0, 'another organisation reads no milestone row of this organisation');
select is((select count(*)::int from public.get_projects_delivery(array['30150000-0000-0000-0000-000000000021'::uuid])), 0, 'another organisation reads no delivery row of this organisation');
select * from finish();
rollback;
