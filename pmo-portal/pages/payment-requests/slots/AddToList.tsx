import type React from 'react';

export interface AddToListProps {
  purchaseIds: readonly string[];
  /** Called after the bills were added, so the page clears its selection. */
  onAdded: () => void;
}

/** Adds the bills of the chosen purchases to a payment list (`addFromPurchases`). Host: `pages/finance/PayablesPage.tsx`. */
export const AddToList: React.FC<AddToListProps> = () => null;
