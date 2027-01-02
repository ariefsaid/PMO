import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface RequiredDocumentRowsProps {
  documents: PaymentRequestDetail['documents'];
  files: PaymentRequestDetail['files'];
  requestId: string;
  /** False once the request is sent and not returned. */
  canEdit: boolean;
}

/** One row for each required document, with its files and its upload field. */
export const RequiredDocumentRows: React.FC<RequiredDocumentRowsProps> = () => null;
