-- Rollback of 3250: the policies, the read right, the indexes and the two internal parts go. The tables are locked again, as 3248 made them.
drop function public.payment_request_require_prices();
drop function public.payment_request_require_role(text[], text);
drop index public.payment_lists_org_created_idx;
drop index public.payment_list_events_list_idx;
drop index public.payment_list_lines_list_idx;
revoke select on public.payment_lists, public.payment_list_lines, public.payment_list_events from authenticated;
drop policy opm_no_overhead on public.payment_list_events;
drop policy opm_no_overhead on public.payment_list_lines;
drop policy opm_no_overhead on public.payment_lists;
drop policy price_hidden_deny on public.payment_list_lines;
drop policy payment_list_events_select on public.payment_list_events;
drop policy payment_list_lines_select on public.payment_list_lines;
drop policy payment_lists_select on public.payment_lists;
drop function public.rule_sees_payment_lists();
