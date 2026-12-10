import type { Tone } from '@/src/components/blocks/tone';

/** The highlight tone of a procurement status: who has to act (warning), what moves on its own (info, accent), what is done (positive). */
export function procurementTone(status: string): Tone {
  switch (status) {
    case 'Requested':
    case 'Vendor Invoiced':
      return 'warning';
    case 'Approved':
    case 'Vendor Quoted':
    case 'Quote Selected':
      return 'neutral';
    case 'Ordered':
    case 'Received':
      return 'info';
    case 'Paid':
      return 'positive';
    case 'Rejected':
      return 'danger';
    default:
      return 'neutral';
  }
}
