import React, { useMemo } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { Icon } from '@/src/components/blocks/Icon';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import { loadingCopy } from '@/src/lib/i18n/loading';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { cn } from '@/src/lib/ui/cn';
import { statusLabel, statusTone, toneVariant } from '@/src/lib/status/statusMap';
import { useMyTasks } from '@/src/hooks/useMyTasks';
import { useOrgToday } from '@/src/hooks/useOrgToday';

/** Colour means exception only: overdue / over budget = red (`lost`), waiting on someone = amber (`warn`), the rest grey. */
export type DashTone = 'lost' | 'warn' | 'neutral';

const COUNT_TONE: Record<DashTone, string> = {
  lost: 'text-destructive-text',
  warn: 'text-warning-foreground',
  neutral: 'text-foreground',
};

export interface WaitRow {
  id: string;
  /** The number the row is about (or a short phrase such as "At least 3"). */
  count: React.ReactNode;
  label: string;
  /** Money or hours the row stands for, right-aligned. */
  amount?: React.ReactNode;
  /** One short fact after the label ("oldest 118 days overdue"), or a waiting block while its own read runs. */
  detail?: React.ReactNode;
  /** The read behind `detail` alone failed: the row keeps its count and link, and names the failure under them with its own Retry. */
  detailFailure?: { section: string; onRetry: () => void; retrying?: boolean };
  href: string;
  tone: DashTone;
  /** The read behind this row failed: the row keeps its label, shows the failure in place of the count and offers Retry. */
  failed?: boolean;
  /** The read behind this row is still running: the cell keeps its place as a waiting block, so the row does not change size when the figure arrives. */
  loading?: boolean;
  /** The failed cell's read is running again: the message stays and the button shows the spinner. */
  retrying?: boolean;
}

/** A person's own task rows (added by `DashboardWaitsOnYou`) are a separate list, never part of a group count. */
// eslint-disable-next-line react-refresh/only-export-components -- the row rule is shared with its test
export const isPersonalRow = (row: WaitRow): boolean => row.id.startsWith('my-');

const Chevron = () => <Icon name="chev" className="size-4 shrink-0 text-muted-foreground" />;

/**
 * "Waits on you": one row per kind of decision or exception, each a link to the fix. The first row is the
 * screen's dominant thing (largest, first in reading order). Nothing waiting is one plain line.
 */
