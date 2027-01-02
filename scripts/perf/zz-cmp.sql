\set ON_ERROR_STOP on
set jit=off;
begin;
set local session_replication_role=replica;
-- Rollback of 3377: the rule stands in each function again.
CREATE OR REPLACE FUNCTION public.old_dsr_validation_queue()
 RETURNS TABLE(report_id uuid, project_id uuid, work_order_id uuid, work_order_label text, work_date date, author_id uuid, author_name text, submitted_at timestamp with time zone, total_revenue numeric, unrated_lines integer, age_days integer, waiting_for_validator boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
declare v_readable uuid[];
begin
  perform public.assert_not_light();
  perform public.dsr_require_member();
  -- The revenue right is asked once for each project that has a report waiting, not once for each report (the same answer, at a third of the cost).
  select coalesce(array_agg(j.project_id), '{}'::uuid[]) into v_readable from (select distinct d0.project_id from public.daily_site_reports d0
    where d0.org_id = (select public.auth_org_id()) and d0.status = 'submitted' and d0.archived_at is null offset 0) j
   where public.dsr_may_see_daily_revenue(j.project_id);                                              -- mut:ds_queue_revenue_gate
  return query
  select d.id, d.project_id, d.work_order_id, coalesce(w.wo_number || ' · ', '') || w.title, d.work_date, d.author_id,
         a.full_name, d.submitted_at,
         case
           when d.project_id = any (v_readable) then
             coalesce((select sum(public.dsr_line_amount(l.quantity, v.rate)) from public.dsr_progress_lines l
                       left join lateral public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id) v on true
                       where l.report_id = d.id), 0)
           else null::numeric
         end,
         (select count(*)::integer from public.dsr_progress_lines l
           where l.report_id = d.id and l.work_order_line_id is not null and l.quantity > 0 and not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id))),
         greatest(0, (public.equipment_org_today(d.org_id) - d.work_date) - 1),
         not exists (select 1 from public.profiles pr join public.projects p on p.id = d.project_id
                      where pr.org_id = d.org_id and pr.status = 'active' and pr.id <> d.author_id
                        and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = pr.id)   -- mut:dsr_foreman_validator_count
                        and pr.id <> all (d.entered_by_ids || d.checked_by_ids)
                        and not public.is_light_role_key(pr.built_in_role)
                        and (pr.role in ('Admin','Finance')
                             or (pr.role = 'Project Manager' and p.project_manager_id = pr.id)
                             or public.dsr_fills_validate_role(d.org_id, pr.id)  -- mut:dsr_validate_org_role
                             or (pr.built_in_role = 'site_supervisor' and public.dsr_supervisor_validates_wo(d.org_id, pr.id, d.work_order_id))))
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    left join public.profiles a on a.id = d.author_id
   where d.org_id = (select public.auth_org_id()) and d.status = 'submitted' and d.archived_at is null
     and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))            -- mut:dsr_foreman_queue
     and d.author_id is distinct from (select auth.uid())                                          -- mut:rsd_queue_author
     and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))   -- mut:dsr_queue_parties
     and (public.dsr_may_validate(d.project_id)
          or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))   -- mut:ss_dsr_queue
   order by d.submitted_at, d.id;
end $function$;

