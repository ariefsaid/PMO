import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { RequiredDocumentRows } from '../RequiredDocumentRows';
import { MatchLines } from './MatchLines';
import { SimilarBills } from './SimilarBills';
import { heldStep } from './stepModel';

export interface DocumentCheckProps {
  detail: PaymentRequestDetail;
}

/** The document check: the files, the items to match and the similar bills. Host: `PaymentRequestPage`. */
export const DocumentCheck: React.FC<DocumentCheckProps> = ({ detail }) => {
  const held = heldStep(detail);
  if (held?.step !== 'documents') return null;
  return (
    <>
      <SimilarBills detail={detail} />
      <RequiredDocumentRows documents={detail.documents} files={detail.files} requestId={detail.request.id} canEdit={false} />
      {detail.may.record_match_lines && detail.request.procurement_id && <MatchLines key={held.id} detail={detail} stepId={held.id} />}
    </>
  );
};
