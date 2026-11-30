-- Rollback of 2876_billing_entry_links.sql: the read function only; no data is touched.
drop function if exists public.billing_entry_links();
