import { LinkedListTile } from '@/src/components/blocks/FramedList';
import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { BillingPlanLink } from '@/src/components/finance/BillingPlanLink';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useBillingBoard } from '@/src/hooks/useBillingBoard';
import { useRoleOptions } from '@/src/hooks/useRoleOptions';
import { groupBoard, type BoardCard, type BoardColumn, type BoardRow } from '@/src/lib/billingBoard';
import { stageDaysPastTargetDate } from '@/src/lib/billingStages';
import { BOARD_LIMIT } from '@/src/lib/db/billingBoard';
import { formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { BillingBoardWorkOrderSteps } from './BillingBoardWorkOrderSteps';

/**
 * #2681 — the billing board: every open claim by step and age (docs/specs/billing-board.spec.md). A read-only view over the claims'
 * own steps; no drag, no write. Moving a claim = completing its step on the claim, which the card opens. Columns on desktop (scrolling
 * sideways), stacked sections on a phone.
 */

const claimHref = (c: BoardCard) =>
  `/projects/${c.projectId}/contract?open=${c.claimId}&openType=billingClaim`;

const ClaimCard: React.FC<{ card: BoardCard }> = ({ card }) => {
  const { t } = useTranslation('finance');
  const roles = useRoleOptions();
  return (
    <li>
      <LinkedListTile surface to={claimHref(card)} data-testid="billing-board-card">
        <span className="block truncate font-medium">{card.projectName}</span>
        {card.woNumber && <span className="block truncate text-muted-foreground">{t('billingBoard.workOrder', { defaultValue: 'Work order {{number}}', number: card.woNumber })}</span>}
        <span className="mt-1 block text-muted-foreground">{t('billingBoard.progress', { defaultValue: '{{done}} of {{total}} steps', done: card.stepsDone, total: card.stepCount })}</span>
        {card.ownerRole && <span className="block text-muted-foreground">{t('billingBoard.holder', { defaultValue: 'Waiting on {{role}}', role: roles.label(card.ownerRole) })}</span>}
        <span className="mt-2 flex flex-wrap items-center gap-2">
          <span data-testid="billing-board-age" className="tabular-nums">
            {card.ageDays === null
              ? t('billingBoard.notStarted', 'Not started')
              : t('billingBoard.age', { defaultValue: '{{count}} days on this step', count: card.ageDays })}
          </span>
          {card.overdueDays !== null && (
            <StatusPill variant="overdue">
              {t('billingBoard.overdue', { defaultValue: '{{count}} days past target', count: card.overdueDays })}
            </StatusPill>
          )}
        </span>
      </LinkedListTile>
    </li>
  );
};

const Column: React.FC<{ column: BoardColumn }> = ({ column }) => {
  const { t } = useTranslation('finance');
  const title = column.allDone ? t('billingBoard.allDone', 'All steps done') : column.name;
  return (
    <section aria-label={title ?? undefined} data-testid="billing-board-column" className="min-w-0 md:w-72 md:shrink-0">
      <h2 className="mb-2 flex items-baseline justify-between gap-2 text-[14px] font-semibold">
        <span className="truncate">{title}</span>
        <span className="tabular-nums text-muted-foreground">{column.claimCount}</span>
      </h2>
      <div data-testid="billing-board-column-totals" className="mb-2 space-y-0.5 text-control tabular-nums text-muted-foreground">
        {column.totals.map((total) => (
          <p key={total.currency}>{t('billingBoard.columnTotal', { defaultValue: '{{amount}} total', amount: (total.amount !== null && formatExactMoney(total.amount, total.currency, getNumberLocale(), { wholeUnits: true })) || `${total.currency} —` })}</p>
        ))}
      </div>
      {column.allDone && <p className="mb-2 text-control text-muted-foreground">{t('billingBoard.allDoneHint', 'Ready to invoice. Age counts from the last step.')}</p>}
      <ul className="flex flex-col gap-2">
        {column.cards.map((card) => <ClaimCard key={card.claimId} card={card} />)}
      </ul>
    </section>
  );
};

type BillingBoardGroup = 'step' | 'project' | 'owner';

function groupBoardByKey(
  rows: ReadonlyArray<BoardRow>,
  keyOf: (row: BoardRow) => { key: string; name: string },
): BoardColumn[] {
  const byKey = new Map<string, { name: string; rows: BoardRow[] }>();
  for (const row of rows) {
    const { key, name } = keyOf(row);
    const entry = byKey.get(key) ?? { name, rows: [] };
    entry.rows.push(row);
    byKey.set(key, entry);
  }
  return [...byKey.entries()]
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([key, entry]) => {
      const grouped = groupBoard(entry.rows);
      const cards = grouped.flatMap((c) => c.cards);
      const totals = grouped.length === 1 ? grouped[0].totals : [];
      return {
        key,
        name: entry.name,
        allDone: false,
        claimCount: cards.length,
        totals,
        cards,
      };
    });
}

