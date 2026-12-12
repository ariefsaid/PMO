-- #3485: a work order's end date is never before its start date when both are set.
-- NOT VALID: one existing Draft broke the rule when this was written (12 Dec 2026), and its dates are
-- the owner's to correct. New rows and every edit are checked now. Run VALIDATE CONSTRAINT once
-- no row breaks the rule.
alter table public.work_orders add constraint work_orders_end_on_or_after_start
  check (start_date is null or end_date is null or end_date >= start_date) not valid;
