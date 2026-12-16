import React from 'react';
import { useReceiptLineUnits } from '@/src/hooks/useReceiptLineUnits';
import { OdooReceiptQuantities } from './OdooReceiptQuantities';
import type { ReceiptItem } from '@/src/lib/procurement/receiptQuantities';

/** The received-quantity grid with each line's unit read from its stock item. It mounts only while the grid is shown, so no other form reads stock. */
export const ReceiptQuantitiesWithUnits: React.FC<Omit<React.ComponentProps<typeof OdooReceiptQuantities>, 'items'> & { items: readonly ReceiptItem[] }> = ({ items, ...rest }) => (
  <OdooReceiptQuantities items={useReceiptLineUnits(items, true)} {...rest} />
);
