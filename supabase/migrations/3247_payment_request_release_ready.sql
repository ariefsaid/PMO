-- Payment requests, second story: the checks, the one bill and the payer rules are in place, so an organisation may turn payment requests on.
-- This is the last migration of 3240 to 3247. The switch of each organisation stays as it is.
-- Test: supabase/tests/3247_payment_request_release_ready.test.sql. Rollback: rollback/3247_payment_request_release_ready_down.sql.
update public.payment_request_release set checks_ready = true;
