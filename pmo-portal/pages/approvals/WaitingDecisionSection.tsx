import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card } from '@/src/components/blocks/Card';
import { formatDay } from '@/src/lib/format';
import { WAITING_KIND_META, scopeLabelText, waitingHeadingText, type DatabaseListedKind } from '@/src/lib/approvals/waitingKinds';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { useRowReturn, useRowReturnState } from '@/src/hooks/useRowReturn';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';
import { PaymentRequestRow } from './PaymentRequestRow';

/**
 * One inbox section for a kind the database lists (`my_waiting_decisions`): daily reports to validate, work orders to issue,
 * deliveries to confirm, quantity changes, subcontract certificates, equipment plans. A row opens the record, where the
 * decision is made. Renders nothing when nothing of the kind waits for this viewer.
 */
export const WaitingDecisionSection: React.FC<{ kind: DatabaseListedKind; entries: readonly ApprovalPopulationEntry[]; selectedRecordId?: string }> = ({ kind, entries, selectedRecordId }) => {
  const { t } = useTranslation();
  const search = useApprovalSearch();
  const rows = entries.filter((entry) => entry.kind === kind).map((entry) => entry.row as WaitingDecisionRow)
    .filter((row) => (
      selectedRecordId
        ? row.recordId === selectedRecordId
        : matchesApprovalSearch(search, row.title, row.createdAt)
    ));
  const returnState = useRowReturnState();
  const rowIds = rows.map((row) => row.recordId);
  const { panelRef, remember } = useRowReturn({ scope: `waiting-${kind}`, rowIds, ready: true });
  if (rows.length === 0) return null;
  const meta = WAITING_KIND_META[kind];
  const heading = waitingHeadingText(kind, rows.length, (key, fallback, options) => t(key, { defaultValue: fallback, ...(options ?? {}) }));
  return (
    <section ref={panelRef} aria-label={scopeLabelText(kind, (key, fallback) => t(key, fallback))} className="mb-4" data-testid={`approvals-waiting-${kind}`}>
      <Card className="p-[var(--panel-inset)]">
        <h2 className="mb-4 text-group font-semibold">{heading}</h2>
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.recordId} data-return-row={row.recordId} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
              <Link to={meta.href ? meta.href(row.recordId) : '/approvals'} state={returnState} data-return-open="record" onClick={(e) => remember(e, row.recordId, 'record')} className="min-w-0 break-words font-semibold text-primary-text hover:underline">{row.title}</Link>
              <span className="text-control text-muted-foreground">{t('waitingList:since', 'Waiting since {{date}}', { date: formatDay(row.createdAt) })}</span>
              {kind === 'payment_request' && <PaymentRequestRow row={row} chosen={selectedRecordId === row.recordId} />}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
};
