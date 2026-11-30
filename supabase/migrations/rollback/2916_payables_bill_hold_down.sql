-- rollback/2916_payables_bill_hold_down.sql — undo 2916: the payables list's set-based hold read.
drop function if exists public.payables_bill_hold(uuid[]);
