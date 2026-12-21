import React from 'react';
import { useTranslation } from 'react-i18next';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { formatDay } from '@/src/lib/format';
import type { DecisionQueueItem } from './decisionQueueItems';

type FactsItem = Pick<DecisionQueueItem, 'requester' | 'amountLabel' | 'ageDays' | 'createdAt'>;

/** The three facts every kind shows first in the evidence pane: who asks, how much and how long it has waited. */
export const DecisionEvidenceFacts: React.FC<{ item: FactsItem }> = ({ item }) => {
  const { t } = useTranslation('approvalInbox');
  const age = item.ageDays === null
    ? '—'
    : item.ageDays === 0
      ? t('row.today', 'Today')
      : t('row.waitingDays', { count: item.ageDays, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' });
  const since = item.createdAt ? formatDay(item.createdAt) : '—';
  const facts: Array<{ label: string; value: React.ReactNode; testId?: string }> = [
    { label: t('evidence.requestedBy', 'Requested by'), value: item.requester ?? '—' },
    { label: t('evidence.amount', 'Amount'), value: <span className="tabular-nums">{item.amountLabel ?? '—'}</span> },
    { label: t('evidence.waiting', 'Waiting'), value: since === '—' ? age : `${age} · ${t('evidence.since', 'since {{date}}', { date: since })}`, testId: 'decision-evidence-age' },
  ];
  return (
    <ul aria-label={t('evidence.factsLabel', 'Decision facts')} className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      {facts.map((fact) => (
        <li key={fact.label} className="min-w-0">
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
  title: string | null;
  evidenceFailed: boolean;
  bulk: React.ReactNode;
  targetRef?: (element: HTMLDivElement | null) => void;
  children?: React.ReactNode;
}> = ({ visible, title, evidenceFailed, bulk, targetRef, children }) => {
  const { t } = useTranslation();
  return (
    <MobileActionBar
      data-testid="decision-bar"
      role="region"
      aria-label={t('approvalInbox:decisionBar', 'Decision bar')}
      className={`${visible ? '' : 'hidden'} lg:col-span-2 flex min-w-0 items-center gap-3 border-t border-border bg-background p-3 lg:sticky lg:bottom-0 lg:z-20 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[var(--phone-nav-height)] max-lg:z-30`}
    >
      {!bulk && title && <span className="text-control text-muted-foreground max-lg:hidden">{t('procurement:approvalRow.decisionFor', 'Decision for {{title}}', { title })}</span>}
      {!bulk && evidenceFailed && <span role="status" className="text-control text-muted-foreground">{t('procurement:approvalRow.evidenceNotLoaded', 'Evidence has not loaded.')}</span>}
      {bulk}
      {children}
      <div ref={targetRef} className={bulk ? 'hidden' : 'flex min-w-0 flex-1 justify-end'} />
    </MobileActionBar>
  );
};
