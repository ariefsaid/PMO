import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import { useFigureReport } from '@/src/components/blocks/figures';
import type { OverdueInvoiceNeeds } from '@/src/components/dashboard/restructure/useNeedsYou';

// Each fact is a chip: its icon and colour say the state (clear, exception, waiting), the words say the count.
const chipClass = 'inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-control text-foreground hover:bg-accent/40 touch-target focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
type ClauseTone = 'clear' | 'bad' | 'waiting';
const TONE_ICON: Record<ClauseTone, { icon: IconName; cls: string }> = {
  clear: { icon: 'circle-check', cls: 'text-success' },
  bad: { icon: 'alert', cls: 'text-destructive' },
  waiting: { icon: 'clock', cls: 'text-warning-icon' },
};

type Clause = { key: string; to: string; text: string; tone: ClauseTone; owner?: string; detail?: string };

/** Moves focus to an anchor on this page (the Project health card), so the off-track row opens those rows in place. */
const focusAnchor = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView?.({ block: 'start' });
  target.focus({ preventScroll: true });
};

const ClauseLink: React.FC<{ clause: Clause; className: string; children: React.ReactNode }> = ({ clause, className, children }) => (
  clause.to.startsWith('#')
    ? <a href={clause.to} onClick={(event) => focusAnchor(event, clause.to.slice(1))} className={className}>{children}</a>
    : <Link to={clause.to} className={className}>{children}</Link>
);

const rowLinkClass = 'font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * The summary under the title (#3585). Exceptions come first as a ranked list, each with the owner who acts, its
 * age and a link to its scoped queue: what waits on the person (only they can clear it), then overdue client
 * invoices (the cash is already late), then off-track projects. Facts with nothing wrong follow as chips, unnumbered.
 * A clause whose fact is not known yet is left out (never a guessed zero).
 */
