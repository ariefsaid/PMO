import React, { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Combobox } from '@/src/components/blocks/fields';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { useProcurements, useProjectProcurements } from '@/src/hooks/useProcurements';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useRefusalLine } from '@/src/lib/refusals';
import { useStepEntry } from './stepEntry';
import { heldStep } from './stepModel';

export interface LinkOrderProps {
  detail: PaymentRequestDetail;
}

/** An order takes the request only after its approval (`payment_request_link_order`). */
const NOT_APPROVED = ['Draft', 'Requested', 'Rejected', 'Cancelled'];

/** Finance moves a request to its real order (`linkOrder`). Host: `PaymentRequestPage`. */
export const LinkOrder: React.FC<LinkOrderProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { request } = detail;
  const held = heldStep(detail);
  const makesBill = held?.step === 'finance' || held?.step === 'fast_track';
  const noSupplier = request.supplier_id === null && request.origin === 'native';
  const needed = makesBill && noSupplier;
  const canLink = detail.may.link_order && request.purchase_made_by_request;
  useStepEntry(makesBill ? held.id : null, 'supplier', needed ? { reason: t('link.supplierFirst', 'Register the supplier first') } : null);
  const [open, setOpen] = useState(false);
  if (!canLink && !needed) return null;
  return (
    <RecordSection title={t('link.title', 'Purchase and supplier')} data-testid="link-order">
      <div className="divide-y divide-border">
        <Row label={t('link.purchase', 'Purchase')} action={canLink && !noSupplier ? <Button variant="outline" onClick={() => setOpen(true)}>{t('link.action', 'Link to an order')}</Button> : null}>
          {request.procurement_title ?? request.procurement_code ?? '—'}{request.purchase_made_by_request && <StatusBadge>{t('link.noOrder', 'No order')}</StatusBadge>}
        </Row>
        <Row label={t('link.supplier', 'Supplier')} action={noSupplier && request.procurement_id ? <Link to={`/procurement/${request.procurement_id}`} className="font-medium text-primary-text hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">{t('link.register', 'Register or choose')}</Link> : null}>
          {request.supplier_name ?? request.new_supplier_name ?? '—'}{noSupplier && <StatusBadge tone="warning">{t('link.notRegistered', 'Not registered')}</StatusBadge>}
        </Row>
      </div>
      {open && <LinkDialog detail={detail} onClose={() => setOpen(false)} />}
    </RecordSection>
  );
};

const Row: React.FC<{ label: string; action: React.ReactNode; children: React.ReactNode }> = ({ label, action, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 text-control first:pt-0 last:pb-0">
    <div className="min-w-0"><div className="text-muted-foreground">{label}</div><div className="flex flex-wrap items-center gap-2 break-words font-medium text-foreground">{children}</div></div>
    {action}
  </div>
);

const LinkDialog: React.FC<{ detail: PaymentRequestDetail; onClose: () => void }> = ({ detail, onClose }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const line = useRefusalLine();
  const { request } = detail;
  const { linkOrder } = usePaymentRequestMutations();
  // The orders of the request's own project. A request without a project (overhead) needs the whole list.
  const ofProject = useProjectProcurements(request.project_id, { openCommitments: false });
  const overhead = useProcurements({ lean: true, enabled: request.project_id === null });
  const orders = request.project_id === null ? overhead : ofProject;
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = useMemo(() => (orders.data ?? [])
    .filter((row) => row.id !== request.procurement_id && row.vendor_id === request.supplier_id && row.project_id === request.project_id && !NOT_APPROVED.includes(row.status))
    .map((row) => ({ value: row.id, label: row.title, sub: row.code ?? undefined })), [orders.data, request.procurement_id, request.supplier_id, request.project_id]);
  const confirm = async () => {
    if (!chosen) return;
    setError(null);
    try {
      await linkOrder.mutateAsync({ id: request.id, procurementId: chosen });
      onClose();
    } catch (refused) {
      setError(line(refused));
    }
  };
  return (
    <ConfirmDialog open actionsInlineOnMobile title={t('link.dialogTitle', 'Link {{request}} to an order', { request: request.description ?? request.number })} confirmLabel={t('link.confirm', 'Link')}
      confirmDisabled={chosen === null} loading={linkOrder.isPending} error={error ?? undefined} onConfirm={() => void confirm()} onCancel={onClose}
      description={<div className="grid gap-4">
        <p>{t('link.text', 'The invoice is then recorded on that order. Only approved orders of the same supplier and project can be chosen.')}</p>
        <Combobox label={t('link.order', 'Order')} required value={chosen} onChange={(value) => setChosen(value)} loadOptions={async () => options}
          statusOverride={orders.isError ? 'error' : orders.isPending ? 'loading' : undefined} onRetry={() => void orders.refetch()}
          emptyMessage={t('link.none', 'No approved order of this supplier and project.')} />
      </div>} />
  );
};
