-- Payment requests in an organisation whose ERP owns purchases: one release row for each ERP kind, both not ready.
-- The table is in 3230, because payment_request_off_reason (3231) reads it. A kind without a row was already refused.
-- No migration sets a row ready. operator_set_payment_request_erp_ready does that, with the service role, after the proof for that kind passed.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3266_payment_request_erp_release_down.sql.
insert into public.payment_request_erp_release (kind) values ('erpnext'), ('odoo');
