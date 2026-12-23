import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { useMaterialRequestHeaders, useWaitingForMe } from '@/src/hooks/useMaterialRequests';
import type { MaterialRequestHeaderRow, WaitingStep } from '@/src/lib/repositories/materialRequests';
import { formatDay } from '@/src/lib/format';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { RequestWorkOrder } from '../materialRequests/shared';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';
import { useRowReturn, useRowReturnState } from '@/src/hooks/useRowReturn';

const rowKey = (step: WaitingStep) => `${step.requestId}:${step.stepPosition}`;
const Row: React.FC<{ step: WaitingStep; request: MaterialRequestHeaderRow | undefined; remember: ReturnType<typeof useRowReturn>['remember'] }> = ({ step, request, remember }) => {
  const { t } = useTranslation('materialRequests');
  const returnState = useRowReturnState();
  // One link per row (the request number). The work order is its own link, so no anchor sits inside another.
  return (
    <li data-return-row={rowKey(step)} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
      <span className="min-w-0">
        <Link to={`/material-requests/${step.requestId}`} state={returnState} data-return-open="request" onClick={(event) => remember(event, rowKey(step), 'request')} className="block font-semibold text-primary-text hover:underline">{request?.number ?? t('inbox.open', 'Open request')}</Link>
        <span className="block text-control text-muted-foreground">
          {t('inbox.step', 'Step {{n}}: {{label}}', { n: step.stepPosition, label: step.label })}
          {step.actingFor && <span className="ml-2">{t('inbox.standingIn', 'standing in')}</span>}
        </span>
        {request && <span className="block text-control text-muted-foreground"><RequestWorkOrder workOrderId={request.workOrderId} projectId={request.projectId} workOrder={request.workOrder} /></span>}
      </span>
      <span className="text-control text-muted-foreground">
        {request && <span className="block">{t('inbox.neededBy', 'Needed by {{date}}', { date: formatDay(request.neededBy) })}</span>}
        <span className="block">{t('inbox.sent', 'Sent {{date}}', { date: formatDay(step.submittedAt) })}</span>
      </span>
    </li>
  );
};

/**
 * "Material requests awaiting you" on /approvals (#2685 FR-MRI-009): the open steps the viewer may decide now, from the same
 * queue the material-requests screen uses (the server applies role, pin, stand-in window and earlier decisions). Mounted
 * only while the organisation's setting is on. Each row opens the request, where the decision is made. Hidden when none.
 */
export const MaterialRequestApprovalSection: React.FC<{ selectedRequestId?: string }> = ({ selectedRequestId }) => {
  const { t } = useTranslation('materialRequests');
  const search = useApprovalSearch();
  const { data, isPending, isError, refetch } = useWaitingForMe();
  // every row's header in one read (a step is per request and position; a request appears once)
  const ids = React.useMemo(() => [...new Set((data ?? []).map((s) => s.requestId))], [data]);
  const headers = useMaterialRequestHeaders(ids);
  // Every row shows its project's name from this list. Asking once a step is waiting starts it with the headers, not after the rows have drawn.
  useProjectPickerOptions(ids.length > 0);
  const byId = React.useMemo(() => new Map((headers.data ?? []).map((h) => [h.id, h])), [headers.data]);
  const visibleData = (data ?? []).filter((step) => {
    if (selectedRequestId) return step.requestId === selectedRequestId;
    const request = byId.get(step.requestId);
    return matchesApprovalSearch(search, request?.number, request?.workOrder?.wo_number, request?.workOrder?.title, step.label, step.stepPosition);
  });
  const checkedIds = selectedRequestId ? ids.filter((id) => id === selectedRequestId) : ids;
  const { panelRef, remember } = useRowReturn({
    scope: 'material-request-approvals', rowIds: visibleData.map(rowKey),
    ready: !isPending && !isError && !headers.isPending && !headers.isError && checkedIds.every((id) => byId.has(id)),
  });
  if (isPending) return <div className="mb-4"><ListState variant="loading" rows={3} /></div>;
  if (isError) {
    return (
      <div className="mb-4">
        <ListState variant="error" title={t('inbox.errorTitle', 'Material requests awaiting you could not be loaded.')}
          sub={t('inbox.errorSub', 'Other approvals are unaffected.')} onRetry={() => void refetch()} />
      </div>
    );
  }
  // A search by request number or work order cannot exclude a row until its header arrives.
  if (!checkedIds.length) return null;
  const incomplete = checkedIds.some((id) => !byId.has(id));
  const failed = headers.isError || (incomplete && !headers.isPending);
  if (!visibleData.length && !incomplete && !failed) return null;

  const label = t('inbox.label', 'Material requests awaiting you');
  const uncertainCount = Boolean(search.trim()) && (incomplete || failed);
  return (
    <section ref={panelRef} aria-label={label} className="mb-4">
      <h2 className="mb-2 text-control font-semibold text-muted-foreground">
        {uncertainCount ? label : t('inbox.heading', 'Material requests awaiting you ({{count}})', { count: visibleData.length })}
      </h2>
      {headers.isPending && (
        <p role="status" className="py-2 text-control text-muted-foreground">{t('inbox.loadingDetails', 'Loading request details…')}</p>
      )}
      {failed && (
        <ListState
          variant="error"
          quiet
          title={incomplete
            ? t('inbox.missingDetails', 'Some request details are unavailable.')
            : t('inbox.refreshFailed', 'Could not update request details.')}
          retrying={headers.isFetching}
          onRetry={() => void headers.refetch({ cancelRefetch: false })}
        />
      )}
      {visibleData.length > 0 && (
        <Card>
          <ul className="divide-y divide-border">
            {visibleData.map((step) => <Row key={rowKey(step)} step={step} request={byId.get(step.requestId)} remember={remember} />)}
          </ul>
        </Card>
      )}
    </section>
  );
};
