-- Reverses 2954_pa_capture_vendor_invoice.sql: capture_vendor_invoice back to its 2690 body (step, then bill, for everyone).
create or replace function public.capture_vendor_invoice(p_procurement_id uuid, p_status procurement_invoice_status, p_invoice_date date,
  p_reference_number text default null, p_amount numeric default null, p_notes text default null, p_tax_treatment text default null,
  p_tax_amount numeric default null, p_tax_rate numeric default null, p_tax_template text default null,
  p_tax_base_numerator integer default 1, p_tax_base_denominator integer default 1, p_external_ref text default null,
  p_withheld_amount numeric default 0, p_withheld_pph_type text default null)
  returns procurement_invoices language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_invoice public.procurement_invoices;
begin
  perform public.assert_not_light();
  perform transition_procurement(p_procurement_id, 'Vendor Invoiced'::procurement_status, p_notes);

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

  return v_invoice;
end; $$;
