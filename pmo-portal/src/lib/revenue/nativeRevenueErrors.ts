import type { NativeRevenueRefusal } from '@/src/lib/db/revenueNative';

type T = (key: string, fallback: string) => string;

/**
 * #784: the headline for each machine-readable refusal migration 0275's RPCs return (mapped to the error code by
 * `src/lib/db/revenueNative.ts`). Pass to `classifyMutationError` as its overrides: the headline says what to fix in
 * plain words; `classifyMutationError` adds a second line where the headline does not say what to enter (#2745). Keyed on the code, never on the message text.
 */
export function nativeRevenueHeadlines(t: T): Record<NativeRevenueRefusal, string> {
  return {
    'payment-date-missing': t('financeCopy.receiptDateMissing', 'Enter the payment date.'),
    'payment-date-future': t('financeCopy.paymentDateNotFuture', 'The payment date cannot be in the future.'),
    'payment-date-before-invoice': t('financeCopy.paymentDateBeforeInvoice', 'The payment date cannot be before the invoice date.'),
    'receipt-amount-invalid': t('financeCopy.receiptRefused', 'Check the receipt amounts.'),
    'vat-rate-missing': t('financeCopy.vatRateMissing', 'This project has no VAT rate recorded'),
    'not-pmo-native': t('financeCopy.notPmoNative', 'This invoice belongs to the ERP'),
    'erp-owns-revenue': t('financeCopy.erpOwnsRevenue', 'The connected ERP now raises and settles invoices'),
    'pmo-native': t('financeCopy.pmoNative', "This invoice was raised in PMO. Approve it from Approvals"),
    'withheld-amount-invalid': t('financeCopy.withheldAmountRefused', "Check the withheld tax amount."),
    'receipt-split-mismatch': t('financeCopy.receiptSplitMismatch', "Cash received plus withheld tax must equal the amount paid."),
    'withholding-slip-missing': t('financeCopy.withholdingSlipMissing', "Enter the withholding-slip number."),
    'receipt-on-pmo-invoice': t('financeCopy.receiptOnPmoInvoice', "Receipts for an invoice raised in PMO are recorded in PMO"),
    'invoice-lines-count': t('financeCopy.invoiceLinesCount', "An invoice needs 1 to 100 lines."),
    'invoice-line-invalid': t('financeCopy.invoiceLineInvalid', "Check the invoice lines."),
    'invoice-total-invalid': t('financeCopy.invoiceTotalInvalid', "The invoice total must be above zero."),
    'invoice-not-receivable': t('financeCopy.invoiceNotReceivable', "This invoice cannot receive a payment"),
    'invoice-has-receipts': t('financeCopy.invoiceHasReceipts', "Cancel this invoice's receipts first"),
    'down-payment-recovered': t('finance:invoice.downPaymentRecovered', 'Claims already deduct this down payment. Withdraw those claims, or cancel their invoices, first.'),
    'receipt-already-cancelled': t('financeCopy.receiptAlreadyCancelled', "This receipt is already cancelled"),
    'illegal-transition': t('financeCopy.invoiceIllegalTransition', "That change isn't allowed from the invoice's current status."),
    'sod-self-approval': t('financeCopy.sodSelfApproval', "You raised this invoice. A different person must approve it"),
    'sod-author-missing': t('financeCopy.sodAuthorMissing', "This invoice has no recorded author, so it cannot be approved"),
    'native-drafts-open': t('financeCopy.nativeDraftsOpen', "Invoices raised in PMO are still in draft"),
    // #1415: applying a payment to invoices.
    'allocation-exceeds-unapplied': t('finance:receipts.refusal.allocationExceedsUnapplied', 'This is more than the payment has left to apply.'),
    'allocation-exceeds-balance': t('finance:receipts.refusal.allocationExceedsBalance', 'This is more than the invoice still owes.'),
    'allocation-amount-invalid': t('finance:receipts.refusal.allocationAmountInvalid', 'Check the amounts: each one must be above zero, with no more than 2 decimals.'),
    'allocation-duplicate-invoice': t('finance:receipts.refusal.allocationDuplicateInvoice', 'An invoice can be listed only once.'),
    'allocation-client-mismatch': t('finance:receipts.refusal.allocationClientMismatch', 'That invoice belongs to a different client.'),
    'allocation-currency-mismatch': t('finance:receipts.refusal.allocationCurrencyMismatch', 'That invoice is in a different currency.'),
    'allocation-already-reversed': t('finance:receipts.refusal.allocationAlreadyReversed', 'This part of the payment was already taken off the invoice.'),
    'receipt-not-applicable': t('finance:receipts.refusal.receiptNotApplicable', 'This payment can no longer be applied. It may have been cancelled.'),
    'request-id-reused': t('finance:receipts.refusal.requestIdReused', 'This request was already used for a different payment. Close this window and start again.'),
    'reference-too-long': t('finance:receipts.refusal.referenceTooLong', 'The bank reference can have at most 64 characters.'),
    'claim-already-invoiced': t('project:projectDetail.billing.claims.errors.alreadyInvoiced', "This claim already has an invoice."),
    'no-client': t('project:projectDetail.billing.claims.errors.noClient', "This project has no client to invoice. Set the client on the project first."),
    'claim-total-mismatch': t('project:projectDetail.billing.claims.errors.totalMismatch', "This claim's lines do not add up to its total. Withdraw it and assemble it again."),
    'claim-kind': t('project:projectDetail.billing.claims.errors.claimKind', "This claim is invoiced from its sign-off, not from here."),
    'claim-erp-raise-in-flight': t('project:projectDetail.billing.claims.errors.erpRaiseInFlight', "An invoice for this claim is still being raised in the ERP. Wait for it to finish."),
    'billing-stages-incomplete': t('project:projectDetail.billing.claims.errors.stagesIncomplete', 'Complete every billing stage of this claim before raising its invoice.'),
  };
}

/** Stable-code keyed detail copy keeps known late VAT refusals actionable and localized. */
export function nativeRevenueDetails(t: T): Partial<Record<NativeRevenueRefusal, string>> {
  return {
    'vat-rate-missing': t('financeCopy.vatRateMissingDetail', 'This project needs a recorded VAT rate before an invoice can be created. Your entries are still in the form.'),
  };
}