export const WaitsOnYou: React.FC<{
  rows: WaitRow[];
  pending?: boolean;
  error?: boolean;
  onRetry: () => void;
  errorTitle?: string;
  retrying?: boolean;
  /** Overrides the shared title ("Waits on you"). */
  title?: string;
  emptyLabel?: string;
  testId?: string;
  /** Items listed before the kind rows (e.g. the first approvals themselves). */
  lead?: React.ReactNode;
  /** Header link ("All approvals"). */
  actions?: React.ReactNode;
  className?: string;
  /** A plain card with the waiting tone on its count only (the company home), instead of the tinted surface. */
  plain?: boolean;
  /** How many items wait, drawn beside the title in the waiting tone. */
  count?: number;
  /** The count the header link already states (e.g. "All 3 approvals"): the badge shows only when it says more. */
  linkCount?: number;
  /** A short band: on a wide screen the rows sit side by side (up to three a line) instead of one tall column. */
  band?: boolean;
  /** Rows the loading and failed states hold, so the panel keeps its filled height (default 3). */
  skeletonRows?: number;
  /** Whether a read behind the placeholder has actually started. Defaults to `pending` for existing callers. */
  waiting?: boolean;
  /** A new read identity restarts the slow-wait message while this region stays pending. */
  readKey?: string;
  /** False while any read behind the groups is pending or failed: the group counts then read "at least", never as a final figure. */
  queueComplete?: boolean;
  /** The body's loaded height as CSS classes. Only the loading and failed states take it; the cells and the empty line keep their natural height. */
  holdClass?: string;
  /** The sources still missing while the count is a lower bound, named in the helper line ("Expense claims not loaded yet"). */
  missingSources?: string[];
  /** The calm line's link when nothing waits ("All approvals"). */
  emptyLink?: { to: string; label: string };
  /** The calmer beige surface (the project manager's queue) instead of the director's yellow. */
  calm?: boolean;
}> = ({ rows, pending: pendingProp = false, error: errorProp = false, onRetry, errorTitle, retrying: retryingProp, title, emptyLabel, testId = 'waits-on-you', lead, actions, className, plain = false, count, linkCount, band = false, skeletonRows = 3, waiting = pendingProp, readKey, queueComplete = true, holdClass, missingSources, emptyLink, calm = false }) => {
  // A first-load failure stays on screen, marked as retrying, while Retry re-reads.
  const hold = useHeldFailure(errorProp, pendingProp);
  const { pending, failed: error } = hold;
  const retrying = retryingProp || hold.retrying;
  // A missing source keeps the known count, shown as a lower bound; a final-looking total needs every source.
  const badge = count && count !== linkCount ? count : undefined;
  const badgeAtLeast = badge !== undefined && !queueComplete;
  const { t } = useTranslation('dashboard');
  // A failed cell carries its own failure and Retry, so the panel adds a second one only for a different failure.
  const cellFailed = rows.some((row) => row.failed);
  const failure = error && !(cellFailed && !errorTitle) && <ListState variant="error" quiet
    title={errorTitle} section={title ?? t('home.waits', 'Waits on you')} onRetry={onRetry} retrying={retrying} />;
  const sectionName = title ?? t('home.waits', 'Waits on you');
  const held = band ? 1 : skeletonRows;
  // A band is one row wide on a desktop; on a phone its items stack, so the held state keeps that stacked height.
  const bandHold = band ? 'max-[899px]:min-h-[140px]' : undefined;
  // Decisions (the approval items in `lead`) and follow-up work (the other rows) are shown as two groups when both exist; a person's
  // own tasks stay a third, always-visible list. With one group only, the plain list below is already the compact, intentional shape.
  const personal = rows.filter(isPersonalRow);
  const work = rows.filter((row) => !isPersonalRow(row));
  const split = !band && !pending && !error && Boolean(lead) && (linkCount ?? 0) > 0 && work.length > 0;
  if (split) {
    return <WaitGroups {...{ title, testId, className, plain, actions, lead, work, personal, decisions: linkCount as number, complete: queueComplete, missingSources, calm }} />;
  }
  // E11-REQ-03: nothing waits and nothing is still read: one calm line, no frame around it.
  if (!pending && !error && rows.length === 0 && !lead) {
    return (
      <p data-testid={testId} className="flex min-h-11 flex-wrap items-center gap-x-2 text-control text-muted-foreground">
        <Icon name="circle-check" aria-hidden className="size-5 shrink-0" />
        <span>{emptyLabel ?? t('home.waitsNone', 'Nothing waits on you.')}</span>
        {emptyLink && <Link to={emptyLink.to} className="hit-target font-medium text-primary-text underline-offset-4 hover:underline">{emptyLink.label}</Link>}
      </p>
    );
  }
  return (
    <Card data-testid={testId} aria-label={title ?? t('home.waits', 'Waits on you')} className={cn('flex flex-col', !plain && (calm ? 'bg-waiting-surface-calm' : 'bg-waiting-surface'), className)}>
      <CardHead level={2} actions={actions} className="!flex-nowrap items-start [&>div:last-child]:shrink-0"
        subline={badge !== undefined ? <WaitsCountBadge count={badge} atLeast={badgeAtLeast} label={t('home.waitingItemsAll', { count: badge, defaultValue_one: '{{count}} item in all', defaultValue_other: '{{count}} items in all' })} /> : null}
      >
        <span className="whitespace-nowrap">{title ?? t('home.waits', 'Waits on you')}</span>
      </CardHead>
      <div className={cn('flex flex-1 flex-col px-[var(--panel-inset)] pb-1', (pending || error) && holdClass)}>
        {pending && !error && rows.length === 0 && !lead ? <ListState variant="loading" shape="items" rows={held} waiting={waiting} readKey={readKey} className={bandHold} section={sectionName} />
          : error && rows.length === 0 && !lead ? failure
            : rows.length === 0 && !lead ? <p className="py-2.5 text-control text-muted-foreground">{emptyLabel ?? t('home.waitsNone', 'Nothing waits on you.')}</p>
              : (
                <ul className={cn('divide-y divide-border', band && 'min-[900px]:grid min-[900px]:grid-flow-col min-[900px]:auto-cols-fr min-[900px]:divide-x min-[900px]:divide-y-0 min-[900px]:pb-3')}>
                  {lead}
                  {rows.map((row) => <WaitItem key={row.id} row={row} band={band} onRetry={onRetry} retrying={retrying} />)}
                  {/* In a band the cells still being read take their place in the row, so the panel keeps its height. */}
                  {band && pending && !error && !lead && <li className="min-w-0 min-[900px]:px-[var(--panel-inset)]"><ListState variant="loading" shape="items" rows={1} waiting={waiting} readKey={readKey} section={sectionName} /></li>}
                </ul>
              )}
        {(rows.length > 0 || lead) && (error
          ? failure
          : pending && !lead && !band ? <ListState variant="loading" shape="items" rows={1} waiting={waiting} readKey={readKey} section={sectionName} /> : null)}
      </div>
    </Card>
  );
};

/**
 * The waiting total beside the title. Every contributing read finished: the exact count. A source is
 * still missing: the known count as a lower bound ("4+"), never a hidden or final-looking figure.
 */
