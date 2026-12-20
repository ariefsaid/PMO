-- Refuse to remove a replaced API; DROP without CASCADE also protects dependants.
select public.assert_purchase_list_page_3023();
drop function public.purchase_list_page(timestamptz, uuid, jsonb);
drop function public.assert_purchase_list_page_3023();
