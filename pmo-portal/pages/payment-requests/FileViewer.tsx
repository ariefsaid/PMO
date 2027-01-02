import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface FileViewerProps {
  file: PaymentRequestDetail['files'][number];
  onClose: () => void;
}

/** Shows one file of a request beside the facts that a check compares it with (`repositories.paymentRequests.fileUrl`). */
export const FileViewer: React.FC<FileViewerProps> = () => null;
