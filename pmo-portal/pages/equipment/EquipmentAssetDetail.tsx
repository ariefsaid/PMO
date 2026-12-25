import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/src/components/blocks/Switch';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordDateActivity } from '@/src/components/blocks/ActivityPanel';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import {
  useEndCosting, useEquipmentAllocations, useEquipmentAssetPages, useEquipmentCosting, useEquipmentUsage, useEquipmentUsageTotals,
} from '@/src/hooks/useEquipment';
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis } from 'recharts';
import { chartTheme } from '@/src/components/blocks/figures';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import type { EquipmentAllocationRow, EquipmentCostingRow } from '@/src/lib/db/equipment';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, formatDay, formatNumberMax2, formatMonthYear } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { EquipmentRentalTerms } from './EquipmentRentalTerms';
import { ExpiryDocumentsCard } from './ExpiryDocumentsCard';
import { VendorResponsePanel } from './VendorResponsePanel';
import { EquipmentCostingForm } from './EquipmentCostingForm';
import { basisLabel, driverLabel, unitLabel } from './equipmentLabels';
import { clientPassLabel, clientPassVariant } from './clientPass';
import { fromIso, monthStart } from './equipmentWeek';

import { BreakdownQuantity, ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { DataTable, type Column } from '@/src/components/templates/table';
type T = ReturnType<typeof useTranslation>['t'];
const rangeFor = (today: string) => ({ from: monthStart(today, -11), to: today });
/** NFR-EQU-005: static status keys so the catalogue gate sees every label; stored statuses are capitalised. */
const usageStatusLabel = (t: T, status: string): string => {
  switch (status) {
    case 'Draft': return t('equipment:status.draft', 'Draft');
    case 'Submitted': return t('equipment:status.submitted', 'Submitted');
    case 'Approved': return t('equipment:status.approved', 'Approved');
    case 'Rejected': return t('equipment:status.rejected', 'Returned');
    default: return status;
  }
};

/** FR-EQU-044: every allocated amount exposes its inputs so it can be recomputed by hand. The server withholds what a role may not see. */
const Calculation: React.FC<{ r: EquipmentAllocationRow; t: T; money: (n: number) => string }> = ({ r, t, money }) => {
  const unit = unitLabel(t, r.unit);
  const rows: Array<[string, React.ReactNode]> = [];
  if (r.basis === 'hire_rate') {
    rows.push([t('equipment:calc.work', 'Work'), t('equipment:calc.workLine', 'Work {{units}} {{unit}} at {{rate}} per {{perUnit}}', { units: r.work_units == null ? '—' : formatNumberMax2(Number(r.work_units)), unit, rate: r.work_rate == null ? '—' : money(Number(r.work_rate)), perUnit: unit })]);
    if (r.standby_rate != null) rows.push([t('equipment:calc.standby', 'Standby'), t('equipment:calc.standbyLine', 'Standby {{units}} {{unit}} at {{rate}} per {{perUnit}}', { units: r.standby_units == null ? '—' : formatNumberMax2(Number(r.standby_units)), unit, rate: money(Number(r.standby_rate)), perUnit: unit })]);
  } else {
    if (r.pool != null) rows.push([t('equipment:calc.pool', 'Pool'), t('equipment:calc.poolLine', 'Pool {{amount}}', { amount: money(Number(r.pool)) }) + (r.line_count ? ` · ${t('equipment:calc.lines', 'Ledger lines: {{count}}', { count: r.line_count })}` : '')]);
    rows.push([t('equipment:calc.driver', 'Driver'), t('equipment:calc.driverLine', 'Shared by {{driver}}', { driver: driverLabel(t, r.driver) })]);
    if (r.driver_value != null) rows.push([t('equipment:calc.share', 'Share'),
      `${t('equipment:calc.driverOf', '{{value}} of {{total}}', { value: formatNumberMax2(Number(r.driver_value)), total: r.driver_total != null ? formatNumberMax2(Number(r.driver_total)) : '—' })}${r.share != null ? ` · ${formatNumberMax2(Number(r.share) * 100)}%` : ''}`]);
  }
  rows.push([t('equipment:calc.version', 'Setting'), t('equipment:calc.versionLine', 'Version {{version}}', { version: r.version }) + ` · ${t('equipment:calc.entries', 'Entries: {{count}}', { count: r.entry_count })}`]);
  return (
    <div role="group" aria-label={t('equipment:calc.label', 'Calculation')} className="grid gap-1 py-2 text-sm sm:grid-cols-[8rem_1fr]">
      {rows.map(([k, v]) => <React.Fragment key={k}><span className="text-muted-foreground">{k}</span><span className="tabular-nums">{v}</span></React.Fragment>)}
    </div>
  );
};

const AllocationsCard: React.FC<{ assetId: string; today: string; projectName: (id: string) => string; money: (n: number, projectId: string | null) => string }> = ({ assetId, today, projectName, money }) => {
  const { t } = useTranslation();
  const q = useEquipmentAllocations({ assetId, ...rangeFor(today) });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const rowId = (r: EquipmentAllocationRow) => `${r.month}|${r.project_id ?? 'pool'}|${r.basis}|${r.status}`;
  const rows = q.data?.rows ?? [];
  const columns: Column<EquipmentAllocationRow>[] = [
    { key: 'month', header: t('equipment:allocations.month', 'Month'), kind: 'text', minSize: 120, rowHeader: true, cell: (r) => formatMonthYear(fromIso(r.month)) },
    { key: 'project', header: t('equipment:allocations.project', 'Project'), maxSize: 200,
      cell: (r) => r.project_id ? projectName(r.project_id) : <span className="text-warning-foreground">{r.status === 'unallocated' ? t('equipment:allocations.unallocated', 'Unallocated: no approved usage this month') : '—'}</span> },
    { key: 'basis', header: t('equipment:allocations.basis', 'Basis'), cell: (r) => r.status === 'usage_only' ? <span className="text-muted-foreground">{t('equipment:allocations.usageOnly', 'Usage recorded; no costing set')}</span> : basisLabel(t, r.basis) },
    { key: 'units', header: t('equipment:allocations.units', 'Used'), align: 'num',
      cell: (r) => {
        const used = Number(r.work_units ?? r.driver_value ?? 0) + Number(r.standby_units ?? 0);
        return r.project_id && used > 0 ? <span className="whitespace-nowrap tabular-nums">{formatNumberMax2(used)} {r.basis === 'actual_cost' ? driverLabel(t, r.driver) : unitLabel(t, r.unit)}</span> : '—';
      } },
    { key: 'amount', header: t('equipment:allocations.amount', 'Amount'), align: 'num',
      cell: (r) => r.amount == null ? <span className="text-muted-foreground">—</span> : <span className="tabular-nums">{money(Number(r.amount), r.project_id)}</span> },
    { key: 'why', kind: 'actions', sortable: false, align: 'num', size: 56, minSize: 56, maxSize: 56, header: <span className="sr-only">{t('equipment:allocations.how', 'Calculation')}</span>,
      cell: (r) => r.status === 'usage_only' ? null : (
        <Button variant="ghost" size="sm" aria-expanded={open.has(rowId(r))}
          aria-label={t('equipment:allocations.howLabel', 'Show how this was calculated for {{month}}', { month: formatMonthYear(fromIso(r.month)) })}
          onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(rowId(r))) n.delete(rowId(r)); else n.add(rowId(r)); return n; })}>
          <Icon name="info" />
        </Button>) },
  ];
  return (
    <RecordSection title={t('equipment:allocations.title', 'Allocations')} subline={t('equipment:recordFrame.allocations', 'Usage and costs assigned to projects.')} flush={!q.isPending && !q.isError && Boolean(q.data) && rows.length > 0}>
        {q.isPending && <ListState variant="loading" rows={3} />}
        {!q.isPending && (q.isError || !q.data) && <ListState variant="error" title={t('equipment:allocations.error', 'Allocations could not be loaded.')}
          sub={t('equipment:allocations.errorSub', 'No figure is shown rather than a wrong one. Try again.')} onRetry={() => void q.refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} />}
        {!q.isPending && !q.isError && q.data && (
          <>
            {q.data.truncated && <p role="status" className="mb-2 px-[var(--panel-inset)] text-sm text-muted-foreground">{t('equipment:allocations.truncated', 'Showing the first rows only. Narrow the range to see the rest.')}</p>}
            {rows.length === 0
              ? <p className="text-muted-foreground">{t('equipment:allocations.empty', 'No usage or costing in the last 12 months')}</p>
              : <DataTable<EquipmentAllocationRow> embedded rows={rows} columns={columns} rowKey={rowId} tableId="equipment-allocations"
                accessibleName={t('equipment:allocations.title', 'Allocations')} />}
            {rows.filter((r) => open.has(rowId(r))).map((r) => (
              <div key={rowId(r)} className="border-t border-border px-[var(--panel-inset)] pb-3 pt-2">
                <p className="text-sm font-medium text-muted-foreground">{formatMonthYear(fromIso(r.month))}{r.project_id ? ` · ${projectName(r.project_id)}` : ''}</p>
                <Calculation r={r} t={t} money={(n) => money(n, r.project_id)} />
              </div>))}
          </>
        )}
    </RecordSection>
  );
};

