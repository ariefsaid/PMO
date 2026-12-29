-- Rollback of 3174: the ledger page as it was before (0866 with the guard of 1209 and the search path of 2690), without the witness, and the two voucher indexes of 0335 and 0382.
-- An edge function that still sends a witness only does so after a page returned one, so it reads this page unchanged.
drop function if exists public.purchase_capture_ledger_page(uuid,integer,uuid,text,text);
create or replace function public.purchase_capture_ledger_page(p_cursor uuid default null, p_limit integer default 500, p_project_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_lines jsonb; v_last uuid; v_more boolean; v_revision text; v_binding uuid; v_count integer; v_tier text; v_company text;
begin
  perform public.assert_not_light();
  if auth.uid() is null or v_org is null or not public.is_active_member() or public.auth_role()::text is distinct from 'Admin' then
    raise exception 'Only an active Admin can read purchase history.' using errcode='42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then raise exception 'invalid page size' using errcode='22023'; end if;
  if p_project_id is not null and not exists(select 1 from public.projects where id=p_project_id and org_id=v_org) then raise exception 'project not found' using errcode='P0002'; end if;
  select count(*), (array_agg(id))[1], (array_agg(external_tier))[1], (array_agg(nullif(btrim(config->>'company'),'')))[1] into v_count, v_binding, v_tier, v_company
    from public.external_org_bindings where org_id=v_org and status='active' and activated_at is not null;
  if v_count <> 1 then return jsonb_build_object('outcome','refused','reason','binding_unavailable','erp_write',false); end if;
  if v_tier <> 'erpnext' then return jsonb_build_object('outcome','refused','reason','unsupported_adapter','erp_write',false); end if;
  v_revision := public.purchase_capture_source_page(null,null,1)->>'revision';
  with candidates as (
    select g.*, d.id as document_id, l.procurement_id as document_purchase_id,
      project.project_id, journal.procurement_id as journal_purchase_id,
      case when a.id is null then 'unknown'
        when a.root_type='Asset' then 'capital_spending'
        when a.root_type='Expense' and exists(select 1 from public.budget_category_account_map m where m.org_id=g.org_id and m.erp_account=g.account) then 'mapped'
        else 'unmapped' end as classification
    from public.erp_gl_entry_mirror g
    left join public.erp_purchase_documents d on g.company=v_company and d.org_id=g.org_id and d.erp_doctype=g.voucher_type and d.erp_name=g.voucher_no
    left join public.procurement_erp_links l on l.erp_purchase_document_id=d.id
    left join lateral (
      select case when count(distinct entry.key) = 1 then min(entry.key)::uuid end as project_id
      from public.external_org_bindings b cross join lateral jsonb_each_text(coalesce(b.config->'project_map','{}'::jsonb)) entry
      where b.org_id=g.org_id and b.id=v_binding
        and v_company=g.company and entry.value=g.project
        and entry.key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    ) project on true
    left join public.erp_journal_line_links journal on journal.org_id=g.org_id and journal.project_id=project.project_id
      and journal.erp_doctype=g.voucher_type and journal.voucher_no=g.voucher_no and journal.account=g.account
    left join public.erp_account_mirror a on a.org_id=g.org_id and a.company=g.company and a.erp_name=g.account and not a.is_group
    where g.org_id=v_org and not g.is_cancelled and (p_cursor is null or g.id>p_cursor)
      and (p_project_id is null or project.project_id=p_project_id)
    order by g.id limit p_limit + 1
  ), page as (select * from candidates order by id limit p_limit)
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('kind',public.capture_source_kind(c.voucher_type),'debit',c.debit::text,'credit',c.credit::text) order by c.id),'[]'::jsonb), max(c.id::text)::uuid,
    (select count(*) > p_limit from candidates)
    into v_lines,v_last,v_more from page c;
  return jsonb_build_object('lines',v_lines,'revision',v_revision,'next_cursor',case when v_more then v_last end);
end $$;
revoke all on function public.purchase_capture_ledger_page(uuid,integer,uuid) from public, anon;
grant execute on function public.purchase_capture_ledger_page(uuid,integer,uuid) to authenticated, service_role;
drop function if exists public.capture_revision_witness(uuid,text);
drop index if exists public.erp_gl_entry_mirror_org_voucher_idx;
create index erp_gl_entry_mirror_org_voucher_idx on public.erp_gl_entry_mirror (org_id, voucher_type, voucher_no);
drop index if exists public.erp_payment_ledger_mirror_org_voucher_idx;
create index erp_payment_ledger_mirror_org_voucher_idx on public.erp_payment_ledger_mirror (org_id, voucher_type, voucher_no);
