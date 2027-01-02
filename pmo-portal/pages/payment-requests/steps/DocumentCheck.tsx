import type React from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { RequiredDocumentRows } from '../RequiredDocumentRows';
import { MatchLines } from './MatchLines';
import { SimilarBills } from './SimilarBills';
import { heldStep } from './stepModel';

export interface DocumentCheckProps {
  detail: PaymentRequestDetail;
  /** Shows a file beside the check, and the file that stands there now. */
  onView?: (file: PaymentRequestDetail['files'][number]) => void;
  openFileId?: string;
  /** On a phone the facts come before the files, so the page shows the files itself. */
  files?: boolean;
}

/** The document check: the files, the items to match and the similar bills. Host: `PaymentRequestPage`. */
export const DocumentCheck: React.FC<DocumentCheckProps> = ({ detail, onView, openFileId, files = true }) => {
  const { t } = useTranslation('paymentRequests');
  const held = heldStep(detail);
  if (held?.step !== 'documents') return null;
  return (
    <>
      {files && <SimilarBills detail={detail} />}
      {files && <RecordSection flush title={t('documents.title', 'Required documents')}><RequiredDocumentRows documents={detail.documents} files={detail.files} requestId={detail.request.id} canEdit={false} onView={onView} openFileId={openFileId} /></RecordSection>}
      {detail.may.record_match_lines && detail.request.procurement_id && <MatchLines key={held.id} detail={detail} stepId={held.id} />}
      {!files && <SimilarBills detail={detail} />}
    </>
  );
};