create function pg_temp.ans(u uuid, f text) returns text language plpgsql as $$ declare r text; begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub',u,'role','authenticated')::text end, true);
  execute format('select count(*) || '' '' || md5(coalesce(string_agg(q::text, ''|'' order by n),'''')) || '' alone '' || count(*) filter (where waiting_for_validator) || '' unrated '' || coalesce(sum(unrated_lines),0) || '' money '' || count(total_revenue) from %s with ordinality q(a,b,c,d,e,f,g,h,total_revenue,unrated_lines,i,waiting_for_validator,n)', f) into r;
  return r; exception when others then return sqlstate||' '||sqlerrm; end $$;
create temp table res(s text, who text, o text, n text);
create function pg_temp.round(lbl text) returns void language plpgsql as $$ declare p record; begin
  for p in select distinct on (org_id, role, built_in_role, status) id, role::text || '/' || coalesce(built_in_role,'-') || '/' || status k from profiles order by org_id, role, built_in_role, status, id loop
    insert into res values (lbl, p.k, pg_temp.ans(p.id,'old_dsr_validation_queue()'), pg_temp.ans(p.id,'dsr_validation_queue()'));
  end loop;
  insert into res values (lbl, 'visitor', pg_temp.ans(null,'old_dsr_validation_queue()'), pg_temp.ans(null,'dsr_validation_queue()'));
end $$;
-- fewer reports, so that the old function is fast enough for every person
update daily_site_reports set status='draft' where status='submitted' and id not in (select id from daily_site_reports where status='submitted' order by md5(id::text) limit 60);
select pg_temp.round('as seeded');
-- parties, foremen and areas of every kind
create temp table pf as select id, org_id, row_number() over (order by md5(id::text)) n, count(*) over () c from profiles where status='active' and role in ('Admin','Finance','Project Manager') or built_in_role='site_supervisor';
create temp table sub as select id, row_number() over (order by id) n from daily_site_reports where status='submitted';
update daily_site_reports d set author_id=(select pf.id from pf where pf.n = 1 + (s.n*7) % pf.c),
  entered_by_ids = case when s.n%3=0 then array[(select pf.id from pf where pf.n = 1 + (s.n*5) % pf.c)] else '{}' end,
  checked_by_ids = case when s.n%4=0 then array[(select pf.id from pf where pf.n = 1 + (s.n*3) % pf.c)] else '{}' end,
  foreman_person_id = case when s.n%2=0 then (select p.id from people p join pf on pf.id=p.profile_id order by md5(p.id::text||s.n) limit 1) else d.foreman_person_id end from sub s where s.id=d.id;
update dsr_progress_lines l set work_order_line_id=null, description='Loose work' where report_id in (select id from sub where n%5=0) and md5(l.id::text) < '8';
update boq_items set rate=0 where md5(id::text) < '4' and catalogue_item_id is null;
select pg_temp.round('mixed parties');
savepoint a;
update profiles set status='disabled' where role in ('Admin','Finance') and id not in (select id from profiles where role in ('Admin','Finance') order by md5(id::text) limit 2);
select pg_temp.round('two office people');
update profiles set status='disabled' where role in ('Admin','Finance');
update profiles set built_in_role=null where built_in_role in ('quantity_surveyor','project_control_manager');
select pg_temp.round('no office people');
update projects set project_manager_id=null where md5(id::text) < '8';
update work_orders w set responsible_person_id=(select id from profiles p where p.built_in_role='site_supervisor' and p.org_id=w.org_id order by md5(p.id::text||w.id) limit 1) where md5(w.id::text) < 'a';
select pg_temp.round('supervisors');
update organizations set daily_report_validate_roles=array['site_supervisor'];
select pg_temp.round('organisation role');
select s, who, left(n,120) from res order by s, who;
select 'DIFFERENT', count(*) filter (where o is distinct from n), 'of', count(*) from res;
select * from res where o is distinct from n limit 5;
rollback;
begin;
-- Rollback of 3378: the rule stands in each function again.
create or replace function public.old_get_expense_claim_approval_routes(p_ids uuid[])
 RETURNS TABLE(claim_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_claims jsonb;    -- the waiting claims, in the order of the read
  v_projects uuid[];
  v_figures jsonb;   -- project -> its figures
  v_lines jsonb;     -- project and category -> the figures of the budget line
begin
  v_claims := (select jsonb_agg(jsonb_build_object('id', c.id, 'org_id', c.org_id, 'claimant_id', c.claimant_id, 'project_id', c.project_id,
                        'budget_category', c.budget_category, 'amount', c.amount, 'currency', c.currency, 'submitted_at', c.submitted_at,
                        'imprest_float_id', c.imprest_float_id, 'imprest_month', c.imprest_month))
                 from public.expense_claims c
                where c.id = any (p_ids) and c.status = 'Submitted');
  if v_claims is null then return; end if;   -- mut:no_claims_no_work
  v_projects := array(select distinct x.project_id from jsonb_to_recordset(v_claims) x(org_id uuid, project_id uuid, budget_category text, amount numeric)
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active'));
  v_figures := coalesce((select jsonb_object_agg(f.project_id, f.figures) from public.spend_approval_project_figures(v_projects) f), '{}');
  v_lines := coalesce((select jsonb_object_agg(l.project_id || ' ' || l.category, l.figures) from public.spend_approval_line_figures(v_projects) l), '{}');
  return query
  with base as materialized (                         -- 3161: read once; the final list names exc several times
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           r.stand_ins,                                                                                       -- 2910
           (c.imprest_float_id is not null and (select public.holds_spend_approval_authority(public.auth_role()))   -- 3161: asked once   -- mut:authority_once
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from jsonb_to_recordset(v_claims) c(id uuid, org_id uuid, claimant_id uuid, project_id uuid, budget_category public.budget_category, amount numeric,
             currency text, submitted_at timestamptz, imprest_float_id uuid, imprest_month date)
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when v_figures ? c.project_id::text and c.budget_category is not null and c.amount >= 0
                  then (v_figures->c.project_id::text) || coalesce(v_lines->(c.project_id || ' ' || c.budget_category), '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end, null::uuid) r),
  routed as (
    select b.*, case when b.exc then s.ids else b.approver_ids end as ids
      from base b
      left join lateral (
        select coalesce(array_agg(sa.profile_id order by sa.profile_id) filter (
                 where sa.profile_id is distinct from b.claimant_id and sa.profile_id is distinct from b.plan_by
                   and pf.status = 'active' and pf.org_id = b.org_id and public.holds_spend_approval_authority(pf.role)), '{}') as ids
          from public.spend_approvers sa join public.profiles pf on pf.id = sa.profile_id
         where sa.org_id = b.org_id and sa.project_id is null) s on b.exc)
  select b.id,
         case when not b.exc then b.p_route when cardinality(b.ids) > 0 then 'org' else 'admin' end,
         b.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf.id, 'full_name', pf.full_name)
                            || case when b.exc then '{}'::jsonb else public.spend_route_stood_for(b.stand_ins, pf.id) end)
                           order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b;
end $function$;

create function pg_temp.ca(u uuid, f text) returns text language plpgsql as $$ declare r text; begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub',u,'role','authenticated')::text end, true); set local role authenticated;
  execute format('select count(*) || '' '' || md5(coalesce(string_agg(q::text, ''|'' order by n),'''')) || '' '' || coalesce(string_agg(distinct q.route, '',''),'''') from %s(%L) with ordinality q(a,route,c,d,e,f,g,h,n)', f, (select string_agg(x, ',') from (select '{' || string_agg(id::text, ',') || '}' x from pg_temp.cid) z)) into r;
  reset role; return r; exception when others then reset role; return sqlstate||' '||sqlerrm; end $$;
create temp table cid as select id from expense_claims where status in ('Submitted','Approved') order by (status='Submitted') desc, id limit 400; grant select on cid to public;
create temp table res2(who text, o text, n text);
do $$ declare p record; begin
  for p in select distinct on (org_id, role, built_in_role, status) id, role::text || '/' || coalesce(built_in_role,'-') || '/' || status k from profiles order by org_id, role, built_in_role, status, id loop
    insert into res2 values (p.k, pg_temp.ca(p.id,'old_get_expense_claim_approval_routes'), pg_temp.ca(p.id,'get_expense_claim_approval_routes'));
  end loop;
  insert into res2 values ('visitor', pg_temp.ca(null,'old_get_expense_claim_approval_routes'), pg_temp.ca(null,'get_expense_claim_approval_routes'));
end $$;
select who, left(n,110) from res2;
select 'CLAIMS DIFFERENT', count(*) filter (where o is distinct from n), 'of', count(*) from res2;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', md5('lf-user-finance_officer-1')::uuid, 'role','authenticated')::text, true) \g /dev/null
\timing on
select 'old', count(*) from old_get_expense_claim_approval_routes((select array_agg(id) from pg_temp.cid));
select 'new', count(*) from get_expense_claim_approval_routes((select array_agg(id) from pg_temp.cid));
select 'old', count(*) from old_get_expense_claim_approval_routes((select array_agg(id) from pg_temp.cid));
select 'new', count(*) from get_expense_claim_approval_routes((select array_agg(id) from pg_temp.cid));
rollback;
