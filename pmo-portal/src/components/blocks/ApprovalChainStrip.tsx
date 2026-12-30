import React from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Clock, X } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { Avatar } from '@/src/components/blocks/Avatar';
import { Button } from '@/src/components/blocks/ActionButton';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { LifecycleStepper, type StepState } from '@/src/components/blocks/LifecycleStepper';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import type { ApprovalChain, ChainStep, ChainStepState } from '@/src/lib/approvals/approvalChain';
import { formatDay } from '@/src/lib/format';
import { ageInDays } from '@/src/lib/selectors/approvalUrgency';

export interface ApprovalChainStripProps {
  /** Null draws nothing: the record has no approval to show. */
  chain: ApprovalChain | null;
  state?: 'ready' | 'loading' | 'error';
  onRetry?: () => void;
  className?: string;
}

const BAR_STATE: Record<ChainStepState, StepState> = {
  requested: 'done', approved: 'done', waiting: 'waiting', later: 'upcoming', returned: 'returned', rejected: 'returned',
};
const PILL: Record<ChainStepState, StatusVariant> = {
  requested: 'won', approved: 'won', waiting: 'warn', later: 'neutral', returned: 'lost', rejected: 'lost',
};
const MARK_CLASS: Record<ChainStepState, string> = {
  requested: 'bg-success/15 text-success-text', approved: 'bg-success/15 text-success-text',
  waiting: 'bg-warning/15 text-warning-foreground', later: 'border border-dashed border-input text-muted-foreground',
  returned: 'bg-destructive/10 text-destructive-text', rejected: 'bg-destructive/10 text-destructive-text',
};

const Mark: React.FC<{ state: ChainStepState; n: number }> = ({ state, n }) => (
  <span aria-hidden="true" className={cn('inline-grid size-5 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums [&_svg]:size-3', MARK_CLASS[state])}>
    {state === 'later' ? n : state === 'waiting' ? <Clock /> : state === 'returned' || state === 'rejected' ? <X /> : <Check />}
  </span>
);

function useStepText() {
  const { t } = useTranslation('approvalInbox');
  return (step: ChainStep): string => {
    const date = formatDay(step.at ?? '');
    switch (step.state) {
      case 'requested': return t('chain.requested', 'Requested {{date}}', { date });
      case 'approved': return t('chain.approved', 'Approved {{date}}', { date });
      case 'returned': return t('chain.returned', 'Returned {{date}}', { date });
      case 'rejected': return t('chain.rejected', 'Rejected {{date}}', { date });
      case 'later': return t('chain.notStarted', 'Not started');
      case 'waiting': {
        const count = ageInDays(step.at);
        return count === 0
          ? t('chain.waitingUnderDay', 'Waiting under 1 day')
          : t('chain.waiting', { count, defaultValue_one: 'Waiting {{count}} day', defaultValue_other: 'Waiting {{count}} days' });
      }
    }
  };
}

/** An approval note is one line with the rest in a tooltip; the reason for a return is shown in full. */
const Quote: React.FC<{ step: ChainStep }> = ({ step }) => {
  if (!step.note) return null;
  const text = `“${step.note}”`;
  if (step.state !== 'approved') return <span className="block break-words text-control text-foreground">{text}</span>;
  return <Tooltip block content={step.note}><span tabIndex={0} className="block min-w-0 truncate text-control text-muted-foreground">{text}</span></Tooltip>;
};

const Who: React.FC<{ step: ChainStep; n: number }> = ({ step, n }) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <Mark state={step.state} n={n} />
    {step.person && <Avatar decorative name={step.person} />}
    <span className={cn('min-w-0 break-words', step.state === 'later' && 'text-muted-foreground')}>{step.title}</span>
  </span>
);

const Detail: React.FC<{ step: ChainStep; text: string }> = ({ step, text }) => (
  <span className="flex min-w-0 flex-col items-start gap-1">
    {step.sub && <span className="block text-control text-muted-foreground">{step.sub}</span>}
    <StatusPill variant={PILL[step.state]}>{text}</StatusPill>
    <Quote step={step} />
  </span>
);

/**
 * #2058: who approved a record, who it waits on and since when. One block for the record page and the queue preview.
 * Context only: it never holds or hides a decision control.
 */
