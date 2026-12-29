-- 3174 (#2286): cheaper ledger reads for purchase capture. Nothing here changes a revision, a line, an amount or a grant.
-- 1. The ledger feed looks a batch of vouchers up by number, without the voucher type (ledgerMirrorFeed.ts), so the index on
--    (org_id, voucher_type, voucher_no) could not bound it and every line of the organization was read. The voucher index of
--    both mirrors now leads with the number. A lookup by type and number uses the same index, so the feed maintains no extra
--    one. A read by voucher type alone keeps erp_gl_entry_mirror_org_voucher_date_account_idx.
-- 2. purchase_capture_ledger_page built the full revision for every page: about nine tenths of a page's time at 15,000 lines.
--    A page now also returns a witness. A caller that repeats the revision and witness of its previous page gets the revision
--    back without building it, but only when no row behind it was rewritten. Any difference builds the revision as before.
-- The page's newest definition is 0866 plus the guard line of 1209 and the search path of 2690.
-- drops: purchase_capture_ledger_page(uuid,integer,uuid,text,text) | "declare v_org uuid := public.auth_org_id(); v_lines jsonb; v_last uuid; v_more boolean; v_revision text; v_binding uuid; v_count integer; v_tier text; v_company text;" | The witness variable joins the list.
-- drops: purchase_capture_ledger_page(uuid,integer,uuid,text,text) | "return jsonb_build_object('lines',v_lines,'revision',v_revision,'next_cursor',case when v_more then v_last end);" | The answer also carries the witness.
-- Test: supabase/tests/3174_capture_ledger_reads.test.sql. Rollback: rollback/3174_capture_ledger_reads_down.sql.
drop index public.erp_gl_entry_mirror_org_voucher_idx;
create index erp_gl_entry_mirror_org_voucher_idx on public.erp_gl_entry_mirror (org_id, voucher_no, voucher_type);
drop index public.erp_payment_ledger_mirror_org_voucher_idx;
create index erp_payment_ledger_mirror_org_voucher_idx on public.erp_payment_ledger_mirror (org_id, voucher_no, voucher_type);

-- Names the stored version (place and writing transaction) of every row that capture_revision reads, with the revision itself.
-- Postgres gives a row a new version on every write, so an equal witness proves the revision still holds. A write that decides
-- nothing also moves the witness; the page then builds the revision and finds it unchanged.
-- Keep the tables in step with capture_revision; the test compares the two lists.
create function public.capture_revision_witness(p_org uuid, p_revision text) returns text
language sql stable set search_path = public, pg_catalog, pg_temp as $$
  select encode(sha256(convert_to(concat_ws('|', p_revision,
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_purchase_documents t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.procurement_erp_links t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_purchase_document_marks t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_gl_entry_mirror t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_account_mirror t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.budget_category_account_map t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_journal_line_links t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.external_org_bindings t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.external_refs t where t.org_id = p_org and t.domain in ('companies', 'procurement')),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.companies t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.projects t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.procurements t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.purchase_orders t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.procurement_receipts t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.procurement_invoices t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.payments t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_purchase_captures t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.erp_capture_invoice_assignments t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.external_domain_ownership t where t.org_id = p_org),
    (select concat(count(*),':',sum(hashtextextended(concat(t.ctid,':',t.xmin),0))) from public.organizations t where t.id = p_org)
  ), 'UTF8')), 'hex')
$$;
revoke all on function public.capture_revision_witness(uuid,text) from public, anon, authenticated, service_role;

drop function public.purchase_capture_ledger_page(uuid,integer,uuid);
create function public.purchase_capture_ledger_page(p_cursor uuid default null, p_limit integer default 500, p_project_id uuid default null,
  p_revision text default null, p_witness text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_lines jsonb; v_last uuid; v_more boolean; v_revision text; v_witness text; v_binding uuid; v_count integer; v_tier text; v_company text;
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
  -- The caller repeats the revision and witness of its previous page. When no row behind that revision was rewritten since, it still holds.
  if p_revision is not null and p_witness is not null then v_witness := public.capture_revision_witness(v_org,p_revision); end if;
  if v_witness = p_witness then v_revision := p_revision;
  else
    v_revision := public.purchase_capture_source_page(null,null,1)->>'revision';
    v_witness := public.capture_revision_witness(v_org,v_revision);
  end if;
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
  return jsonb_build_object('lines',v_lines,'revision',v_revision,'witness',v_witness,'next_cursor',case when v_more then v_last end);
end $$;
revoke all on function public.purchase_capture_ledger_page(uuid,integer,uuid,text,text) from public, anon;
grant execute on function public.purchase_capture_ledger_page(uuid,integer,uuid,text,text) to authenticated, service_role;
