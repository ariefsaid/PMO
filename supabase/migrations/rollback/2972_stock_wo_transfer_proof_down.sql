-- Rollback for 2972_stock_wo_transfer_proof.sql (#3141).
-- Restores the #2691 guard and pair check, then drops the draft column and the three draft functions.

drop function if exists public.discard_stock_wo_transfer_draft(uuid);
drop function if exists public.post_stock_wo_transfer_draft(uuid, jsonb);
drop function if exists public.create_stock_wo_transfer_draft(jsonb, jsonb, uuid);
drop trigger if exists stock_document_wo_transfer_post_check on public.stock_documents;
drop function if exists public.trg_stock_document_wo_transfer_post();

create or replace function public.guard_stock_wo_transfer() returns trigger
  language plpgsql set search_path = public as $$
begin
  raise exception 'STK_IMMUTABLE: a work-order transfer cannot be changed or deleted; move the stock back instead' using errcode = 'P0001';
end $$;

create or replace function public.check_stock_wo_transfer_pair(p_wot uuid) returns void
  language plpgsql stable security definer set search_path = public as $$
declare t public.stock_wo_transfers; v_ok boolean;
begin
  select * into t from public.stock_wo_transfers where id = p_wot;
  v_ok := (select count(*) = 2 and count(*) filter (where d.kind = 'return' and d.work_order_id = t.from_work_order_id) = 1
                and count(*) filter (where d.kind = 'issue' and d.work_order_id = t.to_work_order_id) = 1
                and bool_and(d.status = 'Posted' and d.warehouse_id = t.warehouse_id and d.project_id = t.project_id and d.org_id = t.org_id)
            from public.stock_documents d where d.wo_transfer_id = p_wot);
  if coalesce(v_ok, false) then
    v_ok := not exists (
      select 1 from (select l.item_id, sum(case when d.kind = 'return' then l.quantity else -l.quantity end) as diff
                       from public.stock_document_lines l join public.stock_documents d on d.id = l.document_id
                      where d.wo_transfer_id = p_wot group by l.item_id) q where q.diff <> 0)
            and not exists (select 1 from public.stock_ledger g join public.stock_documents d on d.id = g.document_id
                             where d.wo_transfer_id = p_wot group by g.item_id, g.warehouse_id having sum(g.qty_delta) <> 0);
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'STK_WOT_INCOMPLETE: a work-order transfer needs its posted return and its posted issue, equal and at one location' using errcode = 'P0001'; end if;
end $$;

alter table public.stock_wo_transfers drop column if exists posted_at;
