import { FormReference } from '@/src/components/blocks/form';
import React, { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import type { ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import { formatMoneyInputValue } from '@/src/lib/format';
import { vendorInvoiceIdentityAccessibleLabel, type VendorInvoiceContext } from '@/src/components/procurement/vendorInvoiceIdentityLabels';
import { VendorInvoiceIdentity } from '@/src/components/procurement/VendorInvoiceIdentity';

export interface PaymentCaptureFieldsProps {
  formId: string;
  invoices: ProcurementInvoiceRow[];
  invoiceIdentityContext?: VendorInvoiceContext;
  /** DD-VPAY-3: on a flipped org the payment must name its bill. */
  paymentBillRequired: boolean;
  odooProcurement: boolean;
  invoiceId: string;
  billError: string | undefined;
  onSelect: (invoiceId: string) => void;
  /** DD-VPAY-10: the picked bill's ERP outstanding, formatted, as the default amount. */
  onOutstandingAmount: (formatted: string) => void;
  /** #3864: the picked bill's unpaid amount with tax, the default amount while the bank is not the source of it. Null = unknown. */
  billUnpaid?: (invoiceId: string) => number | null;
}

/** The payment form's bill selection: which supplier invoice the payment closes, and its outstanding amount. */
export const PaymentCaptureFields: React.FC<PaymentCaptureFieldsProps> = ({
  formId, invoices, invoiceIdentityContext, paymentBillRequired, odooProcurement, invoiceId, billError, onSelect, onOutstandingAmount, billUnpaid,
}) => {
  const { t } = useTranslation();
  // The same eligible bills, labels and the not-payable rule as before; only the control is the shared searchable picker.
  const invoiceOptions: ComboboxOption[] = invoices.map((inv) => {
    const label = vendorInvoiceIdentityAccessibleLabel({
      t,
      referenceNumber: inv.reference_number,
      viNumber: inv.vi_number,
      invoiceDate: inv.invoice_date,
      context: invoiceIdentityContext ?? { state: 'unavailable' },
    });
    // FR-OPP-044: a bill whose total Odoo computed differently is not payable until a person has checked it in Odoo.
    const needsAttention = odooProcurement && Boolean((inv as { erp_attention?: string | null }).erp_attention);
    return needsAttention
      ? { value: inv.id, label: `${label} — ${t('procurement:odoo.billCheckFirst', 'check in Odoo first')}`, disabled: true }
      : { value: inv.id, label };
  });
  const optionsRef = useRef(invoiceOptions);
  optionsRef.current = invoiceOptions;
  const optionsKey = invoiceOptions.map((o) => `${o.value}\u0000${o.label}\u0000${o.disabled ? 1 : 0}`).join('|');
  const loadInvoiceOptions = useCallback(async () => optionsRef.current, [optionsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- optionsRef always holds the latest options, and optionsKey changes only when they do
  return (
      <div className="flex flex-col gap-1">
        <Combobox
          id={`${formId}-invoice`}
          label={<>{t('procurementDetail.paymentLinksToInvoice', 'Links to invoice')} {!paymentBillRequired && <span className="font-normal">({t('procurementDetail.vendorInvoice.optional', 'optional')})</span>}</>}
          noun="invoice"
          value={invoiceId || null}
          selectedOption={invoiceId ? invoiceOptions.find((o) => o.value === invoiceId) ?? null : null}
          onChange={(next) => {
            onSelect(next);
            // DD-VPAY-10: the bill's mirrored ERP outstanding is the default amount — what we
            // actually owe, net of withholding (AC-VWH-005's figures: gross 1,110,000 → 1,090,000).
            // The user may pay less (partial); the server gate (DD-VPAY-7) remains the authority.
            if (paymentBillRequired) {
              const selected = invoices.find((inv) => inv.id === next);
              const raw = selected?.erp_outstanding_amount;
              const outstanding = typeof raw === 'string' ? Number(raw) : raw;
              if (typeof outstanding === 'number' && Number.isFinite(outstanding)) {
                onOutstandingAmount(formatMoneyInputValue(outstanding));
              }
            } else if (billUnpaid) {
              // #3864: a PMO bill starts the amount at what it still owes with its tax (the person can change it).
              const unpaid = next ? billUnpaid(next) : null;
              if (unpaid !== null && unpaid > 0) onOutstandingAmount(formatMoneyInputValue(unpaid));
            }
          }}
          clearable
          onClear={() => onSelect('')}
          placeholder={t('procurementDetail.noInvoiceSelected', '— none —')}
          loadOptions={loadInvoiceOptions}
        />
        {invoiceId && (() => {
          const selected = invoices.find((inv) => inv.id === invoiceId);
          return selected ? (
            <FormReference compact data-testid="payment-selected-invoice-identity" className="mt-1">
              <VendorInvoiceIdentity
                referenceNumber={selected.reference_number}
                viNumber={selected.vi_number}
                invoiceDate={selected.invoice_date}
                context={invoiceIdentityContext ?? { state: 'unavailable' }}
              />
            </FormReference>
          ) : null;
        })()}
        <FieldError id={`${formId}-invoice-error`}>{billError}</FieldError>
      </div>
  );
};
