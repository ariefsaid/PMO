-- Withdraw all application clients using this RPC before dropping it.
do $$ begin
  raise exception 'Withdraw all clients using non_working_date_relabel before rollback; then explicitly drop the function';
end $$;
-- drop function public.non_working_date_relabel(date, text, timestamptz, text);
