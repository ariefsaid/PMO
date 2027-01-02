import type React from 'react';

export interface BillPickerProps {
  listId: string;
  onClose: () => void;
}

/** The bills and claims that may be added to a list (`usePaymentListCandidates`, `addItems`). Host: `ListBuild`. */
export const BillPicker: React.FC<BillPickerProps> = () => null;
