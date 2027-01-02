import { StepEntryProvider } from '@/pages/payment-requests/steps/stepEntry';
/**
 * RecordCaptureForm — Goods Receipt + Supplier Invoice folding (refactor:
 * procurement-detail-dedup). These specs lock the BEHAVIORAL CONTRACT the GR/VI
 * standalone forms previously hand-rolled inline in ProcurementDetails.tsx:
 *   - the `onStage` path stages (does NOT create directly) — no toast, no onCreate
 *   - the exact per-kind fields (GR: ref+status+date, NO amount; VI: ref+amount+status+date)
 *   - the PRESERVED data-testids the unit + e2e BDD layer keys off
 *   - VI status options exclude Paid (N1)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// OD-TAX-1 (#548): the VI capture form PRE-SELECTS the org's `default_tax_treatment`. Only the org
// READ is stubbed — `useTaxTreatmentPreselect` stays the shipped implementation, so what runs below
// is the real seeding behaviour driven by a controllable org row, with no QueryClientProvider or
// AuthProvider standing in for a select.
const orgDefault = vi.hoisted(() => ({ value: 'exclusive' as string | undefined }));
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => orgDefault.value };
});
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({
    data: { procurement: true, procurement_full: true },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

const subcontractPosition = vi.hoisted(() => ({ data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() }));
vi.mock('@/src/hooks/useSubcontract', () => ({ usePoPosition: () => subcontractPosition }));

beforeEach(() => {
  orgDefault.value = 'exclusive';
  setActiveLocale(EN_LOCALE);
  subcontractPosition.data = [];
  subcontractPosition.isPending = false;
  subcontractPosition.isError = false;
});
afterEach(() => resetActiveLocale());
import { render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { RecordCaptureForm, RecordCaptureTrigger } from './RecordCaptureForm';
import { BahasaProvider } from '@/test/bahasa';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const EN_LOCALE = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
const ID_LOCALE = { locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };

function renderForm(props: Partial<React.ComponentProps<typeof RecordCaptureForm>>) {
  const onCreate = props.onCreate ?? vi.fn().mockResolvedValue(undefined);
  const onClose = props.onClose ?? vi.fn();
  render(
    <ToastProvider>
      <RecordCaptureForm
        kind={props.kind ?? 'goods_receipt'}
        onCreate={onCreate}
        onClose={onClose}
        onStage={props.onStage}
        busy={props.busy}
        invoices={props.invoices}
        subcontractPoId={props.subcontractPoId}
        currency={props.currency}
      />
    </ToastProvider>,
  );
  return { onCreate, onClose, onStage: props.onStage };
}

describe('RecordCaptureForm — Goods Receipt kind', () => {
  it('exposes the PRESERVED GR data-testids (form/ref/status/date/save), default status Complete, NO amount', () => {
    renderForm({ kind: 'goods_receipt' });
    const form = screen.getByTestId('form-create-gr');
    expect(within(form).getByTestId('gr-ref-input')).toHaveAttribute('placeholder', 'e.g. DN-44120');
    const status = within(form).getByTestId('gr-status-select') as HTMLSelectElement;
    expect(status.value).toBe('Complete');
    // GR options are exactly Partial + Complete
    expect(Array.from(status.options).map((o) => o.value)).toEqual(['Partial', 'Complete']);
    expect(within(form).getByTestId('gr-date-input')).toBeInTheDocument();
    expect(within(form).getByTestId('btn-save-gr')).toBeInTheDocument();
    // GR has NO amount field
    expect(within(form).queryByTestId('vi-amount-input')).toBeNull();
    expect(form.querySelector('[name="amount"]')).toBeNull();
  });

  it('onStage stages the parsed GR fields and does NOT call onCreate / show a toast', async () => {
    const onStage = vi.fn();
    const { onCreate } = renderForm({ kind: 'goods_receipt', onStage });
    const status = screen.getByTestId('gr-status-select');
    await userEvent.selectOptions(status, 'Partial');
    await userEvent.type(screen.getByTestId('gr-ref-input'), 'DN-99');
    await userEvent.click(screen.getByTestId('btn-save-gr'));

    expect(onCreate).not.toHaveBeenCalled();
    expect(onStage).toHaveBeenCalledTimes(1);
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'createGR',
        status: 'Partial',
        referenceNumber: 'DN-99',
      }),
    );
    // Empty ref becomes null (verified by a second render path below)
  });

  it('empty GR ref stages referenceNumber null', async () => {
    const onStage = vi.fn();
    renderForm({ kind: 'goods_receipt', onStage });
    await userEvent.click(screen.getByTestId('btn-save-gr'));
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'createGR', referenceNumber: null }),
    );
  });
});

describe('RecordCaptureForm — Supplier Invoice kind', () => {
  it('exposes the PRESERVED VI data-testids (form/ref/amount/status/date/save), default status Received, options exclude Paid', () => {
    renderForm({ kind: 'vendor_invoice' });
    const form = screen.getByTestId('form-create-vi');
    expect(within(form).getByTestId('vi-ref-input')).toHaveAttribute('placeholder', 'e.g. INV-2291');
    expect(within(form).getByTestId('vi-amount-input')).toBeInTheDocument();
    const status = within(form).getByTestId('vi-status-select') as HTMLSelectElement;
    expect(status.value).toBe('Received');
    expect(Array.from(status.options).map((o) => o.value)).toEqual(['Received', 'Scheduled']);
    expect(within(form).getByTestId('vi-date-input')).toBeInTheDocument();
    expect(within(form).getByTestId('btn-save-vi')).toBeInTheDocument();
  });

  it('onStage stages the parsed VI fields (amount parsed, ref/null) and skips onCreate', async () => {
    const onStage = vi.fn();
    const { onCreate } = renderForm({ kind: 'vendor_invoice', onStage });
    await userEvent.type(screen.getByTestId('vi-ref-input'), 'INV-7');
    await userEvent.type(screen.getByTestId('vi-amount-input'), '1,250.50');
    // #505: the tax facts are now part of recording a supplier invoice — a deliberate step added to
    // the journey, not a workaround. The GOAL oracle below is unchanged.
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'inclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '123.95');
    await userEvent.click(screen.getByTestId('btn-save-vi'));

    expect(onCreate).not.toHaveBeenCalled();
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'createVI',
        status: 'Received',
        referenceNumber: 'INV-7',
        amount: 1250.5,
        taxTreatment: 'inclusive',
        taxAmount: 123.95,
      }),
    );
  });

  it('FR-SCA-051 uses payable BoQ lines and stages them for the capped subcontract RPC', async () => {
    subcontractPosition.data = [{
      boq_item_id: 'boq-1', item_code: 'L1', description: 'Concrete', unit: 'm3', rate: 100,
      po_qty: 100, revision: 1, verified: 100, verified_not_on_po: 0, verified_at: null,
      disputed: 0, billed: 0, payable: 100,
    }];
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage, subcontractPoId: 'po-1', currency: 'IDR' });
    const line = screen.getByRole('textbox', { name: 'L1 Concrete' });
    await waitFor(() => expect(line).toHaveValue('100'));
    await waitFor(() => expect(screen.getByTestId('vi-amount-input')).not.toHaveValue(''));
    expect(screen.getByTestId('vi-amount-input')).toHaveAttribute('readonly');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'createVI',
      amount: 10000,
      lines: [{ boqItemId: 'boq-1', quantity: 100, rate: 100 }],
    }));
  });

  it('AC-PLC-009: rejects an en-US invoice amount with excess precision before staging', async () => {
    setActiveLocale(EN_LOCALE);
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage });
    await userEvent.type(screen.getByTestId('vi-amount-input'), '1.234');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));

    expect(await screen.findByText(/amount|decimal/i, { selector: 'span[role="alert"]' })).toHaveTextContent(/amount|decimal/i);
    expect(onStage).not.toHaveBeenCalled();
  });

  it('AC-PLC-009: stages an id-ID grouped invoice amount as 1234', async () => {
    setActiveLocale(ID_LOCALE);
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage });
    await userEvent.type(screen.getByTestId('vi-amount-input'), '1.234');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));

    expect(onStage).toHaveBeenCalledWith(expect.objectContaining({ amount: 1234, taxAmount: 0 }));
  });

  // ── #505: the tax facts gate the save ──────────────────────────────────────────────────────
  it('#548 (OD-TAX-1): the tax-treatment select opens PRE-SELECTED to the org default, both options still offered', async () => {
    renderForm({ kind: 'vendor_invoice' });
    const select = screen.getByTestId('vi-tax-treatment-select') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('exclusive'));
    // The empty option stays: pre-selected is not the same as forced, and a user may clear it.
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'inclusive', 'exclusive']);
  });

  it('#548: an INCLUSIVE org gets inclusive — the pre-selection is read from the org, not hardcoded', async () => {
    orgDefault.value = 'inclusive';
    renderForm({ kind: 'vendor_invoice' });
    await waitFor(() =>
      expect((screen.getByTestId('vi-tax-treatment-select') as HTMLSelectElement).value).toBe('inclusive'),
    );
  });

  it('#548: with NO org default readable the select opens EMPTY — a marker is never invented', async () => {
    orgDefault.value = undefined;
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage });
    const select = screen.getByTestId('vi-tax-treatment-select') as HTMLSelectElement;
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    expect(select.value).toBe('');
    expect(screen.getByTestId('btn-save-vi')).toBeDisabled();
    expect(screen.getByTestId('vi-tax-required-hint')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).not.toHaveBeenCalled();
  });

  it('#548: the pre-selection is a starting point — an override reaches the staged record', async () => {
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage });
    const select = screen.getByTestId('vi-tax-treatment-select') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('exclusive'));
    await userEvent.selectOptions(select, 'inclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '1100');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({ taxTreatment: 'inclusive', taxAmount: 1100 }),
    );
  });

  it('#505: Save VI is blocked until a tax treatment is chosen, and staging never fires', async () => {
    // ⚑ The org states nothing, which is the only way this form reaches "no treatment chosen"
    // since #548 pre-selected the control. The #505 guard itself is unchanged and still binding.
    orgDefault.value = undefined;
    const onStage = vi.fn();
    renderForm({ kind: 'vendor_invoice', onStage });
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    expect(screen.getByTestId('btn-save-vi')).toBeDisabled();
    expect(screen.getByTestId('vi-tax-required-hint')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).not.toHaveBeenCalled();

    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    expect(screen.getByTestId('btn-save-vi')).toBeEnabled();
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    // 0 is a REAL answer ("no tax on this invoice"), so it stages as the number 0.
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({ taxTreatment: 'exclusive', taxAmount: 0 }),
    );
  });

  it('#505: a blank tax amount also blocks the save — blank never means 0', async () => {
    renderForm({ kind: 'vendor_invoice' });
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'inclusive');
    // A basis and no amount is still incomplete: 0197/0196 require BOTH, and the pre-selection
    // moved neither half of that.
    expect(screen.getByTestId('btn-save-vi')).toBeDisabled();
  });

  it('#505: a GOODS RECEIPT form renders no tax fields and its save is never gated by them', () => {
    renderForm({ kind: 'goods_receipt' });
    expect(screen.queryByTestId('vi-tax-treatment-select')).not.toBeInTheDocument();
    expect(screen.getByTestId('btn-save-gr')).toBeEnabled();
  });

  // ⛔ #505 — on a FLIPPED (ERPNext-owned) org the ERP computes the tax and owns the answer, so PMO
  // must not ask. An earlier round of this change DID ask and forwarded the answer on the outbound
  // command, where nothing consumed it: the user could state exclusive/11,000 and get back a row
  // saying inclusive/0. Asking for a fact and discarding it is worse than not asking, and this is
  // the assertion that keeps the controls off that path.
  it('#505: a flipped org renders NO tax fields and does not gate save on them', async () => {
    const ownership = await import('@/src/lib/adapterSeam/ownershipCache');
    const spy = vi.spyOn(ownership, 'routeDomainWrite').mockReturnValue('external');
    try {
      renderForm({ kind: 'vendor_invoice', onStage: vi.fn() });
      expect(screen.queryByTestId('vi-tax-treatment-select')).not.toBeInTheDocument();
      expect(screen.queryByTestId('vi-tax-amount-input')).not.toBeInTheDocument();
      expect(screen.queryByTestId('vi-tax-required-hint')).not.toBeInTheDocument();
      // and save is NOT blocked by the fields that are not there. #876 slice 2 (DD-VWH-14, a deliberate UX change): a
      // flipped org now enters the VAT AMOUNT the dispatch sends (0 allowed) — the one gate, owned by AC-VWH-031.
      await userEvent.type(screen.getByTestId('vi-erp-vat-input'), '0');
      expect(screen.getByTestId('btn-save-vi')).toBeEnabled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('RecordCaptureTrigger — GR/VI label + testid overrides', () => {
  it('GR trigger uses btn-create-gr + "Record goods receipt"', () => {
    render(<RecordCaptureTrigger kind="goods_receipt" open={false} onOpen={() => {}} />);
    const trigger = screen.getByTestId('btn-create-gr');
    expect(trigger).toHaveTextContent(/record goods receipt/i);
    // D17: ghost/link styling — never a solid fill at rest
    expect(trigger.className).not.toContain('bg-primary');
  });

  it('VI trigger uses btn-create-vi + "Record supplier invoice"', () => {
    render(<RecordCaptureTrigger kind="vendor_invoice" open={false} onOpen={() => {}} />);
    const trigger = screen.getByTestId('btn-create-vi');
    expect(trigger).toHaveTextContent(/record supplier invoice/i);
    expect(trigger.className).not.toContain('bg-primary');
  });
});

describe('RecordCaptureForm — Bahasa capture labels (#2345 row 11)', () => {
  // One locale test per fix, rendered under id: the capture form's ref label, placeholder, date label
  // and save label come from the catalogue (procurement.json, en + id) — never the hard-coded English.
  it('the goods-receipt and request forms read their labels from the catalogue under id', () => {
    render(
      <ToastProvider>
        <BahasaProvider locale="id">
          <RecordCaptureForm kind="goods_receipt" onCreate={vi.fn().mockResolvedValue(undefined)} onClose={vi.fn()} />
          <RecordCaptureForm kind="purchase_request" onCreate={vi.fn().mockResolvedValue(undefined)} onClose={vi.fn()} />
        </BahasaProvider>
      </ToastProvider>,
    );

    const gr = screen.getByTestId('form-create-gr');
    expect(within(gr).getByText('Surat jalan')).toBeInTheDocument();
    expect(within(gr).getByTestId('gr-ref-input')).toHaveAttribute('placeholder', 'cth. DN-44120');
    expect(within(gr).getByText('Tanggal penerimaan')).toBeInTheDocument();
    expect(within(gr).getByRole('button', { name: 'Simpan penerimaan' })).toBeInTheDocument();

    // The generic ERP-canonical kinds were hard-coded the same way (ref label, placeholder, save label).
    const pr = screen.getByTestId('form-capture-purchase_request');
    expect(within(pr).getByText('Referensi eksternal')).toBeInTheDocument();
    expect(within(pr).getByTestId('purchase_request-ref-input')).toHaveAttribute('placeholder', 'mis. SUPPLIER-PO-001');
    expect(within(pr).getByRole('button', { name: 'Simpan permintaan pembelian' })).toBeInTheDocument();
  });
});

const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(ui, { ...options, wrapper: StepEntryProvider })) as typeof rtlRender;
