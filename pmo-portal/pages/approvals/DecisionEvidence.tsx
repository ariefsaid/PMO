import React from 'react';
import { Link } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { formatDay } from '@/src/lib/format';
import type { DecisionQueueItem, DecisionQueueKind } from './decisionQueueItems';

type FactsItem = Pick<DecisionQueueItem, 'requester' | 'amountLabel' | 'ageDays' | 'createdAt' | 'budget' | 'next'>;

/** The facts every kind shows first in the evidence pane: who asks, how much, how long it has waited, then the project, its budget and what follows the approval. */
export const DecisionEvidenceFacts: React.FC<{ item: FactsItem; project?: string | null }> = ({ item, project }) => {
  const { t } = useTranslation('approvalInbox');
  const age = item.ageDays === null
    ? '—'
    : item.ageDays === 0
      ? t('row.underDay', 'Under 1 day')
      : t('row.waitingDays', { count: item.ageDays, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' });
  const since = item.createdAt ? formatDay(item.createdAt) : '—';
  const facts: Array<{ label: string; value: React.ReactNode; testId?: string; factTestId?: string }> = [
    // A kind whose queue read carries no author or amount leaves those two facts out instead of drawing a dash.
    ...(item.requester ? [{ label: t('evidence.requestedBy', 'Requested by'), value: item.requester as React.ReactNode }] : []),
    ...(item.amountLabel ? [{ label: t('evidence.amount', 'Amount'), value: <span className="tabular-nums">{item.amountLabel}</span> }] : []),
    { label: t('evidence.waiting', 'Waiting'), value: since === '—' ? age : `${age} · ${t('evidence.since', 'since {{date}}', { date: since })}`, testId: 'decision-evidence-age' },
    ...(project ? [{ label: t('evidence.project', 'Project'), value: project, factTestId: 'decision-evidence-project' }] : []),
    ...(item.budget ? [{ label: t('evidence.budget', 'Budget'), value: item.budget.label, testId: 'decision-evidence-budget' }] : []),
    // An unknown recipient leaves the fact out: no dash and no guess.
    ...(item.next ? [{
      label: t('evidence.afterApproval', 'After approval'),
      value: item.next.state === 'last' ? t('evidence.lastApproval', 'Last approval') : t('row.goesTo', 'Goes to {{name}}', { name: item.next.name }),
      testId: 'decision-evidence-next',
    }] : []),
  ];
  return (
    <ul aria-label={t('evidence.factsLabel', 'Decision facts')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {facts.map((fact) => (
        <li key={fact.label} data-testid={fact.factTestId} className="min-w-0">
          <span className="block text-xs text-muted-foreground">{fact.label}</span>
          <span data-testid={fact.testId} className="block break-words text-sm font-medium text-foreground">{fact.value}</span>
        </li>
      ))}
    </ul>
  );
};

/**
 * The one decision bar under the queue and its evidence. On a phone it docks above the navigation;
 * on a wide screen it sticks to the bottom of the scrolling page so the decision stays in the first screen.
 */
export const DecisionBarFrame: React.FC<{
  visible: boolean;
  /** The queue item on show, so Back can find a record link placed in this bar. */
  rowKey?: string;
  title: string | null;
  evidenceFailed: boolean;
  bulk: React.ReactNode;
  targetRef?: (element: HTMLDivElement | null) => void;
  children?: React.ReactNode;
}> = ({ visible, rowKey, title, evidenceFailed, bulk, targetRef, children }) => {
  const { t } = useTranslation();
  return (
    <MobileActionBar
      data-testid="decision-bar"
      data-return-row={rowKey}
      role="region"
      aria-label={t('approvalInbox:decisionBar', 'Decision bar')}
      className={`${visible ? '' : 'hidden'} lg:col-span-2 flex min-w-0 items-center gap-3 border-t border-border bg-background p-3 lg:-mx-3 lg:px-6 lg:rounded-b-xl lg:sticky lg:bottom-0 lg:z-20 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[var(--phone-nav-height)] max-lg:z-30`}
    >
      {!bulk && title && <span className="text-control text-muted-foreground max-lg:hidden"><Trans t={t} i18nKey="approvalInbox:decisionFor" defaults="Decision for <b>{{title}}</b>" values={{ title }} components={{ b: <b className="font-semibold text-foreground" /> }} /></span>}
      {!bulk && evidenceFailed && <span role="status" className="text-control text-muted-foreground">{t('procurement:approvalRow.evidenceNotLoaded', 'Evidence has not loaded. Reload it before you decide.')}</span>}
      {bulk}
      {children}
      <div ref={targetRef} className={bulk ? 'hidden' : 'flex min-w-0 flex-1 justify-end'} />
    </MobileActionBar>
  );
};

/** One open-link wording per kind, so every pane reads the same ("Open procurement ›", "Open claim ›"). */
const OPEN_LINK: Record<string, [string, string]> = {
  procurement: ['evidence.open.procurement', 'Open procurement'],
  expense: ['evidence.open.expense', 'Open claim'],
  invoice: ['evidence.open.invoice', 'Open invoice'],
};

type HeaderItem = Pick<DecisionQueueItem, 'kind' | 'kindLabel' | 'code' | 'title' | 'href' | 'projectName'> & FactsItem;

/**
 * The one header every kind shows at the top of the evidence pane: kind and code, the title with its open link on
 * the same line, then the facts. Each kind passes its data through the queue item.
 */
export const DecisionEvidenceHeader: React.FC<{
  item: HeaderItem;
  /** Return state so Back from the record restores the selected row. */
  returnState?: unknown;
}> = ({ item, returnState }) => {
  const { t } = useTranslation('approvalInbox');
  // A kind whose own pane already links to its record (material, site cash, acceptance, the database-listed kinds) draws no second link.
  const openWords = OPEN_LINK[item.kind as DecisionQueueKind];
  const showProject = Boolean(item.projectName) && item.projectName !== item.requester;
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span data-testid="decision-evidence-kind"><StatusBadge tone="neutral">{item.kindLabel}</StatusBadge></span>
          {item.code && <span data-testid="decision-evidence-code" className="record-id text-xs">{item.code}</span>}
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="min-w-0 break-words text-base font-semibold tracking-[-0.01em] lg:text-lg">{item.title}</h2>
          {item.href && openWords && (
            <Link
              to={item.href}
              state={returnState}
              data-return-open="record"
              className={buttonClasses('ghost', 'sm', 'shrink-0 text-primary-text')}
            >
              {t(openWords[0], openWords[1])} <span aria-hidden="true">›</span>
            </Link>
          )}
        </div>
      </div>
      {/* A timesheet's queue row keeps the week in its requester slot, and the person who submitted it is already the title, so that fact is left out.
          A payment request shows its facts in its own row below. */}
      <DecisionEvidenceFacts item={item.kind === 'timesheets' ? { ...item, requester: null } : item.kind === 'payment_request' ? { ...item, requester: null, amountLabel: null } : item} project={showProject && item.kind !== 'payment_request' ? item.projectName : null} />
    </div>
  );
};