export const FindingLine: React.FC<{
  /** `unchecked`: active projects whose budget cannot be checked, so none off track is not an all-clear. `worst`: the worst project's name. */
  offTrack?: { count: number; atLeast: boolean; total: number | undefined; unchecked?: number; worst?: string };
  overdue?: OverdueInvoiceNeeds;
  approvals?: number;
  /** Days the oldest approval has waited; null when no date is known (never printed as 0). */
  approvalsOldestDays?: number | null;
  /** What waits on the person failed to load: the order may be missing its first kind, so nothing is marked Start here. */
  approvalsUnknown?: boolean;
  /** A read behind the line failed: with nothing to say, the line says so and offers Retry (it never vanishes). */
  failed?: boolean;
  onRetry?: () => void;
}> = ({ offTrack, overdue, approvals, approvalsOldestDays = null, approvalsUnknown = false, failed = false, onRetry }) => {
  const { t } = useTranslation('dashboard');
  const { t: tx } = useTranslation('homeExceptions');
  const clauses: Clause[] = [];
  if (approvals) {
    const age = approvalsOldestDays === null ? undefined : approvalsOldestDays === 0
      ? tx('waitingToday', 'waiting since today')
      : tx('oldestDays', { count: approvalsOldestDays, defaultValue_one: 'oldest {{count}} day', defaultValue_other: 'oldest {{count}} days' });
    clauses.push({ key: 'approvals', to: '/approvals', text: t('home.findingApprovals', { count: approvals, defaultValue_one: '{{count}} approval waits on you', defaultValue_other: '{{count}} approvals wait on you' }), tone: 'waiting', owner: tx('ownerYou', 'You decide'), detail: age });
  }
  if (overdue) {
    const text = overdue.count === 0
      ? t('home.findingNoneOverdue', 'No client invoice overdue')
      : overdue.oldestDays !== null
        ? t('home.findingOverdueOldest', { count: overdue.count, days: overdue.oldestDays, defaultValue_one: '{{count}} client invoice overdue, {{days}} days', defaultValue_other: '{{count}} client invoices overdue, oldest {{days}} days' })
        : t('home.findingOverdue', { count: overdue.count, defaultValue_one: '{{count}} client invoice overdue', defaultValue_other: '{{count}} client invoices overdue' });
    clauses.push({ key: 'finance', to: '/finance/receivables?overdue=true', text, tone: overdue.count === 0 ? 'clear' : 'bad', owner: tx('ownerFinance', 'Finance follows up') });
  }
  if (offTrack) {
    const text = offTrack.count === 0
      ? (offTrack.unchecked ? t('home.findingNoneCheckedOffTrack', 'No checked project is off track') : t('home.findingNoneOffTrack', 'No project is off track'))
      : offTrack.total !== undefined && !offTrack.atLeast
        ? t('home.findingOffTrackOf', { count: offTrack.count, total: offTrack.total, defaultValue_one: '{{count}} of {{total}} active projects off track', defaultValue_other: '{{count}} of {{total}} active projects off track' })
        : t('home.findingOffTrackAtLeast', { count: offTrack.count, defaultValue_one: 'At least {{count}} project off track', defaultValue_other: 'At least {{count}} projects off track' });
    // An exception opens the Project health rows on Home (each opens its project; that card keeps "All projects").
    clauses.push({ key: 'ops', to: offTrack.count === 0 ? '/projects' : '#project-health', text, tone: offTrack.count === 0 ? 'clear' : 'bad', owner: tx('ownerPm', 'Project managers act'), // The card also lists other projects needing attention, so the row says where its set sits (#3585 baseline gap 1).
    detail: offTrack.count === 0 ? undefined : [offTrack.worst ? tx('worst', { name: offTrack.worst, defaultValue: 'Worst: {{name}}' }) : null, tx('listedInHealth', 'listed first in Project health')].filter(Boolean).join(' · ') });
  }
  if (clauses.length === 0) {
    if (!failed) return null;
    return (
      <p data-testid="home-finding" role="status" className="flex flex-wrap items-baseline gap-x-3 text-control text-muted-foreground">
        <span>{t('home.findingUnavailable', 'Summary unavailable')}</span>
        {onRetry && <button type="button" onClick={onRetry} className="font-medium text-primary-text hover:underline pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{t('home.retry', 'Retry')}</button>}
      </p>
    );
  }
  const exceptions = clauses.filter((clause) => clause.tone !== 'clear');
  const clear = clauses.filter((clause) => clause.tone === 'clear');
  return (
    <div data-testid="home-finding" className="grid w-full gap-2">
      {exceptions.length > 0 && (
        <div className="rounded-lg border border-border bg-card">
          <ol data-testid="home-exceptions" aria-label={tx('listLabel', 'What needs attention, in order')} className="m-0 list-none divide-y divide-border p-0">
            {exceptions.map((clause, index) => (
              <li key={clause.key} className={cn('grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2 px-[var(--panel-inset)] py-2.5 text-control', index === 0 && !approvalsUnknown && 'bg-accent/30')}>
                <span aria-hidden className="tabular pt-px text-muted-foreground">{index + 1}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <Icon name={TONE_ICON[clause.tone].icon} className={cn('size-4 shrink-0', TONE_ICON[clause.tone].cls)} />
                  {index === 0 && !approvalsUnknown && <span className="rounded-full border border-border bg-card px-2 text-support font-medium text-foreground">{tx('startHere', 'Start here')}</span>}
                  <ClauseLink clause={clause} className={rowLinkClass}>{clause.text}</ClauseLink>
                  <span className="text-muted-foreground">{[clause.owner, clause.detail].filter(Boolean).join(' · ')}</span>
                </span>
              </li>
            ))}
          </ol>
          {approvalsUnknown && <p role="status" className="border-t border-border px-[var(--panel-inset)] py-2 text-support text-muted-foreground">{tx('orderIncomplete', 'What waits on you did not load, so this order may be incomplete.')}</p>}
          <details className="border-t border-border px-[var(--panel-inset)] py-2 text-support text-muted-foreground">
            <summary className="cursor-pointer select-none pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{tx('orderTitle', 'How this is ordered')}</summary>
            <p className="mt-1">{tx('orderRule', 'Decisions that wait on you come first, because only you can clear them. Overdue client invoices come next, because the cash is already late. Off-track projects follow. Facts with nothing wrong come last, without a number.')}</p>
          </details>
        </div>
      )}
      {clear.length > 0 && (
        <ul data-testid="home-clear" className="flex list-none flex-wrap items-center gap-2 p-0">
          {clear.map((clause) => (
            <li key={clause.key} className="min-w-0 max-w-full">
              <ClauseLink clause={clause} className={chipClass}>
                <Icon name={TONE_ICON[clause.tone].icon} className={cn('size-4 shrink-0', TONE_ICON[clause.tone].cls)} />
                {clause.text}
              </ClauseLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Projects whose budget cannot be checked: one entry in the page's Why list, with the link to fix it. */
export const UncheckedReport: React.FC<{ count: number }> = ({ count }) => {
  const { t } = useTranslation('dashboard');
  useFigureReport(count > 0 ? [{
    label: t('home.budgetCheck', 'Budget check'),
    reason: t('home.uncheckedProjectsShort', { count, defaultValue_one: 'Budget check unavailable for {{count}} project', defaultValue_other: 'Budget check unavailable for {{count}} projects' }),
    link: { to: '/projects', label: t('dashboard:hub.company.openProjects', 'Open projects') },
  }] : []);
  return null;
};

/** Explain once why the pipeline figures were withheld. */
export const PipelineCurrencyReport: React.FC<{ mixed: boolean; margin: boolean }> = ({ mixed, margin }) => {
  const { t } = useTranslation('dashboard');
  useFigureReport([
    ...(mixed ? [{ label: t('home.pipelineWeighted', 'Weighted pipeline'), reason: t('home.pipelineMixedCurrency', 'Pipeline weighted amounts are hidden for mixed currencies.') }] : []),
    ...(margin ? [{ label: t('hub.company.forecastMargin', 'Forecast margin'), reason: t('home.marginCurrencyMismatch', 'Forecast margin is hidden when a contract currency differs from the budget currency.') }] : []),
  ]);
  return null;
};
