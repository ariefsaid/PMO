-- 2880: the Billing plan link's last question, "is a plan set?", answered inside billing_entry_links() (speed build, #3021).
-- Receivables, the Finance hub and the Billing board read the plan settings and the month targets (two requests) only to
-- decide whether the Billing plan link shows. This adds has_plan_settings: a monthly target, any month target, or the reminder
-- on, the client's own rule. SECURITY INVOKER, so the tables' own RLS (org scope, money-role restrictive policy) decides what the
-- caller sees exactly as the two reads did. The other two columns are 2876's, unchanged. Writes nothing.
-- Proven by supabase/tests/2880_billing_entry_links_settings.test.sql. Reverse: rollback/2880_billing_entry_links_settings_down.sql.
-- drops: billing_entry_links() | "end, false)" | the board answer is no longer the last column, so the same line now ends with a comma
begin;
drop function public.billing_entry_links();
create function public.billing_entry_links()
  returns table (has_plan_candidates boolean, has_board_claims boolean, has_plan_settings boolean)
  language sql stable security invoker set search_path = public as $$
  select
    coalesce(case when (select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') then
      exists (
        select 1
          from public.projects pr
          cross join lateral (select public.get_project_billing(pr.id) as j) g
          cross join lateral jsonb_array_elements(coalesce(g.j -> 'boq', '[]'::jsonb)) l(x)
          cross join lateral jsonb_array_elements(coalesce(l.x -> 'allocations', '[]'::jsonb)) a(x)
          join public.boq_items b on b.id = (a.x ->> 'boq_item_id')::uuid
          join public.work_orders wo on wo.id = (a.x ->> 'work_order_id')::uuid
         where pr.archived_at is null
           and exists (select 1 from public.work_order_acceptances ac where ac.project_id = pr.id and ac.status = 'Confirmed')
           and (a.x ->> 'accepted_quantity') is not null
           and (a.x ->> 'accepted_quantity')::numeric > (a.x ->> 'claimed_quantity')::numeric
      ) or exists (
        select 1
          from public.work_order_billing b
          join public.projects pr on pr.id = b.project_id
         where pr.archived_at is null
           and b.line_count = 0 and b.figures_complete and b.remaining > 0 and b.status in ('Issued', 'Closed')
           and not exists (select 1 from public.work_order_lines wl where wl.work_order_id = b.work_order_id)
      )
    end, false),
    coalesce(case when public.is_active_member() and public.auth_org_id() is not null
                   and public.auth_role() in ('Admin', 'Executive', 'Finance') then
      exists (
        select 1
          from public.progress_claims pc
          join public.projects p on p.id = pc.project_id
         where pc.org_id = public.auth_org_id()
           and pc.withdrawn_at is null
           and exists (select 1 from public.claim_billing_stages s where s.claim_id = pc.id)
           and not exists (select 1 from public.sales_invoices si where si.id = pc.id)
      )
    end, false),
    -- The plan link also shows once a plan is set (BillingPlanLink: a monthly target, a month target or the reminder on).
    exists (select 1 from public.org_billing_plan_settings s where s.monthly_target is not null or s.done_not_claimed_reminder_on)
      or exists (select 1 from public.billing_plan_month_targets)
$$;
revoke all on function public.billing_entry_links() from public, anon;
grant execute on function public.billing_entry_links() to authenticated, service_role;
commit;
