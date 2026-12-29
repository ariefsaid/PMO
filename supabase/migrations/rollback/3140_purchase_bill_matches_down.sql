-- rollback/3140_purchase_bill_matches_down.sql — undo 3140: the read of all bill matches of one purchase.
-- No data changes. Roll the app back first: the 3140 app calls this function.
drop function if exists public.get_purchase_bill_matches(uuid);