const WaitsCountBadge: React.FC<{ count: number; atLeast: boolean; label: React.ReactNode }> = ({ count, atLeast, label }) => {
  const { t } = useTranslation('dashboard');
  return (
    <span data-testid="waits-count" className="whitespace-nowrap text-control font-medium leading-6 text-warning-foreground tabular">
      {atLeast
        ? <><span aria-hidden>{count}+</span><span className="sr-only">{t('home.groupAtLeast', { count, defaultValue: 'at least {{count}}' })}</span></>
        : label}
    </span>
  );
};

const GroupCount: React.FC<{ value: number | undefined; atLeast: boolean }> = ({ value, atLeast }) => {
  const { t } = useTranslation('dashboard');
  return (
    <span className="rounded-full bg-muted px-1.5 text-control font-medium leading-5 text-foreground tabular" data-testid="group-count">
      {value === undefined ? <><span aria-hidden>…</span><span className="sr-only">{t('home.groupUnknown', 'count not available yet')}</span></>
        : atLeast ? <><span aria-hidden>{value}+</span><span className="sr-only">{t('home.groupAtLeast', { count: value, defaultValue: 'at least {{count}}' })}</span></>
          : value}
    </span>
  );
};

/**
 * The split queue: two parallel columns, labelled as what the person does (decide / follow up), side by side from a wide card and stacked in a
 * narrow one. One record may fit both, so the counts are entries, not distinct jobs. No total and no helper text: each column states its count.
 */
const WaitGroups: React.FC<{
  title?: string; testId: string; className?: string; plain: boolean; actions?: React.ReactNode; lead: React.ReactNode;
  work: WaitRow[]; personal: WaitRow[]; decisions: number; complete: boolean; missingSources?: string[]; calm?: boolean;
}> = ({ title, testId, className, plain, actions, lead, work, personal, decisions, complete, missingSources, calm = false }) => {
  const { t } = useTranslation('dashboard');
  const followUp = work.every((row) => typeof row.count === 'number') ? work.reduce((sum, row) => sum + Number(row.count), 0) : undefined;
  const own = personal.every((row) => typeof row.count === 'number') ? personal.reduce((sum, row) => sum + Number(row.count), 0) : undefined;
  const total = followUp === undefined || own === undefined ? undefined : decisions + followUp + own;
  const name = title ?? t('home.waits', 'Waits on you');
  return (
    <Card data-testid={testId} aria-label={name} className={cn('flex flex-col', !plain && (calm ? 'bg-waiting-surface-calm' : 'bg-waiting-surface'), className)}>
      <CardHead level={2} actions={actions} className="!flex-nowrap items-start [&>div:last-child]:shrink-0"
        subline={total !== undefined ? <span data-testid="waits-total" className="whitespace-nowrap text-control font-medium leading-6 text-warning-foreground tabular">{complete ? t('home.entriesInTotal', { count: total, defaultValue_one: '{{count}} entry in total', defaultValue_other: '{{count}} entries in total' }) : t('home.entriesInTotalAtLeast', { count: total, defaultValue: 'At least {{count}} entries in total' })}</span> : null}>
        <span className="whitespace-nowrap">{name}</span>
      </CardHead>
      <div data-testid="waits-body" className="@container flex flex-col gap-2 px-[var(--panel-inset)] pb-2">
        {!(complete && followUp !== undefined) && (
          <p data-testid="waits-breakdown" className="text-control text-muted-foreground">{missingSources && missingSources.length > 0
            ? t('home.queueMissingSources', '{{sources}} not loaded yet, so the count may rise.', { sources: missingSources.join(', ') })
            : t('home.queueBreakdownPartial', 'Some sources are still loading or unavailable, so these counts may rise.')}</p>
        )}
        <p data-testid="waits-strip" className="text-control font-medium tabular">{[
          decisions > 0 && t('home.waitsStripDecide', '{{n}} to decide', { n: decisions }),
          (followUp ?? 1) > 0 && t('home.waitsStripFollow', '{{n}} follow-up', { n: followUp ?? '…' }),
          (own ?? 1) > 0 && t('home.waitsStripOwn', '{{n}} your own', { n: own ?? '…' }),
        ].filter(Boolean).join(' · ')}</p>
        <details data-testid="waits-howcounted" className="text-control text-muted-foreground">
          <summary className="cursor-pointer font-medium text-primary-text">{t('home.howCounted', 'How this is counted')}</summary>
          <p className="mt-1">{t('home.howCountedBody', 'Each entry is one line in a list below. A record that fits two lists is one entry in each.')}</p>
        </details>
        <Tabs defaultValue="decide">
          <TabsList variant="line" className="w-full justify-start gap-4 border-b border-border">
            <TabsTrigger value="decide" className="flex-none gap-2 group-data-[orientation=horizontal]/tabs:after:!bottom-[-4px] max-[640px]:group-data-[orientation=horizontal]/tabs:after:!bottom-[5.5px]">{t('home.groupDecide', 'To decide')}<GroupCount value={decisions} atLeast={!complete} /></TabsTrigger>
            <TabsTrigger value="follow" className="flex-none gap-2 group-data-[orientation=horizontal]/tabs:after:!bottom-[-4px] max-[640px]:group-data-[orientation=horizontal]/tabs:after:!bottom-[5.5px]">{t('home.groupFollowUp', 'Follow-up work')}<GroupCount value={followUp} atLeast={!complete} /></TabsTrigger>
          </TabsList>
          <TabsContent value="decide" data-testid="waits-col-decide" className="min-w-0"><ul className="divide-y divide-border">{lead}</ul></TabsContent>
          <TabsContent value="follow" data-testid="waits-col-follow" className="min-w-0"><ul className="divide-y divide-border">{work.map((row) => <WaitItem key={row.id} row={row} />)}</ul></TabsContent>
        </Tabs>
        {personal.length > 0 && (
          <section aria-label={t('home.groupPersonal', 'Your own tasks')} className="border-t border-border pt-2">
            <h3 className="text-control font-semibold">{t('home.groupPersonal', 'Your own tasks')}</h3>
            <ul className="divide-y divide-border">{personal.map((row) => <WaitItem key={row.id} row={row} />)}</ul>
          </section>
        )}
      </div>
    </Card>
  );
};