const CostingCard: React.FC<{ asset: { id: string; name: string; default_unit: string }; assetRow: Parameters<typeof EquipmentCostingForm>[0]['asset']; projectName: (id: string) => string; money: (n: number, projectId: string | null) => string }> = ({ asset, assetRow, projectName, money }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { realRole, effectiveRole } = useEffectiveRole();
  const [history, setHistory] = useState(false);
  const [changing, setChanging] = useState(false);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const orgToday = useOrgToday();
  const q = useEquipmentCosting(history);
  const end = useEndCosting();
  const mine = useMemo(() => (q.data ?? []).filter((s) => s.asset_id === asset.id), [q.data, asset.id]);
  const current = mine.find((s) => s.is_current && !s.voided);
  const settingLine = (s: EquipmentCostingRow) => {
    const bits: string[] = [];
    if (s.basis === 'hire_rate') {
      bits.push(t('equipment:costing.workRateLine', 'Work: {{rate}} per {{unit}}', { rate: s.work_rate == null ? '—' : money(Number(s.work_rate), null), unit: unitLabel(t, s.rate_unit, 1) }));
      if (s.standby_rate != null) bits.push(t('equipment:costing.standbyRateLine', 'Standby: {{rate}} per {{unit}}', { rate: money(Number(s.standby_rate), null), unit: unitLabel(t, s.rate_unit, 1) }));
    }
    if (s.basis === 'actual_cost') {
      bits.push(t('equipment:costing.sharedBy', 'Shared by {{driver}}', { driver: driverLabel(t, s.driver) }));
      for (const m of [s.match_account, s.match_account_group, s.match_cost_center, s.match_party]) if (m) bits.push(m);
      if (s.count_standby) bits.push(t('equipment:costing.standbyCounts', 'standby counts'));
    }
    return bits.join(' · ');
  };
  const columns: Column<EquipmentCostingRow>[] = [
    { key: 'from', header: t('equipment:costing.effectiveFrom', 'Effective from'), kind: 'primary', rowHeader: true, cell: (s) => formatDay(s.effective_from) },
    { key: 'to', header: t('equipment:costing.effectiveTo', 'Effective to'), cell: (s) => s.effective_to ? formatDay(s.effective_to) : null },
    { key: 'basis', header: t('equipment:costing.basis', 'Costing basis'), cell: (s) => basisLabel(t, s.basis) },
    { key: 'detail', header: t('equipment:costing.detail', 'Detail'), cell: (s) => settingLine(s) || null },
    { key: 'version', header: t('equipment:costing.version', 'Version'), align: 'num', cell: (s) => s.version },
    { key: 'state', header: t('equipment:costing.state', 'State'),
      cell: (s) => s.voided ? <StatusPill variant="lost">{t('equipment:costing.voided', 'Voided')}</StatusPill> : s.is_current ? <StatusPill variant="won">{t('equipment:costing.current', 'Current')}</StatusPill> : <StatusPill variant="superseded">{t('equipment:costing.past', 'Past')}</StatusPill> },
  ];
  const doEnd = async () => {
    if (!current) return;
    setProblem(null);
    try {
      await end.mutateAsync({ settingKey: current.setting_key, effectiveTo: orgToday, expectedVersion: current.version });
      toast(t('equipment:costing.ended', 'Costing ended'), undefined, 'success');
    } catch (err) { const c = classifyMutationError(err); setProblem(joinSentences(c.headline, c.detail)); }
    setEnding(false);
  };
  return (
    <RecordSection title={t('equipment:costing.title', 'Costing')} subline={t('equipment:recordFrame.costing', 'Current costing and its history.')} actions={<CanWrite entity="equipmentCosting" action="manage" ctx={{ record: { viewOnly: realRole !== effectiveRole } }}>
        <span className="flex gap-2">
          {current && current.basis !== 'none' && <Button variant="outline" size="sm" onClick={() => setEnding(true)}>{t('equipment:costing.end', 'End costing')}</Button>}
          <Button variant="outline" size="sm" onClick={() => setChanging(true)}>{t('equipment:costing.change', 'Change costing')}</Button>
        </span>
      </CanWrite>}>
        {q.isPending && <ListState variant="loading" rows={2} />}
        {!q.isPending && (q.isError || !q.data) && <ListState variant="error" title={t('equipment:costing.error', 'The costing setting could not be loaded.')}
          sub={t('equipment:costing.errorSub', 'Try again.')} onRetry={() => void q.refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} />}
        {!q.isPending && !q.isError && q.data && (
          <>
            {problem && <p role="alert" className="mb-2 text-sm text-destructive-text">{problem}</p>}
            {current
              ? <div className="space-y-1">
                <p className="text-sm font-semibold">{basisLabel(t, current.basis)}</p>
                <p className="text-sm text-muted-foreground">{settingLine(current)}</p>
                <p className="text-sm text-muted-foreground">{t('equipment:costing.since', 'From {{date}} · version {{version}}', { date: formatDay(current.effective_from), version: current.version })}</p>
              </div>
              : <p className="text-sm text-muted-foreground">{t('equipment:costing.none', 'No costing set. Usage is recorded and totalled per project, with no amount.')}</p>}
            {mine.length > 0 && <div className="mt-3 flex items-center gap-2 text-sm">
              <Switch checked={history} onChange={setHistory} label={t('equipment:costing.showHistory', 'Show history')} />
              <span aria-hidden="true">{t('equipment:costing.showHistory', 'Show history')}</span>
            </div>}
            {history && <div className="mt-2"><DataTable<EquipmentCostingRow> embedded rows={mine} columns={columns} rowKey={(s) => s.id} tableId="equipment-costing-history"
              accessibleName={t('equipment:costing.historyLabel', 'Costing history')} state={mine.length === 0 ? 'empty' : undefined}
              emptyTitle={t('equipment:costing.historyEmpty', 'No costing history')} /></div>}
          </>
        )}
      {changing && <EquipmentCostingForm asset={assetRow} current={current} projectName={projectName} money={money} onClose={() => setChanging(false)} />}
      <ConfirmDialog open={ending} tone="destructive" title={t('equipment:costing.endTitle', 'End this costing?')}
        description={t('equipment:costing.endBody', 'From today the asset has no costing. Earlier months keep their amounts.')}
        confirmLabel={t('equipment:costing.end', 'End costing')} onCancel={() => setEnding(false)} onConfirm={() => void doEnd()} />
    </RecordSection>
  );
};

