-- Rollback of 3239: its functions go. Roll back the later migrations of the epic first.
drop function public.payment_request_step_facts(uuid, text);
drop function public.payment_request_received_value(uuid);
drop function public.payment_request_make_bill(uuid);
drop function public.payment_request_payer_refusal(uuid, uuid, uuid);
drop function public.payment_request_bill_files(uuid);
drop function public.payment_request_fast_track_bills();
drop function public.payment_request_set_first_payment_tax(uuid, text, numeric);
drop function public.payment_request_move_route(uuid, text, text);
drop function public.payment_request_link_order(uuid, uuid);
drop function public.payment_request_take_over(uuid);
drop function public.payment_request_refresh_holders();
drop function public.payment_request_step_people_save(text, uuid[], uuid[]);
drop function public.payment_request_record_match_lines(uuid, jsonb, text);
drop function public.payment_request_decide(uuid, text, text, text, text, numeric);