/**
 * One row of "Waits on you", the same design as an approval item: what (the count in words, in the exception
 * colour only when overdue), its one supporting fact under it, the amount in its own right-aligned column.
 */
/** A queue cell whose read failed: the label stays, the failure stands where the count was, and Retry re-reads it. */
const FailedWaitItem: React.FC<{ row: WaitRow; band: boolean; onRetry: () => void; retrying?: boolean }> = ({ row, band, onRetry, retrying = false }) => {
  const { t, ready, i18n } = useTranslation(undefined, { useSuspense: false });
  const copy = loadingCopy(ready ? i18n.language : undefined);
  return (
    <li role={retrying || row.retrying ? 'status' : 'alert'} className={cn('min-h-[84px] py-2.5', band && 'min-[900px]:px-[var(--panel-inset)] min-[900px]:first:pl-0 min-[900px]:last:pr-0')}>
      <Link to={row.href} className="hit-target block break-words text-control font-medium text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{row.label}</Link>
      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 text-control text-foreground">
        <span className="flex items-center gap-2"><Icon name="alert" aria-hidden className="size-5 shrink-0 text-destructive" />{copy.valueFailed}</span>
        <Button variant="outline" size="sm" aria-disabled={retrying || row.retrying || undefined} onClick={retrying || row.retrying ? undefined : onRetry} className="bg-card max-sm:min-h-11 pointer-coarse:min-h-11">
          <Icon name="refresh" aria-hidden className={cn('size-4', (retrying || row.retrying) && 'animate-spin')} />
          {retrying || row.retrying ? copy.retrying : ready ? t('ui.listState.retry', 'Retry') : 'Retry'}
        </Button>
      </span>
    </li>
  );
};

/** A queue cell whose read is still running: its label stays, a waiting block stands where the count will be. */
const LoadingWaitItem: React.FC<{ row: WaitRow; band: boolean }> = ({ row, band }) => (
  <li aria-busy="true" className={cn('min-h-[84px] py-2.5', band && 'min-[900px]:px-[var(--panel-inset)] min-[900px]:first:pl-0 min-[900px]:last:pr-0')}>
    <span className="block break-words text-control font-medium text-foreground">{row.label}</span>
    <Skeleton aria-hidden="true" className="mt-2 h-6 w-16" />
  </li>
);

/** The failed detail of a row, beside the row's link (a button cannot sit inside a link). */
const DetailFailure: React.FC<{ row: WaitRow }> = ({ row }) => row.detailFailure
  ? <ListState variant="error" quiet section={row.detailFailure.section} retrying={row.detailFailure.retrying} onRetry={row.detailFailure.onRetry} /> : null;

const WaitItem: React.FC<{ row: WaitRow; band?: boolean; onRetry?: () => void; retrying?: boolean }> = ({ row, band = false, onRetry, retrying }) => row.loading ? <LoadingWaitItem row={row} band={band} /> : row.failed && onRetry ? <FailedWaitItem row={row} band={band} onRetry={onRetry} retrying={retrying} /> : band ? (
  // In a band each kind is a figure: the count large, what it counts under it, the chevron pinned to the cell's edge.
  <li className="min-[900px]:px-[var(--panel-inset)] min-[900px]:first:pl-0 min-[900px]:last:pr-0">
    <Link
      to={row.href}
      className="grid min-h-11 grid-cols-[minmax(0,1fr)_1rem] items-start gap-x-3 py-2.5 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="min-w-0">
        <span className={cn('block text-metric font-semibold leading-tight tabular', COUNT_TONE[row.tone])}>{row.count}</span>
        <span className="block break-words text-control font-medium">{row.label}</span>
        {(row.detail || row.amount) && <span className="block break-words text-control text-muted-foreground tabular">{[row.detail, row.amount].filter(Boolean).map((part, index) => <React.Fragment key={index}>{index > 0 && ' · '}{part}</React.Fragment>)}</span>}
      </span>
      <span className="mt-2.5"><Chevron /></span>
    </Link>
    <DetailFailure row={row} />
  </li>
) : (
  <li>
    <Link
      to={row.href}
      className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 py-2.5 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="min-w-0">
        <span className="block break-words text-control font-medium"><span className={cn('tabular', COUNT_TONE[row.tone])}>{row.count}</span> {row.label}</span>
        {row.detail && <span className="block break-words text-control text-muted-foreground">{row.detail}</span>}
      </span>
      <span className="text-right text-control tabular">{row.amount}</span>
      <Chevron />
    </Link>
    <DetailFailure row={row} />
  </li>
);

