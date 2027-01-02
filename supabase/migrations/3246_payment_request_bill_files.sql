-- Payment requests, second story: the files of the requests behind the bills of one purchase.
-- The files stay on the request. The caller must read both the purchase (the rules of its row policies) and the amounts of the request, because the files show them. A replaced file is left out,
-- unless a document still uses it.
-- Test: supabase/tests/3246_payment_request_bill_files.test.sql. Rollback: rollback/3246_payment_request_bill_files_down.sql.
-- drops: payment_request_bill_files(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body

create or replace function public.payment_request_bill_files(p_procurement_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if not exists (select 1 from public.procurements p
                  where p.id = p_procurement_id and p.org_id = (select public.auth_org_id())                                                -- mut:pr_files_org
                    and public.actor_shown_prices() and public.actor_sees_procurement(p.id)
                    and (not public.actor_holds_job_role('project_administrator') or p.project_id is not null or p.requested_by_id = (select auth.uid()))
                    and (coalesce((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance'), false)
                         or p.requested_by_id = (select auth.uid()) or public.actor_may_order_purchases()
                         or (public.actor_bill_job_role() = 'equipment_officer'
                             and (p.org_id, p.purchase_type_id) in (select t.o_org_id, t.o_id from public.rule_rental_purchase_types() t)))) then  -- mut:pr_files_purchase
    raise exception 'purchase not found' using errcode = 'P0002'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('invoice_id', i.id, 'request_id', r.id, 'number', r.number, 'file_id', f.id, 'path', f.path,
             'name', f.name, 'size', f.size, 'mime', f.mime, 'uploaded_at', f.uploaded_at) order by r.number, f.uploaded_at, f.id), '[]')
            from public.procurement_invoices i
            join public.payment_requests r on r.id = i.payment_request_id and public.payment_request_actor_reads(r.id)                      -- mut:pr_files_reader
                                         and r.id in (select public.payment_request_priced())                           -- mut:pr_files_prices
            join public.payment_request_files f on f.request_id = r.id
           where i.procurement_id = p_procurement_id
             and (not exists (select 1 from public.payment_request_files n where n.request_id = r.id and n.replaces_file_id = f.id)          -- mut:pr_files_replaced
                  or exists (select 1 from public.payment_request_document_files l where l.file_id = f.id and l.unlinked_at is null)));      -- mut:pr_files_in_use
end $$;
