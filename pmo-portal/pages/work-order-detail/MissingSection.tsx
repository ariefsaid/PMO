import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useExport } from '@/src/components/export/useExport';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useGateRoles } from '@/src/hooks/useGateRoles';
import { useWorkOrderCloseoutItems } from '@/src/hooks/useCloseoutChecklist';
import { useWorkOrderInspections } from '@/src/hooks/useThirdPartyInspections';
import { isInspectionBlocking } from '@/src/lib/db/thirdPartyInspections';
import { useBillingReconciliation } from '@/src/hooks/useBillingStages';
import { deriveWorkOrderMissing, toMissingExport, type MissingRow, type MissingScopeLine, type MissingStep } from '@/src/lib/workOrderMissing';
import { formatNumberExact } from '@/src/lib/format';
import { repositories } from '@/src/lib/repositories';

/**
 * "Still missing" (gap-billing, docs/specs/work-order-missing-list.spec.md): ONE advisory list derived from the work order's step
 * list (the `steps` seam), its open required close-out items and inspections (#3852: the reads and rules their own sections use), the scope progress and the billing reconciliation. Nothing is stored and no row refuses anything.
 * The step source is not wired yet: until a caller passes `steps`, the list shows the quantity rows only.
 */
export interface MissingSectionProps {
  actions?: React.ReactNode;
  projectId: string;
  workOrderId: string;
  status: string;
  /** Scope lines already derived by the page; null while they load. */
  scopeLines: MissingScopeLine[] | null;
  scopeError?: boolean;
  /** The work order's steps from whichever source supplies them; absent = none supplied. */
  steps?: MissingStep[];
  stepsLoading?: boolean;
  stepsError?: boolean;
  onRetrySteps?: () => void;
  /** Reconciliation is a billing read; a caller who may not see billing gets no quantity rows. */
  canBilling: boolean;
}

