-- Rollback of 3270: the helpers, the nine tables and the row type of the daily profit contract go. Run 3271's rollback first.
-- The rows of these tables go with them. No other table changed in that migration.
drop function if exists public.dp_cost_groups(uuid);
drop function if exists public.org_working_days(uuid, date, date);
drop function if exists public.dp_month_part(numeric, integer, boolean, boolean);
drop function if exists public.dp_split_amount(numeric, numeric[]);
drop function if exists public.dp_may_record_bill(uuid);
drop function if exists public.dp_may_write_people_home();
drop function if exists public.dp_may_read(uuid);
drop function if exists public.daily_profit_sees_pay();
drop table if exists public.dp_bill_covers;
drop table if exists public.daily_profit_changes;
drop table if exists public.daily_profit_seals;
drop table if exists public.daily_cost_groups;
drop table if exists public.fuel_prices;
drop table if exists public.daily_profit_settings;
drop table if exists public.equipment_home_projects;
drop table if exists public.people_home_projects;
drop table if exists public.equipment_monthly_costs;
drop function if exists public.dp_assert_same_org();
drop type if exists public.dp_cost_row;
