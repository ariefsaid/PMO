import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useMayRequestPayment } from '../useMayRequestPayment';

export interface RequestPaymentActionProps {
  procurementId: string;
  projectId: string | null;
  status: string;
  placement: 'record' | 'quick-view';
}

const RECEIVED = ['Received', 'Vendor Invoiced', 'Paid'];

/** The "Request payment" action of one purchase. Hosts: `pages/ProcurementDetails.tsx` and the quick view of `pages/Procurement.tsx`. It renders nothing while the switch is off. */
export const RequestPaymentAction: React.FC<RequestPaymentActionProps> = ({ procurementId, status, placement }) => {
  const { t } = useTranslation('paymentRequests');
  // The record page has checked the purchase itself. The quick view knows the status only, and the form reads the rest.
  const { on, allowed } = useMayRequestPayment(placement === 'record' ? null : { status, approved: true, hasRequest: true, hasReceipt: RECEIVED.includes(status) });
  if (placement === 'record' ? !on : !allowed) return null;
  return <Link to={`/payment-requests/new?purchase=${procurementId}`} className={buttonClasses(placement === 'record' ? 'primary' : 'outline', 'sm')}>{t('form.title', 'Request payment')}</Link>;
};
