-- Rollback of 3266: both ERP release rows go. A kind without a row is refused.
delete from public.payment_request_erp_release where kind in ('erpnext', 'odoo');
