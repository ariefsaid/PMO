-- Rollback of 3189: the two daily sales reads and their internal helpers go. Nothing else changed in that migration.
drop function if exists public.daily_sales_totals(jsonb);
drop function if exists public.daily_sales_page(jsonb);
drop function if exists public.dsr_sales_filter(jsonb, boolean);
drop function if exists public.dsr_sales_uuid(jsonb, text);
drop function if exists public.dsr_sales_date(jsonb, text);