/** Shared dashboard rows for the signed-in person's own overdue and due-today tasks. */
export const DashboardWaitsOnYou: React.FC<{
  rows: WaitRow[];
  pending?: boolean;
  error?: boolean;
  onRetry?: () => void;
  title?: string;
  emptyLabel?: string;
  testId?: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  plain?: boolean;
  count?: number;
  /** The count the header link already states (e.g. "All 3 approvals"): the badge shows only when it says more. */
  linkCount?: number;
  band?: boolean;
  /** Colour only counts that are overdue (red); every other count, waiting ones included, reads neutral. */
  overdueOnly?: boolean;
  skeletonRows?: number;
  tasksEnabled?: boolean;
  /** The PM dashboard refreshes its project and personal tasks together. */
  retryTasksWithQueue?: boolean;
  waiting?: boolean;
  readKey?: string;
  /** False while any shared read behind the groups is pending or failed (the caller knows its sources). */
  queueComplete?: boolean;
  /** The body's loaded height as CSS classes (see `WaitsOnYou`). */
  holdClass?: string;
  missingSources?: string[];
  emptyLink?: { to: string; label: string };
  calm?: boolean;
}> = ({ rows, pending = false, error = false, onRetry, title, emptyLabel, testId, lead, actions, className, plain, count, linkCount, band, overdueOnly = false, skeletonRows, tasksEnabled = true, retryTasksWithQueue = false, waiting, readKey, queueComplete, holdClass, missingSources, emptyLink, calm }) => {
  const { t } = useTranslation('dashboard');
  const tasks = useMyTasks(tasksEnabled);
  const today = useOrgToday();

  const taskRows = useMemo(() => {
    const open = (tasks.data ?? []).filter((task) => task.status !== 'Done');
    const overdueCount = open.filter((task) => task.end_date !== null && task.end_date < today).length;
    const dueTodayCount = open.filter((task) => task.end_date === today).length;
    const next: (WaitRow & { count: number })[] = [];

    if (overdueCount > 0) {
      next.push({
        id: 'my-overdue-tasks',
        count: overdueCount,
        label: t(overdueCount === 1 ? 'needs.myTaskOverdueOne' : 'needs.myTaskOverdueOther', overdueCount === 1 ? 'task overdue' : 'tasks overdue'),
        href: '/my-tasks',
        tone: 'lost',
      });
    }
    if (dueTodayCount > 0) {
      next.push({
        id: 'my-tasks-due-today',
        count: dueTodayCount,
        label: t(dueTodayCount === 1 ? 'needs.myTaskDueTodayOne' : 'needs.myTaskDueTodayOther', dueTodayCount === 1 ? 'task due today' : 'tasks due today'),
        href: '/my-tasks',
        tone: 'warn',
      });
    }
    return next;
  }, [tasks.data, today, t]);

  // With no cached rows a manual retry changes error to pending. isFetched
  // distinguishes that retry from the initial load so the button keeps focus.
  const taskRetrying = tasksEnabled && tasks.fetchStatus === 'fetching'
    && (tasks.isError || (tasks.isPending && tasks.isFetched));
  const taskError = tasksEnabled && tasks.isError;
  const retry = () => {
    if (error) onRetry?.();
    if (taskError || (tasksEnabled && error && retryTasksWithQueue)) void tasks.refetch({ cancelRefetch: false });
  };
  // The supplied total covers the shared queue only. An unknown or partial
  // source cannot be treated as zero when the personal rows are added.
  const complete = tasksEnabled && !tasks.isPending && !taskError && !pending && !error
    && rows.every((row) => typeof row.count === 'number');
  // The known total is a lower bound while any source is missing; the badge marks it so (E11-REQ-04).
  const total = count !== undefined
    ? taskRows.reduce((sum, row) => sum + row.count, 0) + count
    : undefined;
  // A failed task read keeps its cell in a row that has other groups, so a missing count never reads as none (#3630).
  const failedTasks = (taskError || taskRetrying) && !error && taskRows.length === 0 && rows.length > 0;
  const waitingTasks = !failedTasks && tasksEnabled && tasks.isPending && tasks.fetchStatus === 'fetching' && taskRows.length === 0 && rows.length > 0;
  const rowsWithTasks = [...(failedTasks ? [{ id: 'my-tasks-failed', count: '', label: t('needs.myTasksLoading', 'Your tasks'), href: '/my-tasks', tone: 'neutral' as const, failed: true, retrying: taskRetrying }] : []), ...(waitingTasks ? [{ id: 'my-tasks-loading', count: '', label: t('needs.myTasksLoading', 'Your tasks'), href: '/my-tasks', tone: 'neutral' as const, loading: true }] : []), ...taskRows, ...rows].map((row) => (overdueOnly && row.tone === 'warn' ? { ...row, tone: 'neutral' as const } : row));
  const taskWaiting = tasksEnabled && tasks.isPending && tasks.fetchStatus === 'fetching';
  const readWaiting = waiting ?? pending;

  return (
    <WaitsOnYou
      rows={rowsWithTasks}
      // A15: the person's own task rows never hold back rows (or lead items) that are already here.
      pending={pending || (tasks.isPending && rows.length === 0 && !lead)}
      waiting={readWaiting || taskWaiting}
      readKey={readKey}
      error={error || taskError || taskRetrying}
      errorTitle={taskError && !error && !failedTasks ? t('hub.engineer.tasksError', 'Your tasks could not be loaded.') : undefined}
      retrying={taskRetrying}
      onRetry={retry}
      title={title}
      emptyLabel={emptyLabel}
      testId={testId}
      lead={lead}
      actions={actions}
      className={className}
      plain={plain}
      count={total}
      linkCount={linkCount}
      band={band}
      skeletonRows={skeletonRows}
      holdClass={holdClass}
      missingSources={missingSources}
      emptyLink={emptyLink}
      calm={calm}
      queueComplete={queueComplete !== false && complete}
    />
  );
};

