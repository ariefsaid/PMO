-- Restores the five settings functions as they were before 3169. Grants are unchanged.

CREATE OR REPLACE FUNCTION public.stock_wo_transfers_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_wo_transfers from public.organizations o where o.id = p_org), false) $function$;

CREATE OR REPLACE FUNCTION public.stock_reservations_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_reservations from public.organizations o where o.id = p_org), false) $function$;

CREATE OR REPLACE FUNCTION public.stock_proof_timing_of(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_proof_timing from public.organizations o where o.id = p_org), 'before_posting') $function$;

CREATE OR REPLACE FUNCTION public.stock_transfer_mode_of(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.stock_transfer_mode from public.organizations o where o.id = p_org), 'one_step') $function$;

CREATE OR REPLACE FUNCTION public.dsr_stock_issue_on(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select o.dsr_stock_issue from public.organizations o where o.id = p_org), false) $function$;
