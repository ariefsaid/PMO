-- Rollback of 2895: drops the three refusal triggers and their function, restores assert_sales_invoice_approver (0275)
-- and budget_activator (2843).

drop trigger if exists procurements_refuse_billing_officer_paid on public.procurements;
drop trigger if exists payments_refuse_billing_officer on public.payments;
drop trigger if exists bill_match_exceptions_refuse_billing_officer on public.bill_match_exceptions;
drop function if exists public.refuse_billing_officer();

create or replace function public.assert_sales_invoice_approver(p_si_id uuid, p_author_user_id uuid, p_actor uuid)
  returns void language plpgsql stable set search_path = public as $$
begin
  if p_author_user_id is null
     and not exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = p_si_id) then
    raise exception 'sales invoice has no recorded author — SoD cannot be verified'
      using errcode = '42501', detail = 'sod-author-missing';
  end if;
  if p_author_user_id = p_actor
     or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = p_si_id and a.user_id = p_actor) then
    raise exception 'approver must differ from author (SoD)' using errcode = '42501', detail = 'sod-self-approval';
  end if;
end; $$;
revoke all on function public.assert_sales_invoice_approver(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.budget_activator() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.auth_role() in ('Admin','Executive','Finance')
      or (public.auth_role() = 'Project Manager'
          and public.actor_built_in_role() is not distinct from 'operational_manager'), false)
$$;
revoke all on function public.budget_activator() from public, anon, authenticated;
grant execute on function public.budget_activator() to service_role;