const BillingBoard: React.FC = () => {
  const { t } = useTranslation('finance');
  const roles = useRoleOptions();
  const [params, setParams] = useSearchParams();
  const all = useBillingBoard(null);
  const wantedProject = params.get('project');
  const ownerFilter = params.get('owner') ?? '';
  const overdueFilter = params.get('overdue') === 'true';
  const rawGroup = params.get('group');
  const groupMode: BillingBoardGroup = rawGroup === 'project' || rawGroup === 'owner' ? rawGroup : 'step';

  const projectOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of all.data?.rows ?? []) seen.set(r.projectId, r.projectName);
    return [...seen.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all.data]);
  const ownerOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const r of all.data?.rows ?? []) {
      if (r.ownerRole) seen.add(r.ownerRole);
    }
    return [...seen].map((value) => ({ value, label: roles.label(value) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all.data, roles]);
  // An unknown ?project= is ignored (the filter simply shows everything).
  const projectId = wantedProject && projectOptions.some((o) => o.value === wantedProject) ? wantedProject : null;
  const filtered = useBillingBoard(projectId, projectId !== null);
  const query = projectId ? filtered : all;
  const search = params.get('q') ?? '';
  const rows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    const loaded = query.data?.rows ?? [];
    return loaded.filter((row) => {
      if (ownerFilter && row.ownerRole !== ownerFilter) return false;
      if (overdueFilter && (row.allDone || stageDaysPastTargetDate({ completedOn: null, targetOn: row.dueOn }, row.today) === null)) return false;
      if (!needle) return true;
      return row.projectName.toLocaleLowerCase().includes(needle)
        || (row.woNumber ?? '').toLocaleLowerCase().includes(needle);
    });
  }, [query.data, search, ownerFilter, overdueFilter]);
  const columns = useMemo(() => {
    if (groupMode === 'project') {
      return groupBoardByKey(rows, (row) => ({ key: row.projectId, name: row.projectName }));
    }
    if (groupMode === 'owner') {
      return groupBoardByKey(rows, (row) => ({
        key: row.ownerRole ?? '__none__',
        name: row.ownerRole ? roles.label(row.ownerRole) : t('billingBoard.noOwner', 'No owner'),
      }));
    }
    return groupBoard(rows);
  }, [groupMode, rows, roles, t]);
  const total = columns.reduce((n, c) => n + c.cards.length, 0);

  const filterDefs = useMemo<ListFilterDef[]>(() => [
    { key: 'project', label: t('billingBoard.filterProject', 'Project'), kind: 'select', options: projectOptions },
    { key: 'owner', label: t('billingBoard.filterOwner', 'Waiting on'), kind: 'select', options: ownerOptions },
    {
      key: 'overdue',
      label: t('billingBoard.filterOverdue', 'Past target'),
      kind: 'select',
      options: [{ value: 'true', label: t('billingBoard.filterOverdueOnly', 'Past target only') }],
    },
  ], [ownerOptions, projectOptions, t]);

  const setSearch = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value); else next.delete('q');
    setParams(next, { replace: true });
  };

  const setGroup = (value: BillingBoardGroup) => {
    const next = new URLSearchParams(params);
    if (value === 'step') next.delete('group'); else next.set('group', value);
    setParams(next, { replace: true });
  };

  return (
    <ListPage
      firstContent={firstContentState(query)}
      dashboard
      bodyClassName="p-3"
      title={t('billingBoard.title', 'Billing board')}
      count={query.isSuccess ? total : undefined}
      countLine={query.isSuccess ? t('billingBoard.countLine', { count: total, defaultValue_one: '{{count}} claim', defaultValue_other: '{{count}} claims' }) : undefined}
      summary={query.isSuccess ? <KPIRow band framed><KPITile icon="invoices" tone="blue" label={t('billingBoard.claimCount', 'Claims')} value={total} testId="billing-claim-count" /></KPIRow> : undefined}
      headerSecondaryActions={<BillingPlanLink />}
      banner={query.isSuccess && query.data.truncated ? (
        <p role="status" data-testid="billing-board-truncated" className="mb-3 text-control text-muted-foreground">
          {t('billingBoard.truncated', { defaultValue: 'Showing the {{count}} oldest. Filter by project to see the rest.', count: BOARD_LIMIT })}
        </p>
      ) : undefined}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('billingBoard.search', 'Search claims…'),
        ariaLabel: t('billingBoard.searchAria', 'Search claims'),
        searchSurface: 'billing-board',
        module: 'finance',
        resultCount: total,
      }}
      filterBuilder={(
        <ListFilterChips
          defs={filterDefs}
          values={{
            project: projectId ?? '',
            owner: ownerFilter,
            overdue: overdueFilter ? 'true' : '',
          }}
          onChange={(next) => {
            const updated = new URLSearchParams(params);
            for (const key of ['project', 'owner', 'overdue'] as const) {
              if (next[key]) updated.set(key, next[key]);
              else updated.delete(key);
            }
            setParams(updated, { replace: true });
          }}
          testId="billing-board-filters"
        />
      )}
      groupConfig={{
        label: t('billingBoard.groupBy', 'Group by'),
        value: groupMode,
        onChange: (value) => setGroup(value as BillingBoardGroup),
        options: [
          { value: 'step', label: t('billingBoard.groupStep', 'Group: Step') },
          { value: 'project', label: t('billingBoard.groupProject', 'Group: Project') },
          { value: 'owner', label: t('billingBoard.groupOwner', 'Group: Waiting on') },
        ],
      }}
      showing={{ shown: total, total }}
    >
      {query.isPending && <ListState variant="loading" shape="cards" rows={3} />}
      {query.isError && <ListState variant="error" onRetry={() => { void query.refetch(); }} title={t('billingBoard.error', 'The billing board could not be loaded.')} />}
      {query.isSuccess && columns.length === 0 && (
        <ListState variant="empty" title={t('billingBoard.empty', 'No claims to show')} sub={t('billingBoard.emptySub', 'Claims appear here once they have billing steps.')} />
      )}
      {query.isSuccess && columns.length > 0 && (
        <div role="region" aria-label={t('billingBoard.claimSteps', 'Claim steps')} tabIndex={0} className="flex flex-col gap-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring md:flex-row md:items-start md:overflow-x-auto md:pb-2">
          {columns.map((c) => <Column key={c.key || 'done'} column={c} />)}
        </div>
      )}
      <BillingBoardWorkOrderSteps projectId={projectId} />
    </ListPage>
  );
};

export default BillingBoard;
