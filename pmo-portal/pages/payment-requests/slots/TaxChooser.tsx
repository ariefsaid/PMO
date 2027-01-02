import type React from 'react';

export interface TaxChooserProps {
  procurementId: string;
  /** Null while the purchase has more than one bill: the person then chooses the bill here. */
  invoiceId: string | null;
}

/** The withheld tax of a fast track bill, chosen before its first payment (`setFirstPaymentTax`). Hosts: the payment form and the Paid confirmation of `pages/ProcurementDetails.tsx`. */
export const TaxChooser: React.FC<TaxChooserProps> = () => null;
