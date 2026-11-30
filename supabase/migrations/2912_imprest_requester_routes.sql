-- 2912_imprest_requester_routes.sql — the site-cash page asks for every waiting line's route in ONE call (N9).
-- A SECURITY INVOKER wrapper: its body only calls the existing single-record read per (kind, id) pair, so every
-- gate, access rule and answer stays inside get_imprest_requester_route (1568). Nothing is re-implemented here.
-- Kinds and ids are parallel arrays (the single read takes text for both); at most 200 pairs are answered
-- (the page's own list bound). A refusal the single read raises is caller-wide (inactive or light account), so the
-- batch raises the same error for the same caller; a record the caller may not be told about is an `unavailable` row.
-- Reads only. REVERSE: rollback/2912_imprest_requester_routes_down.sql

create function public.get_imprest_requester_routes(p_kinds text[], p_ids text[])
returns table (kind text, record_id text, route json)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select t.k, t.i, public.get_imprest_requester_route(t.k, t.i)
    from unnest(p_kinds, p_ids) with ordinality as t(k, i, n)
   where t.n <= 200
   order by t.n
$$;

revoke all on function public.get_imprest_requester_routes(text[], text[]) from public, anon;
grant execute on function public.get_imprest_requester_routes(text[], text[]) to authenticated;