const UsageCard: React.FC<{ assetId: string; today: string; projectName: (id: string) => string }> = ({ assetId, today, projectName }) => {
  const { t } = useTranslation();
  const q = useEquipmentUsageTotals({ assetId, ...rangeFor(today) });
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  // The visible records fill the lines under a month: read them when the breakdown opens, not with the card (#3757).
  const [recordsWanted, setRecordsWanted] = useState(false);
  const records = useEquipmentUsage({ assetId, ...rangeFor(today) }, { enabled: recordsWanted });
  // Work units per month: a trend, drawn once there are three months and one unit to add up.
  const perMonth = useMemo(() => {
    const byMonth = new Map<string, number | null>();
    for (const row of rows) {
      const previous = byMonth.get(row.month);
      byMonth.set(row.month, row.work_units == null || previous === null ? null : (previous ?? 0) + Number(row.work_units));
    }
    return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, units]) => ({ month: formatMonthYear(fromIso(month)), units: units == null ? null : Math.round(units * 100) / 100 }));
  }, [rows]);
  const oneUnit = new Set(rows.map((row) => row.unit)).size === 1;
  return (
    <RecordSection title={t('equipment:usage.cardTitle', 'Usage')} subline={t('equipment:recordFrame.usage', 'Work and usage recorded by month.')} flush={!q.isPending && !q.isError && Boolean(q.data) && rows.length > 0}>
        {!q.isPending && !q.isError && perMonth.length >= 3 && oneUnit && perMonth.every((month) => month.units != null) && (
          <div role="img" aria-label={t('equipment:usage.chartLabel', 'Work per month, {{unit}}', { unit: unitLabel(t, rows[0].unit) })} className="mb-3 h-36 px-[var(--panel-inset)]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={perMonth} margin={{ top: 16, right: 4, left: 4, bottom: 0 }}>
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: chartTheme.axis, fontSize: 12 }} />
                <Bar dataKey="units" fill={chartTheme.series.primary} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  <LabelList dataKey="units" position="top" fill={chartTheme.axis} fontSize={12} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        {q.isPending && <ListState variant="loading" rows={3} />}
        {!q.isPending && (q.isError || !q.data) && <ListState variant="error" title={t('equipment:usage.totalsError', 'Usage totals could not be loaded.')}
          sub={t('equipment:usage.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} />}
        {/* Nothing yet is one line, not an empty table frame. */}
        {!q.isPending && !q.isError && q.data && rows.length === 0 && <p className="text-muted-foreground">{t('equipment:usage.totalsEmpty', 'No usage in the last 12 months')}</p>}
        {!q.isPending && !q.isError && q.data?.truncated && <p role="status" className="px-[var(--panel-inset)] text-sm">{t('equipment:usage.partialTotals', 'Only some monthly totals are shown.')}</p>}
        {!q.isPending && !q.isError && q.data && rows.length > 0 && <ExpandableBreakdown onOpen={() => setRecordsWanted(true)}
          title={t('equipment:usage.byMonth', 'Usage by month')} itemLabel={t('equipment:allocations.project', 'Project')}
          categoryQuantity={<BreakdownQuantity complete={!q.data.truncated} rows={rows.map((r) => ({ unit: r.unit ? unitLabel(t, r.unit) : '', value: r.work_units }))} />}
          quantityLabel={t('equipment:usage.kindWork', 'Work')} showAllLabel={t('equipment:usage.showAllRecords', 'Show all visible records')}
          items={rows.map((r) => ({
            key: `${r.project_id}|${r.month}|${r.unit}`,
            label: `${formatMonthYear(fromIso(r.month))} · ${projectName(r.project_id)}`,
            quantity: `${r.work_units == null ? '—' : formatNumberMax2(Number(r.work_units))} ${unitLabel(t, r.unit)}`,
            detail: <div className="space-y-1 text-sm">
              <p>{t('equipment:usage.kindStandby', 'Standby')}: {r.standby_units == null ? '—' : `${formatNumberMax2(Number(r.standby_units))} ${unitLabel(t, r.unit)}`}</p>
              <p>{t('equipment:usage.fuel', 'Fuel (litres)')}: {r.fuel_litres == null ? '—' : formatNumberMax2(Number(r.fuel_litres))} · {t('equipment:usage.trips', 'Trips')}: {r.trips == null ? '—' : r.trips} · {t('equipment:usage.waiting', 'Waiting approval')}: {r.submitted_count == null ? '—' : r.submitted_count}</p>
              <p>{records.isPending ? t('equipment:usage.loadingRecords', 'Loading visible records…') : records.isError ? t('equipment:usage.recordsError', 'Visible records could not be loaded.') : records.data?.truncated ? t('equipment:usage.partialRecords', 'Only some visible records are shown.') : t('equipment:usage.visibleRecords', 'Records visible to you; monthly totals may include other records.')}</p>
              {records.isError && <Button variant="outline" size="sm" onClick={() => void records.refetch()}>{t('equipment:usage.retry', 'Retry')}</Button>}
            </div>,
            lines: (records.data?.rows ?? []).filter((entry) => entry.project_id === r.project_id && entry.work_date.slice(0, 7) === r.month.slice(0, 7) && entry.unit === r.unit).map((entry) => ({ key: entry.id, content: `${formatDay(entry.work_date)} · ${entry.kind === 'work' ? t('equipment:usage.kindWork', 'Work') : t('equipment:usage.kindStandby', 'Standby')} · ${formatNumberMax2(Number(entry.quantity))} ${unitLabel(t, entry.unit)} · ${usageStatusLabel(t, entry.status)}` })),
          }))} />}

    </RecordSection>
  );
};

/** Equipment → asset detail: usage, the costing setting with history and preview, and the allocation table with its drill-down (FR-EQU-071). */
const EquipmentAssetDetail: React.FC = () => {
  const { t } = useTranslation();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { assetId } = useParams<{ assetId: string }>();
  const navigate = useNavigate();
  const may = usePermission();
  const assets = useEquipmentAssetPages();
  // Only names are shown: the picker's active-project rows (the same rows, fewer columns), not the full project list.
  const projects = useProjectPickerOptions();
  const today = useOrgToday();
  const assetRows = useMemo(() => assets.data?.pages.flatMap((page) => page.rows) ?? [], [assets.data]);
  const asset = assetRows.find((a) => a.id === assetId);
  const byId = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const projectName = (id: string) => { const p = byId.get(id); return p ? projectDisplayName(p) : '—'; };
  // A project row carries its own currency; an unallocated pool has none, so it reads in the organisation's currency —
  // a money figure never prints as a bare number.
  const orgCurrency = useOrgCurrency(may('view', 'equipmentCosting')); // money shows only in the two costing cards
  const headerUsage = useEquipmentUsageTotals({ assetId, ...rangeFor(today) });
  const latestUsageMonth = headerUsage.data?.rows.reduce((latest, row) => row.month > latest ? row.month : latest, '');
  const money = (amount: number, projectId: string | null) => {
    const currency = (projectId ? byId.get(projectId)?.currency : null) ?? orgCurrency;
    return formatCurrency(amount, currency);
  };

  // The trail: the shell's breadcrumb carries it on a desktop; on a phone this is the way back (map #3277 rule 9).
  const back = <BackBar phoneOnly label={t('equipment:assets.backToList', 'Back to assets')} onBack={() => navigate('/equipment/assets')} />;
  if (assets.isPending) return <>{back}<ListState variant="loading" rows={4} /></>;
  if (assets.isError || !assets.data) return <>{back}<ListState variant="error" title={t('equipment:assets.error', 'Equipment assets could not be loaded.')}
    sub={t('equipment:assets.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void assets.refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} /></>;
  // The register is paged: an asset past the loaded pages is NOT missing — say how many are loaded
  // and let the record be found with one more page.
  if (!asset && assets.hasNextPage) return (
    <div>
      {back}
      <ListState variant="partial" className="mb-3"
        title={t('projects:listPage.loadedMoreAvailable', { defaultValue: '{{count}} loaded, more available', count: assetRows.length })}
        sub={t('equipment:assets.onLaterPage', 'This machine may be on a later page.')}
        action={{ label: t('equipment:assets.loadMore', 'Load more'), onClick: () => void assets.fetchNextPage(), loading: assets.isFetchingNextPage }} />
      <Button variant="outline" onClick={() => navigate('/equipment/assets')}>{t('equipment:assets.backToList', 'Back to assets')}</Button>
    </div>
  );
  if (!asset) return <>{back}<ListState variant="empty" title={t('equipment:assets.notFound', 'This asset was not found')}
    sub={t('equipment:assets.notFoundSub', 'It may have been archived.')} action={{ label: t('equipment:assets.backToList', 'Back to assets'), onClick: () => navigate('/equipment/assets') }} /></>;
  const rented = asset.ownership === 'rented';
  return (
    <RecordShell
      headerCard
      sidePanel={<RecordDateActivity title={t('equipment:recordActivity.title')} description={t('equipment:recordActivity.description')} label={t('equipment:recordActivity.created')} date={formatDay(asset.created_at)} />}
      parentInBreadcrumb
      trail={[{ label: t('equipment:assets.title', 'Assets'), href: '/equipment/assets' }, { label: asset.name }]}
      back={{ label: t('equipment:assets.title', 'Assets'), onBack: () => navigate('/equipment/assets') }}
      items={[{ value: 'overview', label: t('equipment:assets.overview', 'Overview') }]} value="overview" onChange={() => undefined}
      ariaLabel={t('equipment:assets.sections', 'Asset sections')} idBase="equipment-asset"
      header={<RecordHeader holder={<RecordHolderLine />} primaryAction={<Link className={buttonClasses('primary')} to="/equipment/availability">{t('equipment:nav.availability', 'Availability')}</Link>} dockPrimaryOnMobile menuItems={[{ key: 'hours', testId: 'asset-hours-log', label: t('equipment:assets.hoursLog', 'Hours log for this machine'), onSelect: () => navigate(`/equipment?view=hours&asset=${encodeURIComponent(asset.id)}`) }]} panelInset clampNameOnMobile statusNoShrinkOnMobile icon={<Icon name="equipment" />} name={asset.name}
        status={<span className="flex items-center gap-2"><StatusPill variant="neutral">{rented ? t('equipment:assets.rented', 'Rented') : t('equipment:assets.owned', 'Owned')}</StatusPill><StatusPill variant={clientPassVariant(asset.client_pass_status)}>{clientPassLabel(t, asset.client_pass_status)}</StatusPill></span>}
        meta={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{asset.code}</span>
          {asset.external_ref && <span>{t('equipment:assets.refLine', 'ERP reference {{ref}}', { ref: asset.external_ref })}</span>}
          {asset.client_ref && <span>{t('equipment:assets.clientRefLine', 'Client reference {{ref}}', { ref: asset.client_ref })}</span>}
        </span>}
        stats={[
          { label: t('equipment:assets.unit', 'Default unit'), value: unitLabel(t, asset.default_unit) },
          headerUsage.isPending ? { label: t('equipment:assets.lastUsageMonth', 'Last recorded month'), value: null, state: 'loading' as const }
            : headerUsage.isError ? { label: t('equipment:assets.lastUsageMonth', 'Last recorded month'), value: null, state: 'failed' as const, onRetry: () => void headerUsage.refetch() }
              : latestUsageMonth ? { label: t('equipment:assets.lastUsageMonth', 'Last recorded month'), value: formatMonthYear(fromIso(latestUsageMonth)) }
                : { label: t('equipment:assets.lastUsageMonth', 'Last recorded month'), value: null, state: 'unknown' as const, caption: t('ui:recordHeader.unknown', 'Not yet known') },
          ...(asset.in_service_on ? [{ label: t('equipment:assets.inServiceSince', 'In service since'), value: formatDay(asset.in_service_on) }] : []),
        ]} />}>
      <RecordStack>
        <ExpiryDocumentsCard kind="equipment" subjectId={asset.id} />
        {may('manage', 'equipmentAvailability', { record: { viewOnly: realRole !== effectiveRole, ownership: asset.ownership } }) && <EquipmentRentalTerms key={asset.id} asset={asset} />}
        <VendorResponsePanel asset={asset} today={today} />
        <UsageCard assetId={asset.id} today={today} projectName={projectName} />
        {may('view', 'equipmentCosting') && <CostingCard asset={asset} assetRow={asset} projectName={projectName} money={money} />}
        {may('view', 'equipmentCosting') && <AllocationsCard assetId={asset.id} today={today} projectName={projectName} money={money} />}
      </RecordStack>
    </RecordShell>
  );
};
export default EquipmentAssetDetail;
