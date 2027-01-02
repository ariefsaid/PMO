import type React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ListState } from '@/src/components/blocks/ListState';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { usePaymentRequestContext } from '@/src/hooks/useProcurementRecords';
import { RequestFormEditor } from './RequestFormEditor';

/** `/payment-requests/new`: a new request, or a new one for the purchase in `?purchase=<id>` (`usePaymentRequestContext`, `saveDraft`, `send`). Exported from `pages/Procurement.tsx`. */
export const PaymentRequestForm: React.FC = () => {
  const { t } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const purchaseId = useSearchParams()[0].get('purchase') ?? undefined;
  const may = usePermission()('create', 'paymentRequest');
  const context = usePaymentRequestContext({ procurementId: purchaseId }, may);
  const back = () => navigate(purchaseId ? `/procurement/${purchaseId}` : '/payment-requests');
  const title = t('form.title', 'Request payment');
  if (!may) return <AccessDenied variant="notFound" />;
  if (!context.data) {
    return (
      <CreateShell title={title} backLabel={t('setting.name', 'Payment requests')} onBack={back}>
        {context.isError ? <ListState variant="error" title={t('form.loadFailed', 'The form could not be loaded')} onRetry={() => void context.refetch()} /> : <ListState variant="loading" shape="detail" rows={6} />}
      </CreateShell>
    );
  }
  const open = (id: string) => navigate(`/payment-requests/${id}`, { replace: true });
  return <RequestFormEditor key={purchaseId ?? ''} title={title} context={context.data} purchaseId={purchaseId} onCancel={back} onSaved={open} onSent={open} />;
};
