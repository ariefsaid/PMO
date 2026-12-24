-- 3051: find a purchase's stock documents by the purchase. The project money figures ask, for every purchase, whether stock
-- was received against it; without this index each question read every stock document of the organisation. The Approvals
-- badge, budget positions, approval routes and Home all pass through that question. No result changes.
-- Reversal: rollback/3051_stock_documents_by_purchase_index_down.sql.
create index if not exists stock_documents_org_procurement_idx
  on public.stock_documents (org_id, procurement_id) where procurement_id is not null;