export interface ProjectRow {
  id: string;
  name: string;
  /** What needs the person, in a few words ("9 overdue tasks · 1 purchase to approve"). */
  reason: string | null;
  /** Company dashboard counts are structured for desktop columns and labelled per project on phones. */
  needs?: {
    /** Null = unknown (never printed as 0). */
    tasksOverdue: number | null;
    phasesLate: number;
    invoicesOverdue: number;
    awaitingApproval: number;
    overBudget: boolean;
  };
  /** 0–100, or null when unknown. */
  delivery: number | null;
  /** Percent of budget used (can pass 100), or null when unknown. */
  budgetUsed: number | null;
  status: string;
  /** Red pill and red budget figure. */
  offTrack: boolean;
  href: string;
  /** Tooltip: the contractual name when a short name is shown. */
  title?: string;
}

const pct = (value: number | null) => value === null ? '—' : `${Math.round(value)}%`;

/**
 * Projects as ONE compact list: name · reason · delivery % · budget used % · status. A column nobody has a value
 * for is not drawn. Rows that need nothing (`reason` null, not off track) are quiet single lines at the end.
 */
export const ProjectRows: React.FC<{
  title: string;
  rows: ProjectRow[];
  pending?: boolean;
  error?: boolean;
  onRetry: () => void;
  /** The failed read is running again (the caller already holds the failure): the message stays and the button spins. */
  retrying?: boolean;
  /** The section body's loaded height as CSS classes. Only the loading and failed states take it; the rows and the empty line keep their natural height. */
  holdClass?: string;
  /** "All 7 projects" link. */
  allLink?: { to: string; label: string };
  emptyLabel: string;
  /** One quiet line under the list (e.g. "6 projects can't be checked against budget"). */
  footer?: React.ReactNode;
  testId?: string;
  /** Rows the loading and failed states hold (default 5). */
  skeletonRows?: number;
  /** The delivery read is still running: the Delivery column keeps its place with a waiting block until the figures arrive. */
  deliveryPending?: boolean;
  /** The delivery read failed: the Delivery column keeps its place with a dash, and `notices` names the failure. */
  deliveryError?: boolean;
  /** Failed reads that fill part of the rows, each with its own Retry, under the list. */
  notices?: React.ReactNode;
}> = ({ title, rows, pending = false, error = false, retrying = false, holdClass, onRetry, allLink, emptyLabel, footer, deliveryPending = false, deliveryError = false, notices, testId = 'project-rows', skeletonRows = 5 }) => {
  const { t } = useTranslation('dashboard');
  const { t: ts } = useTranslation('status');
  const showDelivery = deliveryPending || deliveryError || rows.some((row) => row.delivery !== null);
  const showBudget = rows.some((row) => row.budgetUsed !== null);
  const showReason = rows.some((row) => row.reason);
  const showStructuredNeeds = rows.some((row) => row.needs !== undefined);
  const needColumns = [
    { key: 'tasksOverdue', label: t('home.colTasksOverdue', 'Tasks overdue') },
    { key: 'phasesLate', label: t('home.colPhasesLate', 'Phases late') },
    { key: 'invoicesOverdue', label: t('home.colInvoicesOverdue', 'Invoices overdue') },
    { key: 'awaitingApproval', label: t('home.colAwaitingApproval', 'Awaiting approval') },
  ] as const;
  const cols = [
    'minmax(0,1.6fr)',
    ...(showStructuredNeeds ? ['repeat(4,minmax(2.7rem,0.35fr))'] : showReason ? ['minmax(14rem,1.8fr)'] : []),
    showDelivery ? '5rem' : null,
    showBudget ? '7.5rem' : null,
    showStructuredNeeds ? '14rem' : 'minmax(7rem,1fr)',
  ].filter(Boolean).join(' ');
  const sorted = [...rows.filter((row) => row.offTrack || row.reason), ...rows.filter((row) => !row.offTrack && !row.reason)];
  const firstExceptionIndex = sorted.findIndex((row) => row.offTrack);
  return (
    <Card data-testid={testId}>
      <CardHead level={2} actions={allLink ? <Link to={allLink.to} className="hit-target inline-flex items-center gap-1 text-control font-medium text-primary-text hover:underline pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{allLink.label}<Icon name="chev" className="size-4" /></Link> : undefined}>{title}</CardHead>
      <div className={cn('px-[var(--panel-inset)] pb-2', (pending || error) && holdClass)}>
        {pending ? <ListState variant="loading" shape="items" rows={skeletonRows} section={title} className="max-[899px]:[&_[data-skeleton-shape]>div]:min-h-24" />
          : error ? <ListState variant="error" section={title} retrying={retrying} onRetry={onRetry} quiet />
            : sorted.length === 0 ? <p className="pb-2 text-control text-muted-foreground">{emptyLabel}</p>
              : (
                <>
                  {/* Same columns and the same gap as the rows, so each header sits on its column's edge. */}
                  <div style={{ gridTemplateColumns: cols }} className="hidden gap-x-3 pb-1 text-control text-muted-foreground min-[900px]:grid">
                    <span>{t('home.colProject', 'Project')}</span>
                    {showStructuredNeeds ? needColumns.map((column) => <span key={column.key} className="min-w-0 text-right">{column.label}</span>) : showReason && <span>{t('home.colNeeds', 'Needs you')}</span>}
                    {showDelivery && <span className="text-right">{t('home.colDelivery', 'Delivery')}</span>}
                    {showBudget && <span tabIndex={0} className="text-right" title={t('home.budgetUsedHelp', 'Spent as a share of budget, before tax')}>{t('home.colBudget', 'Budget used')}</span>}
                    <span className="text-right">{t('home.colStatus', 'Status')}</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {sorted.map((row, index) => {
                      const quiet = !row.offTrack && !row.reason;
                      const emphasized = row.offTrack && index === firstExceptionIndex;
                      const rowStatus = statusLabel('project', row.status, ts);
                      const needFacts = row.needs ? needColumns.map((column) => {
                        const count = row.needs?.[column.key] ?? 0;
                        const label = column.key === 'tasksOverdue'
                          ? t('home.mobileTasksOverdue', { count, defaultValue_one: '{{count}} task overdue', defaultValue_other: '{{count}} tasks overdue' })
                          : column.key === 'phasesLate'
                            ? t('home.mobilePhasesLate', { count, defaultValue_one: '{{count}} phase late', defaultValue_other: '{{count}} phases late' })
                            : column.key === 'invoicesOverdue'
                              ? t('home.mobileInvoicesOverdue', { count, defaultValue_one: '{{count}} invoice overdue', defaultValue_other: '{{count}} invoices overdue' })
                              : t('home.mobileAwaitingApproval', { count, defaultValue_one: '{{count}} awaiting approval', defaultValue_other: '{{count}} awaiting approval' });
                        return { key: column.key, label, urgent: column.key !== 'awaitingApproval' };
                      }) : [];
                      const mobileFacts = row.needs ? [
                        ...needFacts.filter((fact) => (row.needs?.[fact.key] ?? 0) > 0),
                        showDelivery && row.delivery !== null && row.delivery > 0
                          ? { key: 'delivery', label: `${pct(row.delivery)} ${t('home.mobileDelivered', 'delivered')}`, urgent: false }
                          : null,
                        showBudget && row.budgetUsed !== null && row.budgetUsed > 0
                          ? { key: 'budget', label: `${pct(row.budgetUsed)} ${t('home.colBudget', 'Budget used').toLowerCase()}`, urgent: false }
                          : row.needs.overBudget && showBudget
                            ? { key: 'budget', label: t('home.overBudget', 'Over budget'), urgent: false }
                            : null,
                      ].filter((fact): fact is { key: string; label: string; urgent: boolean } => fact !== null) : [];
                      const structuredAriaLabel = row.needs ? [
                        row.name,
                        ...needFacts.filter((fact) => row.needs?.[fact.key] !== null).map((fact) => fact.label),
                        ...mobileFacts.filter((fact) => fact.key === 'delivery' || fact.key === 'budget').map((fact) => fact.label),
                        `${t('home.colStatus', 'Status')}: ${rowStatus}`,
                      ].filter(Boolean).join('; ') : undefined;
                      return (
                        <li key={row.id}>
                          <Link
                            to={row.href}
                            title={row.title}
                            aria-label={structuredAriaLabel}
                            style={{ '--cols': cols } as React.CSSProperties}
                            className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring min-[900px]:[grid-template-columns:var(--cols)]"
                          >
                            <span className="min-w-0 text-control font-medium">{row.name}{row.status === 'Won, Pending KoM' && <span className="block text-control font-normal text-muted-foreground">{ts('project.kickoffDetail', 'Waiting for kickoff')}</span>}</span>
                            {/* The status column is wide enough for the longest translated status on one line. */}
                            <span className={cn(showStructuredNeeds ? 'min-[900px]:order-8' : 'min-[900px]:order-5', 'min-w-0 max-w-full justify-self-end text-right')}><StatusPill wrap={false} variant={toneVariant(statusTone('project', row.status) === 'exception' ? 'exception' : 'neutral')}>{rowStatus}</StatusPill></span>
                            {showStructuredNeeds && row.needs ? (
                              <>
                              <span className="col-span-2 hidden grid-cols-2 gap-x-5 gap-y-0.5 text-control tabular min-[900px]:contents">
                                {needColumns.map((column) => {
                                  const exceptionNeed = column.key !== 'awaitingApproval' && (row.needs?.[column.key] ?? 0) > 0;
                                  return (
                                    <span
                                      key={column.key}
                                      className={cn(
                                        'min-w-0 min-[900px]:order-2 min-[900px]:text-right',
                                        emphasized && exceptionNeed ? 'text-destructive-text' : 'font-normal text-foreground',
                                      )}
                                    >
                                      <span className="min-[900px]:hidden">{column.label}: </span>
                                      {row.needs?.[column.key] ?? '—'}
                                    </span>
                                  );
                                })}
                              </span>
                              <span data-testid="project-needs-mobile" className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-control tabular min-[900px]:hidden">
                                {mobileFacts.map((fact) => <span key={fact.key} className={cn(fact.urgent ? 'text-destructive-text' : 'text-foreground')}>{fact.label}</span>)}
                              </span>
                              </>
                            ) : showReason && <span className={cn('col-span-2 min-w-0 text-control min-[900px]:order-2 min-[900px]:col-span-1', emphasized ? 'text-destructive-text' : quiet ? 'text-muted-foreground' : 'text-foreground')}>{row.reason ?? ''}</span>}
                            {(showDelivery || showBudget) && (
                              <span className={cn('col-span-2 flex gap-4 text-control tabular text-foreground min-[900px]:contents', row.needs && 'hidden min-[900px]:contents')}>
                                {showDelivery && <span className={cn(showStructuredNeeds ? 'min-[900px]:order-6' : 'min-[900px]:order-3', 'min-[900px]:text-right')}>
                                  {!row.needs && <span className="min-[900px]:hidden">{t('home.colDelivery', 'Delivery')} </span>}
                                  {deliveryPending && row.delivery === null ? <Skeleton aria-hidden="true" className="inline-block h-4 w-8 align-middle" /> : pct(row.delivery)}
                                </span>}
                                {showBudget && <span className={cn(showStructuredNeeds ? 'min-[900px]:order-7' : 'min-[900px]:order-4', 'min-[900px]:text-right', emphasized && row.budgetUsed !== null && row.budgetUsed >= 90 && 'text-destructive-text')}>
                                  {!row.needs && <span className="min-[900px]:hidden">{t('home.colBudget', 'Budget used')} </span>}
                                  {pct(row.budgetUsed)}{row.needs?.overBudget && <span className={cn(emphasized ? 'text-destructive-text' : 'font-normal text-foreground')}> · {t('home.overBudget', 'Over budget')}</span>}
                                </span>}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
        {!pending && !error && sorted.length > 0 && notices}
        {footer && !pending && !error && <p className="pt-2 text-control text-muted-foreground">{footer}</p>}
      </div>
    </Card>
  );
};

/** Secondary blocks that have no page of their own: closed until asked for, drawn only once opened. */
export const Analysis: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <Card data-testid="dashboard-analysis">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden items-center justify-between gap-2 px-[var(--panel-inset)] text-group font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {title}<Icon name="chev" className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
        </summary>
        {open && <div className="grid gap-[var(--space-panel-gap)] p-[var(--panel-inset)] pt-2">{children}</div>}
      </details>
    </Card>
  );
};
