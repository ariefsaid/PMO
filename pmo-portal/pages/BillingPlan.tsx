import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { parsePageParam } from '@/src/hooks/usePageParam';
import { Button } from '@/src/components/blocks/ActionButton';
import { Figure } from '@/src/components/blocks/figures';
import { ListFigureBand } from '@/src/components/templates/ListFigureBand';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { BillingPlanSettingsModal } from '@/src/components/finance/BillingPlanSettingsModal';
import { useBillingPlanCandidates, useBillingPlanSettings, useBillingUnacceptedProgress } from '@/src/hooks/useBillingPlan';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { addMonths, doneNotClaimedAge, groupByProject, isOverLimit, monthOf, overClaimWarning, planTotals, resolveTarget, type PlanCandidate } from '@/src/lib/billingPlan';
import { PLAN_LIMIT } from '@/src/lib/db/billingPlan';
import { formatCurrency, formatMonthYearShort, formatNumberExact } from '@/src/lib/format';
import { cardMoney } from '@/src/lib/cardMoney';
import { ExactAmount } from '@/src/components/blocks/figures/ExactAmount';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

/**
 * #2682 — the monthly billing plan (docs/specs/monthly-billing-plan.spec.md): accepted-not-yet-claimed work as a pick list against the
 * month's target, alongside assessed progress still awaiting client acceptance. Candidates only: ticks are view state (nothing is stored),
 * nothing here raises a claim or an invoice, and over-claim is a warning, never a block. #2675: each accepted line shows its age as information.
 */

const LineRow: React.FC<{ c: PlanCandidate; picked: boolean; onToggle: () => void; limit: number | null; alertOn: boolean }> = ({ c, picked, onToggle, limit, alertOn }) => {
  const { t } = useTranslation('finance');
  const title = c.kind === 'line' ? `${c.itemCode ?? ''} ${c.description ?? ''}`.trim() : (c.description ?? '');
  const warn = picked && overClaimWarning(c);
  const age = doneNotClaimedAge(c.acceptedOn, c.today);
  const over = isOverLimit(age, limit, alertOn);
  return (
    <li data-testid="billing-plan-line" className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,auto)_minmax(0,auto)]">
      <Checkbox checked={picked} onChange={onToggle} label={t('billingPlan.pick', { defaultValue: 'Pick {{item}}', item: title })} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-control font-medium">{title}</span>
        <span className="block text-control text-muted-foreground">
          {c.woNumber ? t('billingPlan.workOrder', { defaultValue: 'Work order {{number}}', number: c.woNumber }) : t('billingPlan.noWorkOrderNumber', 'Work order')}
          {c.kind === 'order' && ` · ${t('billingPlan.moneyOnly', 'No contract lines')}`}
          {c.kind === 'line' && c.unclaimedQuantity !== null && ` · ${t('billingPlan.unclaimedQty', { defaultValue: '{{qty}} {{unit}} accepted, not claimed', qty: formatNumberExact(c.unclaimedQuantity), unit: c.unit ?? '' })}`}
        </span>
        {warn && (
          <StatusPill variant="overdue" data-testid="billing-plan-overclaim">
            {t('billingPlan.overClaimed', 'Over-claimed: this would pass the contract quantity')}
          </StatusPill>
        )}
      </div>
      {/* #2675: the age of "done, not yet claimed": information on every line; flagged only when the reminder is on and over the limit. */}
      <span data-testid="billing-plan-age-slot" className="col-start-2 flex flex-col items-start gap-1 text-control text-muted-foreground sm:col-start-auto sm:items-end">
        {age !== null && <span data-testid="billing-plan-age" className="tabular-nums">{t('billingPlan.ageSince', { count: age, defaultValue_one: '{{count}} day since accepted', defaultValue_other: '{{count}} days since accepted' })}</span>}
        {over && limit !== null && (
          <StatusPill variant="overdue" data-testid="billing-plan-over-limit">{t('billingPlan.overLimit', { count: limit, defaultValue_one: 'Over the {{count}}-day limit', defaultValue_other: 'Over the {{count}}-day limit' })}</StatusPill>
        )}
      </span>
      <Figure className="col-start-2 sm:col-start-auto sm:text-right">{formatCurrency(c.value, c.currency)}</Figure>
    </li>
  );
};

