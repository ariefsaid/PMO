-- 3169_settings_functions_own_org.sql — the five stock and site-report settings functions answer for the caller's organisation, as
-- the sibling settings functions do. For any other id a signed-in caller gets the default. A call without a signed-in user (server
-- functions, scheduled jobs, service-role triggers) keeps its answer. Language, volatility, security mode, search_path and grants
-- are unchanged. Reverse: rollback/3169_settings_functions_own_org_down.sql

-- drops: stock_wo_transfers_on(uuid) | "select coalesce((select o.stock_wo_transfers from public.organizations o where o.id = p_org), false)" | the same lookup and default, for the caller's organisation when a person is signed in
-- drops: stock_reservations_on(uuid) | "select coalesce((select o.stock_reservations from public.organizations o where o.id = p_org), false)" | the same lookup and default, for the caller's organisation when a person is signed in
-- drops: stock_proof_timing_of(uuid) | "select coalesce((select o.stock_proof_timing from public.organizations o where o.id = p_org), 'before_posting')" | the same lookup and default, for the caller's organisation when a person is signed in
-- drops: stock_transfer_mode_of(uuid) | "select coalesce((select o.stock_transfer_mode from public.organizations o where o.id = p_org), 'one_step')" | the same lookup and default, for the caller's organisation when a person is signed in
-- drops: dsr_stock_issue_on(uuid) | "select coalesce((select o.dsr_stock_issue from public.organizations o where o.id = p_org), false)" | the same lookup and default, for the caller's organisation when a person is signed in

CREATE OR REPLACE FUNCTION public.stock_wo_transfers_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_wo_transfers from public.organizations o where o.id = p_org
                      and ((select auth.uid()) is null or o.id = (select public.auth_org_id()))), false) $function$;

CREATE OR REPLACE FUNCTION public.stock_reservations_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_reservations from public.organizations o where o.id = p_org
                      and ((select auth.uid()) is null or o.id = (select public.auth_org_id()))), false) $function$;

CREATE OR REPLACE FUNCTION public.stock_proof_timing_of(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_proof_timing from public.organizations o where o.id = p_org
                      and ((select auth.uid()) is null or o.id = (select public.auth_org_id()))), 'before_posting') $function$;

CREATE OR REPLACE FUNCTION public.stock_transfer_mode_of(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_transfer_mode from public.organizations o where o.id = p_org
                      and ((select auth.uid()) is null or o.id = (select public.auth_org_id()))), 'one_step') $function$;

CREATE OR REPLACE FUNCTION public.dsr_stock_issue_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.dsr_stock_issue from public.organizations o where o.id = p_org
                      and ((select auth.uid()) is null or o.id = (select public.auth_org_id()))), false) $function$;
