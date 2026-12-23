import type { TFunction } from 'i18next';
import type { LifecycleStep } from '@/src/components/blocks/LifecycleStepper';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { statusLabel } from '@/src/lib/status/statusMap';

/** Draft → Submitted → Received by client → Paid, read from fields the row already carries (dates stay in the key facts and delivery block, not repeated here). Cancelled has no forward path. */
export function invoiceTimelineSteps(inv: Pick<SalesInvoiceRow, 'status' | 'received_date'>, t: TFunction): LifecycleStep[] | null {
  if (inv.status === 'Cancelled') return null;
  const reached = inv.status === 'Paid' ? 3 : inv.status === 'Draft' ? 0 : inv.received_date ? 2 : 1;
  const labels = [
    statusLabel('salesInvoice', 'Draft', t),
    statusLabel('salesInvoice', 'Submitted', t),
    t('finance:invoiceTimeline.received', 'Delivered to client'),
    statusLabel('salesInvoice', 'Paid', t),
  ];
  return labels.map((label, i) => ({
    label,
    state: i < reached ? 'done' : i === reached ? (i === 3 ? 'paid' : 'current') : 'upcoming',
  }));
}
