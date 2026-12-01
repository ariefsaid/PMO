-- The Project Administrator records a supplier bill in one step (#1409, journey JOB-PAR AC-PAR-013).
-- capture_vendor_invoice moved the purchase to Vendor Invoiced before inserting the bill, and 2953's pa_assert_records_step refuses
-- Vendor Invoiced with no bill, so this role's capture always failed. For this role only, the bill is recorded first: its insert is
-- gated by create_procurement_invoice (approved project purchase, prices shown, not ERP-owned, project only) and moves the purchase
-- on; the step after it is then a no-op. Everyone else keeps step-then-bill, so who may capture is unchanged: Admin, Finance and the
-- Project Administrator; a manager or an Engineer job role is still refused. Same transaction either way; the guard is untouched.
create or replace function public.capture_vendor_invoice(p_procurement_id uuid, p_status procurement_invoice_status, p_invoice_date date,
  p_reference_number text default null, p_amount numeric default null, p_notes text default null, p_tax_treatment text default null,
  p_tax_amount numeric default null, p_tax_rate numeric default null, p_tax_template text default null,
  p_tax_base_numerator integer default 1, p_tax_base_denominator integer default 1, p_external_ref text default null,
  p_withheld_amount numeric default 0, p_withheld_pph_type text default null)
  returns procurement_invoices language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_invoice public.procurement_invoices;
  -- transition_procurement admits Admin and Finance to Vendor Invoiced by access level; the Project Administrator only through
  -- pa_assert_records_step, which needs the bill to exist.
  v_bill_first boolean := coalesce(public.auth_role()::text not in ('Admin', 'Finance'), true)
                          and public.actor_holds_job_role('project_administrator');                      -- mut:pa_bill_first
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();  -- this body writes (the note below), so it carries the gate itself (0173)  -- mut:pa_active
  if not v_bill_first then
    perform transition_procurement(p_procurement_id, 'Vendor Invoiced'::procurement_status, p_notes);
  end if;

  v_invoice := create_procurement_invoice(
    p_procurement_id, p_status, p_invoice_date, p_reference_number, p_amount,
    p_tax_treatment  => p_tax_treatment,
    p_tax_amount     => p_tax_amount,
    p_tax_rate       => p_tax_rate,
    p_tax_template   => p_tax_template,
    p_tax_base_numerator => p_tax_base_numerator,
    p_tax_base_denominator => p_tax_base_denominator,
    p_external_ref   => p_external_ref,
    p_withheld_amount => p_withheld_amount,
    p_withheld_pph_type => p_withheld_pph_type);

  if v_bill_first then
    -- No-op once the bill moved it; on a purchase the bill could not move (Cancelled) it refuses and rolls the bill back.
    perform transition_procurement(p_procurement_id, 'Vendor Invoiced'::procurement_status, p_notes);  -- mut:pa_trailing_step
    -- The person's own note replaces the derived one on the step the bill recorded.
    if p_notes is not null then
      update public.procurement_status_events e set notes = p_notes
       where e.id = (select x.id from public.procurement_status_events x
                      where x.procurement_id = p_procurement_id and x.to_status = 'Vendor Invoiced' and x.actor_id = auth.uid()
                      order by x.created_at desc limit 1);
    end if;
  end if;
  return v_invoice;
end; $$;
