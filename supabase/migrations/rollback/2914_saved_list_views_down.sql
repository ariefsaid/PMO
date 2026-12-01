-- Reverse of 2914_saved_list_views.sql (#3280 personal saved list views).
drop trigger if exists saved_list_views_stamp_org_id on public.saved_list_views;
drop policy if exists saved_list_views_delete on public.saved_list_views;
drop policy if exists saved_list_views_update on public.saved_list_views;
drop policy if exists saved_list_views_insert on public.saved_list_views;
drop policy if exists saved_list_views_select on public.saved_list_views;
revoke all on public.saved_list_views from authenticated, service_role;
drop table if exists public.saved_list_views;
