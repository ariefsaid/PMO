import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { cn } from '@/src/lib/ui/cn';
import { formatTileMoney } from '@/src/lib/format';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { bulletFor, isOffTrack, overBudget, overdueTaskCount, spendingKnown } from './homeHealth';

const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';

/** One labelled bar: the label, the track with its fill, the percent. Spent is red over 100% and orange from 90%; an unknown share is a dashed track. */
const LabelledBar: React.FC<{ label: string; ratio: number | null; tone: 'red' | 'amber' | 'blue'; testId: string; unknown?: boolean }> = ({ label, ratio, tone, testId, unknown = false }) => (
  <span className="grid grid-cols-[3.25rem_minmax(0,1fr)_2.5rem] items-center gap-x-2 text-control text-muted-foreground">
    <span>{label}</span>
    <span aria-hidden data-testid={`${testId}-track`} className={cn('relative block h-1.5 w-full rounded-full', unknown ? 'border border-dashed border-input' : 'bg-muted')}>
      {ratio !== null && <span data-testid={`${testId}-fill`} data-tone={tone} className={cn('absolute inset-y-0 left-0 rounded-full', tone === 'red' ? 'bg-destructive' : tone === 'amber' ? 'bg-warning' : 'bg-primary-text')} style={{ width: `${Math.min(1, ratio) * 100}%` }} />}
    </span>
    <span className={cn('text-right font-medium tabular', tone === 'red' ? 'text-destructive-text' : 'text-foreground')}>{ratio === null ? '—' : `${Math.round(ratio * 100)}%`}</span>
  </span>
);

/** What is wrong on a project: one small pill per fact, red for overdue, late and over budget, grey for awaiting approval. */
export const HealthFacts: React.FC<{ row: AttentionProject }> = ({ row }) => {
  const { t } = useTranslation('dashboard');
  const tasks = overdueTaskCount(row);
  const wrong = [
    tasks ? { key: 'tasks', red: true, text: t('home.mobileTasksOverdue', { count: tasks, defaultValue_one: '{{count}} task overdue', defaultValue_other: '{{count}} tasks overdue' }) } : null,
    row.overdue_milestones > 0 ? { key: 'phases', red: true, text: t('home.mobilePhasesLate', { count: row.overdue_milestones, defaultValue_one: '{{count}} phase late', defaultValue_other: '{{count}} phases late' }) } : null,
    row.overdue_invoices > 0 ? { key: 'invoices', red: true, text: t('home.mobileInvoicesOverdue', { count: row.overdue_invoices, defaultValue_one: '{{count}} invoice overdue', defaultValue_other: '{{count}} invoices overdue' }) } : null,
    overBudget(row) ? { key: 'budget', red: true, text: t('home.overBudget', 'Over budget') } : null,
    row.waiting_approvals > 0 ? { key: 'approvals', red: false, text: t('home.mobileAwaitingApproval', { count: row.waiting_approvals, defaultValue_one: '{{count}} awaiting approval', defaultValue_other: '{{count}} awaiting approval' }) } : null,
  ].filter((fact): fact is { key: string; red: boolean; text: string } => fact !== null);
  return (
    <span data-testid="health-wrong" className="flex flex-wrap gap-1">
      {wrong.length === 0
        ? <span className="text-muted-foreground">{t('home.nothingOverdue', 'Nothing overdue')}</span>
        : wrong.map((fact) => (
          <StatusPill key={fact.key} variant={fact.red ? 'overdue' : 'neutral'} wrap className="min-w-0 max-w-full whitespace-normal" data-testid="health-fact" data-tone={fact.red ? 'red' : 'grey'}>{fact.text}</StatusPill>
        ))}
    </span>
  );
};

/** Budget and delivery: two labelled bars with the amount line under them. */
export const HealthBars: React.FC<{ row: AttentionProject; deliveredPct: number | null }> = ({ row, deliveredPct }) => {
  const { t } = useTranslation('dashboard');
  const bullet = bulletFor(row, deliveredPct);
  const currency = row.budget_currency ?? row.currency;
  const words = !bullet
    ? t('home.noActiveBudget', 'No active budget')
    : bullet.spent === null
      ? `${t('home.spendUnknown', 'Spending not known')} · ${t('home.budgetOf', '{{amount}} budget', { amount: money(row.budget as number, currency) })}`
      : t('home.spentOfBudgetShort', '{{spent}} of {{budget}}', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) });
  // The amounts read in full on the row; hover adds the words (spent of budget), never the only copy.
  const context = bullet && bullet.spent !== null ? t('home.spentOfBudget', '{{spent}} spent of {{budget}} budget', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) }) : undefined;
  const spentTone = bullet?.spent != null && bullet.spent > 1 ? 'red' : bullet?.spent != null && bullet.spent >= 0.9 ? 'amber' : 'blue';
  return (
    <span data-testid="health-bars" className="grid gap-1">
      <LabelledBar label={t('home.barSpent', 'Spent')} ratio={bullet?.spent ?? null} tone={spentTone} testId="health-spent" unknown={bullet?.spent === null} />
      <LabelledBar label={t('home.barDelivery', 'Delivery')} ratio={deliveredPct === null ? null : deliveredPct / 100} tone="blue" testId="health-delivery" />
      <span title={context} className="tabular text-control text-muted-foreground">{words}</span>
    </span>
  );
};

/** At risk on a proven bad fact (the same off-track rule as the finding line). On track only when spending and the overdue-task count are both known; otherwise the real status. */
export const HealthStatus: React.FC<{ row: AttentionProject; real: React.ReactNode }> = ({ row, real }) => {
  const { t } = useTranslation('dashboard');
  if (isOffTrack(row)) return <StatusPill variant="overdue" wrap className="min-w-0 max-w-full whitespace-normal">{t('home.statusAtRisk', 'At risk')}</StatusPill>;
  if (row.status === 'Ongoing Project' && spendingKnown(row) && overdueTaskCount(row) !== null) return <StatusPill variant="neutral" wrap className="min-w-0 max-w-full whitespace-normal">{t('home.statusOnTrack', 'On track')}</StatusPill>;
  return <>{real}</>;
};