export const MissingSection: React.FC<MissingSectionProps> = ({ actions, projectId, workOrderId, status, scopeLines, scopeError = false, steps = [], stepsLoading = false, stepsError = false, onRetrySteps, canBilling }) => {
  const { t } = useTranslation('workOrders');
  const { exportTable, busy } = useExport();
  const live = status !== 'Closed' && status !== 'Cancelled';
  const [paging, setPaging] = useState({ workOrderId, page: 0 });
  const page = paging.workOrderId === workOrderId ? paging.page : 0;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const recon = useBillingReconciliation(live && canBilling ? projectId : '', workOrderId, page, false);

  const roleName = useBuiltInRoleName();
  const gateRoles = useGateRoles();
  const closeoutItems = useWorkOrderCloseoutItems(live ? workOrderId : undefined);
  const inspectionRows = useWorkOrderInspections(live ? workOrderId : undefined);
  const closeout = useMemo(() => (closeoutItems.data ?? []).filter((i) => i.required && !i.doneOn).map((i) => ({
    id: i.id, name: i.name, who: i.ownerJobRole ? roleName(i.ownerJobRole) : gateRoles('transition', 'closeoutItem', { owner_job_role: null }),
  })), [closeoutItems.data, roleName, gateRoles]);
  const inspections = useMemo(() => (inspectionRows.data ?? []).filter(isInspectionBlocking).map((i) => ({ id: i.id, name: i.title, who: null })), [inspectionRows.data]);
  const openRequired = closeout.length + inspections.length;

  const rows = useMemo(() => deriveWorkOrderMissing({
    closeout: page === 0 ? closeout : [],
    inspections: page === 0 ? inspections : [],
    steps: page === 0 ? steps : [],
    scopeLines: scopeLines ?? [],
    reconciliation: (canBilling ? recon.data : undefined) ?? [],
    status,
  }), [closeout, inspections, steps, scopeLines, recon.data, status, canBilling, page]);

  const title = t('missing.title', 'Still missing');
  const isPending = live && (stepsLoading || closeoutItems.isPending || inspectionRows.isPending || scopeLines === null || (canBilling && recon.isLoading));
  const isError = stepsError || closeoutItems.isError || inspectionRows.isError || scopeError || (canBilling && recon.isError);
  const retry = () => { onRetrySteps?.(); if (closeoutItems.isError) void closeoutItems.refetch(); if (inspectionRows.isError) void inspectionRows.refetch(); void recon.refetch(); };

  const whoText = (r: MissingRow) => (r.who.key === 'role' ? t('missing.who.role', '{{role}}', { role: r.who.role })
    : r.who.key === 'finance' ? t('missing.who.finance', 'Finance or an Admin') : t('missing.who.team', 'The project team'));
  const reasonText = (r: MissingRow) => {
    const p = { ...r.reasonParams, quantity: typeof r.reasonParams.quantity === 'number' ? formatNumberExact(r.reasonParams.quantity) : '' };
    switch (r.reasonKey) {
      case 'closeoutOpen': return t('missing.reason.closeoutOpen', 'This work order cannot close until this item is done.');
      case 'inspectionOpen': return t('missing.reason.inspectionOpen', 'This required inspection is not complete.');
      case 'stepOpen': return t('missing.reason.stepOpen', 'This step is not done yet.');
      case 'stepAttachment': return t('missing.reason.stepAttachment', 'Nothing is attached yet for step "{{step}}".', p);
      case 'quantityAccept': return t('missing.reason.quantityAccept', '{{quantity}} {{unit}} reported but not yet accepted. Record the acceptance.', p);
      default: return t('missing.reason.quantityClaim', '{{quantity}} {{unit}} accepted but not yet claimed.', p);
    }
  };
  const kindText = (r: MissingRow) => t(`missing.kind.${r.kind}`, ({
    closeout: 'Close-out item', inspection: 'Inspection', step: 'Step', 'step-attachment': 'Step attachment', 'quantity-accept': 'Quantity to accept', 'quantity-claim': 'Quantity to claim',
  } as const)[r.kind]);

  const doExport = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const allReconciliation = canBilling && (page > 0 || recon.hasMore)
        ? await repositories.billingStages.reconciliation(projectId, workOrderId)
        : (canBilling ? recon.data : undefined) ?? [];
      const allRows = deriveWorkOrderMissing({ closeout, inspections, steps, scopeLines: scopeLines ?? [], reconciliation: allReconciliation, status });
      await exportTable(toMissingExport(allRows, {
        header: [t('missing.col.item', 'Item'), t('missing.col.kind', 'Kind'), t('missing.col.reason', 'Why'), t('missing.col.who', 'Who adds it')],
        describe: (r) => ({ kind: kindText(r), reason: reasonText(r), who: whoText(r) }),
      }), t('missing.fileStem', 'Missing'), 'csv');
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  if (!live) {
    return <RecordSection title={title} actions={actions}>
      <p className="text-control text-muted-foreground" data-testid="missing-closed">{t('missing.closed', 'This work order is closed or cancelled, so nothing is waiting on it.')}</p>
    </RecordSection>;
  }
  return (
    <RecordSection title={title}
      actions={<>{actions}{(rows.length > 0 || page > 0 || recon.hasMore) && !isPending && !isError
        ? <Button variant="outline" size="sm" disabled={busy || exporting} onClick={() => void doExport()}>{t('missing.export', 'Export CSV')}</Button> : null}</>}>
      {exportError && <p role="alert">{t('missing.exportError', 'Could not export the missing items. Try again.')}</p>}
      {isPending && <ListState variant="loading" rows={2} />}
      {!isPending && isError && <ListState variant="error" title={t('missing.error', 'What this work order still lacks could not be loaded.')} onRetry={retry} />}
      {!isPending && !isError && rows.length === 0 && (
        <p className="text-control text-muted-foreground" data-testid="missing-empty">{(page > 0 || recon.hasMore) ? t('missing.pageEmpty', 'No missing items on this page.') : canBilling && recon.data && recon.data.every((line) => line.progressQty !== null && line.progressQty === 0) && !(scopeLines ?? []).some((line) => line.accepted > 0) ? t('missing.noProgress', 'No work quantities have been reported yet.') : t('missing.empty', 'Nothing is missing: no open required items or steps, and every reported quantity is accepted and claimed.')}</p>
      )}
      {!isPending && !isError && openRequired > 0 && (
        <p className="text-control" data-testid="missing-required-count">{t('missing.openRequired', 'Open required items: {{total}} (close-out {{closeout}}, inspections {{inspections}}).', { total: openRequired, closeout: closeout.length, inspections: inspections.length })}</p>
      )}
      {!isPending && !isError && rows.length > 0 && (
        <ul className="divide-y divide-border" data-testid="missing-list" aria-label={title}>
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 py-3" data-testid={`missing-${r.kind}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{r.name}</span>
                <StatusPill variant="neutral" wrap={false}>{kindText(r)}</StatusPill>
              </div>
              <p className="text-control text-muted-foreground">{reasonText(r)}</p>
              <p className="text-control">{t('missing.whoAdds', 'Who adds it: {{who}}', { who: whoText(r) })}</p>
            </li>
          ))}
        </ul>
      )}
      {!isPending && !isError && (page > 0 || recon.hasMore) && <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPaging({ workOrderId, page: page - 1 })}>{t('missing.previous', 'Previous')}</Button>
        <Button variant="outline" size="sm" disabled={!recon.hasMore} onClick={() => setPaging({ workOrderId, page: page + 1 })}>{t('missing.next', 'Next')}</Button>
      </div>}
    </RecordSection>
  );
};
