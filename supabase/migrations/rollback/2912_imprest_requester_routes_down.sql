-- rollback/2912_imprest_requester_routes_down.sql — removes the batch who-next read added by 2912_imprest_requester_routes.sql.
drop function if exists public.get_imprest_requester_routes(text[], text[]);
