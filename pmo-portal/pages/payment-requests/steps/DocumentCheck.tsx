import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface DocumentCheckProps {
  detail: PaymentRequestDetail;
}

/** The document check: the files, the items to match and the similar bills. Host: `PaymentRequestPage`. */
export const DocumentCheck: React.FC<DocumentCheckProps> = () => null;