export const ApprovalChainStrip: React.FC<ApprovalChainStripProps> = ({ chain, state = 'ready', onRetry, className }) => {
  const { t } = useTranslation('approvalInbox');
  const stepText = useStepText();
  const wide = useIsDesktop(640);
  const title = t('chain.title', 'Approval chain');
  if (state === 'ready' && !chain) return null;
  const frame = (children: React.ReactNode) => (
    <section aria-label={title} data-testid="approval-chain" className={cn('min-w-0 rounded-card border border-border bg-card p-3', className)}>{children}</section>
  );

  if (state === 'loading') return frame(<Skeleton className="h-24 w-full max-sm:h-11" />);
  if (state === 'error' || !chain) return frame(
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-control text-muted-foreground">
      <span role="status">{t('chain.error', 'The approval steps could not be loaded.')}</span>
      {onRetry && <Button variant="ghost" size="sm" className="max-sm:min-h-11" onClick={onRetry}>{t('chain.retry', 'Retry')}</Button>}
    </div>,
  );

  if (chain.finished) {
    const approved = chain.steps.filter((step) => step.state === 'approved');
    const end = approved[approved.length - 1];
    const took = ageInDays(chain.startedAt, new Date(end.at ?? NaN));
    const facts = [
      approved.map((step) => step.title).join(', '),
      ...(end.at ? [formatDay(end.at)] : []),
      ...(end.at && chain.startedAt ? [took > 0
        ? t('chain.took', { count: took, defaultValue_one: 'took {{count}} day', defaultValue_other: 'took {{count}} days' })
        : t('chain.tookUnderDay', 'took under 1 day')] : []),
    ];
    return frame(
      <>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-control">
          <Mark state="approved" n={0} />
          <span className="font-semibold text-foreground">{t('chain.approvedBy', { count: approved.length, defaultValue_one: 'Approved by {{count}} person', defaultValue_other: 'Approved by {{count}} people' })}</span>
          <span className="text-muted-foreground">{facts.join(' · ')}</span>
        </div>
        {approved.length === 1 && approved[0].note && <div className="mt-1 pl-7"><Quote step={approved[0]} /></div>}
      </>,
    );
  }

  if (!wide) {
    const at = Math.max(0, chain.steps.findIndex((step) => step.state === 'waiting' || step.state === 'returned' || step.state === 'rejected'));
    const now = chain.steps[at];
    // The pill's words, lower case inside the line.
    const text = stepText(now);
    const line = [t('chain.stepOf', 'Step {{n}} of {{of}}', { n: at + 1, of: chain.steps.length }), now.title, text.charAt(0).toLowerCase() + text.slice(1)].join(' · ');
    return (
      <section aria-label={title} data-testid="approval-chain" className={cn('min-w-0', className)}>
        <DisclosurePanel spacious endArrow label={<span className="font-medium">{line}</span>} trailing={<span className="shrink-0 text-control font-medium text-primary-text">{t('chain.allSteps', 'All steps')}</span>}>
          <ol aria-label={title} className="mt-2 space-y-3">
            {chain.steps.map((step, index) => (
              <li key={step.key} aria-current={step.state === 'waiting' ? 'step' : undefined} className="space-y-1 text-control font-semibold">
                <Who step={step} n={index + 1} />
                <div className="pl-7 font-normal"><Detail step={step} text={stepText(step)} /></div>
              </li>
            ))}
          </ol>
        </DisclosurePanel>
      </section>
    );
  }

  const total = chain.waitingSince ? ageInDays(chain.waitingSince) : null;
  const since = formatDay(chain.waitingSince ?? '');
  return frame(
    <>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-control font-semibold text-foreground">{title}</span>
        {total !== null && <span className="text-control text-muted-foreground">
          {total === 0
            ? t('chain.totalUnderDay', 'Total waiting under 1 day · since {{date}}', { date: since })
            : t('chain.total', { count: total, date: since, defaultValue_one: 'Total waiting {{count}} day · since {{date}}', defaultValue_other: 'Total waiting {{count}} days · since {{date}}' })}
        </span>}
      </div>
      <LifecycleStepper variant="bar" aria-label={title} steps={chain.steps.map((step, index) => {
        const text = stepText(step);
        return { label: step.title, state: BAR_STATE[step.state], stateText: text, heading: <Who step={step} n={index + 1} />, detail: <Detail step={step} text={text} /> };
      })} />
    </>,
  );
};