const BillingPlan: React.FC = () => {
  const { t } = useTranslation('finance');
  const may = usePermission();
  const managementViewsEnabled = useOrgSwitch('managementViews').data === true;
  const orgCurrency = useOrgCurrency();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [pageSize, setPageSize] = useState(50);
  const all = useBillingPlanCandidates(null);
  const unacceptedAll = useBillingUnacceptedProgress(null, managementViewsEnabled);
  const settingsQuery = useBillingPlanSettings();
  const wantedProject = params.get('project');
  const projectOptions: ComboboxOption[] = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of all.data?.rows ?? []) seen.set(r.projectId, r.projectName);
    for (const r of unacceptedAll.data?.rows ?? []) seen.set(r.projectId, r.projectName);
    return [...seen.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all.data, unacceptedAll.data]);
  const projectId = wantedProject && projectOptions.some((o) => o.value === wantedProject) ? wantedProject : null;
  const filtered = useBillingPlanCandidates(projectId, projectId !== null);
  const unacceptedFiltered = useBillingUnacceptedProgress(projectId, managementViewsEnabled && projectId !== null);
  const query = projectId ? filtered : all;
  const unacceptedQuery = projectId ? unacceptedFiltered : unacceptedAll;
  // A section that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const planHold = useHeldFailure(query.isError, query.isPending, { identity: projectId ?? '', fetching: query.isFetching });
  const unacceptedHold = useHeldFailure(unacceptedQuery.isError, unacceptedQuery.isPending, { identity: projectId ?? '', fetching: unacceptedQuery.isFetching });
  const rows = useMemo(() => query.data?.rows ?? [], [query.data]);
  const allGroups = useMemo(() => groupByProject(rows), [rows]);
  const ordered = useMemo(() => allGroups.flatMap((group) => group.candidates), [allGroups]);
  const page = Math.min(parsePageParam(params.get('page') ?? ''), Math.max(1, Math.ceil(ordered.length / pageSize)));
  const pageRows = ordered.slice((page - 1) * pageSize, page * pageSize);
  const groups = groupByProject(pageRows);
  const setPage = (next: number) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next > 1) updated.set('page', String(next)); else updated.delete('page');
    return updated;
  });
  const unacceptedRows = useMemo(() => unacceptedQuery.data?.rows ?? [], [unacceptedQuery.data]);
  const [unacceptedPageSize, setUnacceptedPageSize] = useState(50);
  const unacceptedPage = Math.min(parsePageParam(params.get('unacceptedPage') ?? ''), Math.max(1, Math.ceil(unacceptedRows.length / unacceptedPageSize)));
  const unacceptedPageRows = unacceptedRows.slice((unacceptedPage - 1) * unacceptedPageSize, unacceptedPage * unacceptedPageSize);
  const setUnacceptedPage = (next: number) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next > 1) updated.set('unacceptedPage', String(next)); else updated.delete('unacceptedPage');
    return updated;
  });
  const unacceptedGroups = useMemo(() => {
    const grouped = new Map<string, { projectId: string; projectName: string; rows: typeof unacceptedRows }>();
    for (const row of unacceptedPageRows) {
      const group = grouped.get(row.projectId) ?? { projectId: row.projectId, projectName: row.projectName, rows: [] };
      group.rows.push(row);
      grouped.set(row.projectId, group);
    }
    return [...grouped.values()];
  }, [unacceptedPageRows]);

  // The month on screen starts at the organisation's today (from the server), never the device clock.
  const orgToday = useOrgToday();
  const today = all.data?.rows[0]?.today ?? unacceptedAll.data?.rows[0]?.today ?? orgToday;
  const [offset, setOffset] = useState(0);
  const month = today ? addMonths(monthOf(today), offset) : null;
  const settings = settingsQuery.data ?? null;
  const settingsHold = useHeldFailure(settingsQuery.isError, settingsQuery.isPending, { fetching: settingsQuery.isFetching });
  // A kept answer still serves the button and the target when only its refresh failed.
  const settingsRetry = !settings && settingsHold.failed ? { retrying: settingsHold.retrying, onRetry: () => { void settingsQuery.refetch(); } } : null;
  const settingsPending = !settings && settingsHold.pending;
  const target = month && settings ? resolveTarget(settings, settings.monthTargets, month) : null;
  const alertOn = settings?.reminderOn === true;
  const limit = settings?.doneNotClaimedAfterDays ?? null;
  const overCount = useMemo(
    () => (alertOn && limit !== null ? rows.filter((r) => isOverLimit(doneNotClaimedAge(r.acceptedOn, r.today), limit, true)).length : 0),
    [rows, alertOn, limit],
  );
  const totals = useMemo(() => planTotals(rows, picked, target), [rows, picked, target]);
  const monthLabel = month ? formatMonthYearShort(month) : '';

  const setProject = (value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set('project', value); else next.delete('project');
    next.delete('page');
    next.delete('unacceptedPage');
    setParams(next, { replace: true });
  };
  const toggle = (key: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const setMany = (keys: string[], on: boolean) => setPicked((prev) => {
    const next = new Set(prev);
    for (const k of keys) { if (on) next.add(k); else next.delete(k); }
    return next;
  });
  const fmt = (n: number, cur: string | null) => formatCurrency(n, cur ?? orgCurrency);
  // A summary card shows the short amount; the exact one is in the library tooltip, a press popover and the screen-reader name, like every other card (#3849).
  const card = (n: number, cur: string | null) => { const { short, exact } = cardMoney(n, cur ?? orgCurrency, (v) => fmt(v, cur)); return { value: <ExactAmount value={short} exact={exact} /> }; };

  return (
    <ListPage
      title={t('billingPlan.title', 'Billing plan')}
      count={query.isSuccess ? rows.length : undefined}
      countLine={query.isSuccess ? t('billingPlan.countLine', { count: rows.length, defaultValue_one: '{{count}} line to claim', defaultValue_other: '{{count}} lines to claim' }) : undefined}
      primaryAction={!may('edit', 'billingStage') ? undefined : settingsRetry
        ? <ListState variant="error" quiet section={t('billingPlan.settings.open', 'Plan settings')} {...settingsRetry} />
        : <Button variant="outline" loading={settingsPending} onClick={() => setEditing(true)} data-testid="billing-plan-settings-button"><Icon name="admin" />{t('billingPlan.settings.open', 'Plan settings')}</Button>}
      banner={(
        <p data-testid="billing-plan-statement" className="text-control text-muted-foreground">
          {t('billingPlan.statement', 'Candidates only. Nothing here raises a claim or an invoice.')} {t('billingPlan.ticksNote', 'Your picks are not saved; they reset when you leave this page.')}
        </p>
      )}
    >
      <div className="min-w-0 p-3">
      <section aria-label={t('billingPlan.summary', 'Month summary')} data-testid="billing-plan-summary" className="sticky top-0 z-10 mb-4 bg-background">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => setOffset((o) => o - 1)} aria-label={t('billingPlan.prevMonth', 'Previous month')}>‹</Button>
            <h2 className="min-w-28 text-center text-[14px] font-semibold" data-testid="billing-plan-month">{monthLabel}</h2>
            <Button variant="ghost" size="sm" onClick={() => setOffset((o) => o + 1)} aria-label={t('billingPlan.nextMonth', 'Next month')}>›</Button>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>{t('billingPlan.clear', 'Clear picks')}</Button>
        </div>
        <ListFigureBand className="mt-2" items={[
          { key: 'target', label: t('billingPlan.target', 'Target'), ...(target ? card(target.amount, target.currency) : { value: <span className="block min-w-0 whitespace-normal break-words text-base">{t('billingPlan.noTarget', 'No target set')}</span> }), valueTestId: 'billing-plan-target', loading: settingsPending, ...(settingsRetry ? { error: true, ...settingsRetry } : {}) },
          { key: 'picked', label: t('billingPlan.pickedTotal', { defaultValue: 'Picked ({{count}})', count: totals.pickedCount }), ...card(totals.counted, totals.countedCurrency), valueTestId: 'billing-plan-picked' },
          { key: 'remaining', label: totals.aboveTarget ? t('billingPlan.aboveTarget', 'Above target by') : t('billingPlan.leftToTarget', 'Left to target'), ...(totals.remaining === null ? { value: '—' } : card(Math.abs(totals.remaining), totals.countedCurrency)), valueTestId: 'billing-plan-remaining', loading: settingsPending },
        ]} />
        {overCount > 0 && (
          <p data-testid="billing-plan-over-count" className="mt-2 text-control text-muted-foreground">
            {t('billingPlan.overCount', { count: overCount, defaultValue_one: '{{count}} line is over the day limit', defaultValue_other: '{{count}} lines are over the day limit' })}
          </p>
        )}
        {totals.otherCurrencies.map((o) => (
          <p key={o.currency} data-testid="billing-plan-other-currency" className="mt-2 text-control text-muted-foreground">
            {t('billingPlan.otherCurrency', { defaultValue: '{{amount}} picked in {{currency}}, not counted toward the target.', amount: formatCurrency(o.total, o.currency), currency: o.currency })}
          </p>
        ))}
      </section>

      <div className="mb-4 max-w-sm">
        <Combobox searchSurface="project-picker" module="billing"
          label={t('billingPlan.filterProject', 'Project')}
          value={projectId}
          selectedOption={projectOptions.find((o) => o.value === projectId) ?? null}
          onChange={(v) => setProject(v)}
          loadOptions={() => Promise.resolve(projectOptions)}
          placeholder={t('billingPlan.allProjects', 'All projects')}
          noun={t('billingPlan.projectNoun', 'project')}
          clearable
          onClear={() => setProject(null)}
        />
      </div>

      {planHold.pending && <ListState variant="loading" shape="cards" rows={3} section={t('billingPlan.title', 'Billing plan')} holdClass="min-h-28" />}
      {planHold.failed && <ListState variant="error" section={t('billingPlan.title', 'Billing plan')} holdClass="min-h-28" retrying={planHold.retrying || query.isFetching} onRetry={() => { void query.refetch(); }} />}
      {query.isSuccess && rows.length === 0 && (!managementViewsEnabled || (unacceptedQuery.isSuccess && unacceptedRows.length === 0)) && (
        <ListState variant="empty" title={t('billingPlan.empty', 'No candidates to show')} sub={t('billingPlan.emptySub', 'Work appears here once it is accepted and not yet claimed.')} />
      )}
      {query.isSuccess && query.data.truncated && (
        <p role="status" data-testid="billing-plan-truncated" className="mb-3 text-control text-muted-foreground">
          {t('billingPlan.truncated', { defaultValue: 'Showing the {{count}} largest. Filter by project to see the rest.', count: PLAN_LIMIT })}
        </p>
      )}
      {query.isSuccess && groups.length > 0 && (
        <section aria-labelledby="billing-plan-accepted-title" data-testid="billing-plan-accepted-group">
          <h2 id="billing-plan-accepted-title" className="mb-3 text-[16px] font-semibold">{t('billingPlan.acceptedTitle', 'Progress accepted by the client, not yet claimed')}</h2>
          {groups.map((g) => {
        const keys = allGroups.find((group) => group.projectId === g.projectId)?.candidates.map((c) => c.key) ?? [];
        const allPicked = keys.every((k) => picked.has(k));
        return (
          <section key={g.projectId} aria-label={g.projectName} data-testid="billing-plan-group" className="mb-6">
            <h2 className="mb-1 flex items-baseline justify-between gap-2 text-[14px] font-semibold">
              <span className="truncate">{g.projectName}</span>
              <Button variant="ghost" size="sm" onClick={() => setMany(keys, !allPicked)}>
                {allPicked ? t('billingPlan.unpickProject', 'Clear project') : t('billingPlan.pickProject', 'Pick all')}
              </Button>
            </h2>
            <ul>{g.candidates.map((c) => <LineRow key={c.key} c={c} picked={picked.has(c.key)} onToggle={() => toggle(c.key)} limit={limit} alertOn={alertOn} />)}</ul>
          </section>
        );
          })}
          <PaginationFooter total={ordered.length} shown={pageRows.length}
            pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: (size) => { setPageSize(size); setPage(1); } }} />
        </section>
      )}
      {managementViewsEnabled && <section aria-labelledby="billing-plan-unaccepted-title" data-testid="billing-plan-unaccepted-group" className="mt-5">
        <h2 id="billing-plan-unaccepted-title" className="mb-3 text-[16px] font-semibold">{t('billingPlan.unacceptedTitle', 'Progress not yet accepted by the client')}</h2>
        {unacceptedHold.pending && <ListState variant="loading" shape="rows" rows={2} section={t('billingPlan.unacceptedTitle', 'Progress not yet accepted by the client')} holdClass="min-h-[120px]" />}
        {unacceptedHold.failed && <ListState variant="error" section={t('billingPlan.unacceptedTitle', 'Progress not yet accepted by the client')} holdClass="min-h-[120px]" retrying={unacceptedHold.retrying || unacceptedQuery.isFetching} onRetry={() => { void unacceptedQuery.refetch(); }} />}
        {unacceptedQuery.isSuccess && unacceptedQuery.data.truncated && (
          <p role="status" data-testid="billing-plan-unaccepted-truncated" className="mb-3 text-control text-muted-foreground">
            {t('billingPlan.unacceptedTruncated', { defaultValue: 'Showing the {{count}} largest quantities. Filter by project to see the rest.', count: PLAN_LIMIT })}
          </p>
        )}
        {unacceptedQuery.isSuccess && unacceptedGroups.length === 0 && rows.length > 0 && <p className="text-control text-muted-foreground">{t('billingPlan.unacceptedEmpty', 'No progress is waiting for client acceptance.')}</p>}
        {unacceptedQuery.isSuccess && unacceptedGroups.map((group) => (
          <section key={group.projectId} aria-label={group.projectName} className="mb-5">
            <h3 className="mb-1 truncate text-[14px] font-semibold">{group.projectName}</h3>
            <ul>
              {group.rows.map((candidate) => {
                const item = [candidate.itemCode, candidate.description].filter(Boolean).join(' · ') || t('billingPlan.progressItem', 'Progress item');
                return (
                  <li key={candidate.boqItemId} className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-control">
                    <Link to={`/projects/${candidate.projectId}`} className="min-w-0 flex-1 truncate font-medium text-primary-text hover:underline">{item}</Link>
                    <span className="tabular-nums text-muted-foreground">{t('billingPlan.unacceptedQuantity', { defaultValue: '{{quantity}} {{unit}} measured', quantity: formatQuantity(candidate.quantity, getNumberLocale()), unit: candidate.unit ?? '' })}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {unacceptedQuery.isSuccess && unacceptedRows.length > 0 && <PaginationFooter total={unacceptedRows.length} shown={unacceptedPageRows.length}
          pagination={{ page: unacceptedPage, pageSize: unacceptedPageSize, onPageChange: setUnacceptedPage, onPageSizeChange: (size) => { setUnacceptedPageSize(size); setUnacceptedPage(1); } }} />}
      </section>}
      {editing && settings && month && (
        <BillingPlanSettingsModal settings={settings} month={month} onClose={() => setEditing(false)} />
      )}
      </div>
    </ListPage>
  );
};

export default BillingPlan;
