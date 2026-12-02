-- 2876: do the Billing board and Billing plan entry links have anything behind them? (speed build, #3014)
-- Receivables, the Finance hub and the Billing board read the whole board (billing_board) and the whole plan
-- (billing_plan_candidates) only to learn whether a link shows: rows > 0. This answers that and nothing else, with
-- EXISTS, so it stops at the first row. Same predicates as the two functions it mirrors (2283, 1376), same role
-- gates, SECURITY INVOKER so RLS decides what the caller can see exactly as before. Writes nothing.
-- Proven equal to "the function returns a row" for every role by supabase/tests/2876_billing_entry_links.test.sql.
-- Reverse: rollback/2876_billing_entry_links_down.sql.
begin;
create function public.billing_entry_links()
  returns table (has_plan_candidates boolean, has_board_claims boolean)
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
    end, false)
$$;
revoke all on function public.billing_entry_links() from public, anon;
grant execute on function public.billing_entry_links() to authenticated, service_role;
commit;
