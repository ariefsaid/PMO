import type { TFunction } from 'i18next';

/** SC001 / SC002 refusals as product copy; null for any other error (the caller classifies it as usual). */
export function classifySubcontractBillError(err: unknown, t: TFunction): { headline: string; detail: string } | null {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === 'SC001') {
    return { headline: t('subcontract.cap.capRefused', 'This bill is more than the accepted work allows'), detail: t('subcontract.cap.capRefusedDetail', 'Compare each line with the quantity still payable on the order, then try again.') };
  }
  if (code === 'SC002') {
    return { headline: t('subcontract.cap.linesRequired', 'This purchase has no issued BoQ lines to bill against'), detail: t('subcontract.cap.linesRequiredDetail', 'Check the order lines of this purchase, then record the bill again.') };
  }
  return null;
}

/** #1671: a void_subcontract_bill refusal as one sentence, keyed on the RPC's stable DETAIL, else on its code; never the server's words (#2745). */
export function voidBillErrorText(err: unknown, t: TFunction): string {
  const { code, details } = (err ?? {}) as { code?: unknown; details?: unknown };
  switch (details ?? code) {
    case 'void-own-bill':
      return t('procurement:voidBill.error.ownBill', 'You captured this bill, so another Admin or Finance user must void it.');
    case 'void-author-unknown':
      return t('procurement:voidBill.error.authorUnknown', 'Nobody is recorded as capturing this bill, so it cannot be voided here.');
    case 'void-erp-bound':
      return t('procurement:voidBill.error.erpBound', 'Your organisation records bills in its ERP. Cancel the bill there.');
    case 'void-erp-record':
      return t('procurement:voidBill.error.erpRecord', 'This bill came from an ERP record. Cancel it in the ERP.');
    case 'void-has-payment':
      return t('procurement:voidBill.error.hasPayment', 'This bill has a payment. Cancel the payment first.');
    case 'void-payments-exceed':
      return t('procurement:voidBill.error.paymentsExceed', 'Payments on this purchase would be more than its remaining bills. Cancel a payment first.');
    case 'void-already':
      return t('procurement:voidBill.error.already', 'This bill is already voided.');
    case '42501':
      return t('procurement:voidBill.error.role', 'Your role cannot void a bill. Ask an Admin or Finance user.');
    case '22023':
      return t('procurement:voidBill.error.reason', 'Give a reason of up to 1,000 characters.');
    case 'P0002':
      return t('procurement:voidBill.error.notFound', 'This bill was not found. Reload the page.');
    case 'SC002':
      return t('procurement:voidBill.error.noLines', 'Only a subcontract bill with BoQ lines can be voided here.');
    default:
      return t('procurement:voidBill.error.generic', 'The bill could not be voided. Try again.');
  }
}
