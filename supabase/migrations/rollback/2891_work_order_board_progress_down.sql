-- Undo 2891: the work-order list goes back to its three table reads (the client change is reverted with it).
drop function if exists public.work_order_board_progress();
