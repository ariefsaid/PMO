import React, { useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { Link } from 'react-router';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { ListState } from '@/src/components/blocks/ListState';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { Tabs } from '@/src/components/blocks/Tabs';
import { TwoLineCell } from '@/src/components/blocks/TwoLineCell';
import { Drawer } from '@/src/components/templates/Drawer';
import { DataTable, SearchMini, type Column } from '@/src/components/templates/table';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { usePermission } from '@/src/auth/usePermission';
import { ExportAllButton } from '@/src/components/export';
import { useLeftOut } from '@/src/hooks/useDailyProfit';
import type { LeftOutList } from '@/src/lib/dailyProfit/contract';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { useMayMoveMachineHome } from '@/pages/equipment/HomeProjectSection';
import { useMaySetMachineCost } from '@/pages/equipment/MonthlyCostSection';
import { useMaySetPersonHome } from '@/pages/people/HomeProjectSection';
import { leftOutText } from './ProfitSummaryPanel';
import { periodName } from './dailyProfitWords';

type Kind = 'people' | 'machines';
interface Row { id: string; name: string; code: string; reason: string; records: number }

interface Rights { rate: boolean; personHome: boolean; machineCost: boolean; machineHome: boolean }

/**
 * Where the fault is repaired: a rate on the labour cost page, a cost or a home project on the record itself. A reader who may not
 * save the repair gets the row without an action. Each right is the rule of the page that saves it.
 */
function repair(t: TFunction, kind: Kind, row: Row, may: Rights): { label: string; to: string } | null {
  if (kind === 'people') {
    if (row.reason.startsWith('no_rate') && may.rate) return { label: t('leftOut.setRate'), to: '/administration/labour-cost' };
    if (row.reason === 'no_rate') return null;
    return may.personHome ? { label: t('leftOut.setHome'), to: `/people/${row.id}` } : null;
  }
  const to = `/equipment/assets/${row.id}`;
  if (row.reason.startsWith('no_cost') && may.machineCost) return { label: t('leftOut.setCost'), to };
  if (row.reason === 'no_cost') return null;
  return may.machineHome ? { label: t('leftOut.setHome'), to } : null;
}

const Rows: React.FC<{ t: TFunction; kind: Kind; rows: readonly Row[]; may: Rights }> = ({ t, kind, rows, may }) => {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const needle = typed.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) => (!reason || r.reason === reason) && (!needle || `${r.name} ${r.code}`.toLowerCase().includes(needle))), [rows, reason, needle]);
  const reasons = useMemo(() => [...new Set(rows.map((r) => r.reason))], [rows]);
  const columns = useMemo<Column<Row>[]>(() => [
    { key: 'name', header: t(kind === 'people' ? 'leftOut.columns.person' : 'leftOut.columns.machine'), kind: 'primary', cell: (r) => <TwoLineCell title={r.name} subtitle={r.code} />, sortValue: (r) => r.name },
    { key: 'reason', header: t('leftOut.columns.reason'), cell: (r) => t(`leftOut.reason.${r.reason}`), sortValue: (r) => t(`leftOut.reason.${r.reason}`) },
    { key: 'records', header: t('leftOut.columns.records'), cell: (r) => (r.records > 0 ? t('leftOut.records', { count: r.records }) : <span className="text-muted-foreground">{t('leftOut.none')}</span>), sortValue: (r) => r.records },
    { key: 'action', header: t('leftOut.columns.action'), sortable: false, cell: (r) => { const fix = repair(t, kind, r, may); return fix ? <Link to={fix.to} aria-label={`${fix.label}: ${r.name}`} className={buttonClasses('outline', 'sm')}>{fix.label}</Link> : null; } },
  ], [t, kind, may]);
  // The file holds the rows that the reader sees, with the reason in words and no amount.
  const fileColumns = useMemo<Column<Row>[]>(() => [
    { key: 'name', header: t(kind === 'people' ? 'leftOut.columns.person' : 'leftOut.columns.machine'), exportType: 'text', cell: () => null, exportValue: (r) => r.name },
    { key: 'code', header: t('leftOut.columns.code'), exportType: 'text', cell: () => null, exportValue: (r) => r.code },
    { key: 'reason', header: t('leftOut.columns.reason'), exportType: 'text', cell: () => null, exportValue: (r) => t(`leftOut.reason.${r.reason}`) },
    { key: 'records', header: t('leftOut.columns.records'), exportType: 'number', cell: () => null, exportValue: (r) => r.records },
  ], [t, kind]);
  const [failure, setFailure] = useState<{ message: string; retry: () => void } | null>(null);
  if (rows.length === 0) return <ListState variant="empty" icon="circle-check" title={t('leftOut.empty')} />;
  return (
    <div className="rounded-card border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <SelectField compact inline hideLabel wrapperClassName="min-w-0 max-w-full" className="max-w-full" label={t('leftOut.view')} value={reason} onChange={setReason}
          options={[{ value: '', label: t('leftOut.all', { count: rows.length }) }, ...reasons.map((key) => ({ value: key, label: `${t(`leftOut.reason.${key}`)} ${rows.filter((r) => r.reason === key).length}` }))]} />
        <ExportAllButton<Row>
          fetchRows={async () => shown}
          columns={fileColumns}
          hasRows={shown.length > 0}
          entity={t(kind === 'people' ? 'leftOut.exportPeople' : 'leftOut.exportMachines')}
          label={t('leftOut.export')}
          busyLabel={t('page.exportBusy')}
          onFailure={setFailure}
          describeError={() => t('leftOut.exportFailed')}
          doneMessage={t('leftOut.exportDone')}
          className="ms-auto"
        />
        <SearchMini type="search" containerClassName="w-60 max-w-full" aria-label={t('leftOut.search')} placeholder={t('leftOut.search')} value={typed} onChange={(event) => setTyped(event.target.value)} />
      </div>
      {failure && <div className="px-3 pb-2"><ReasonLine>{failure.message} <button type="button" className="text-primary-text hover:underline" onClick={failure.retry}>{t('page.exportAgain')}</button></ReasonLine></div>}
      {shown.length === 0 ? <ListState variant="empty" icon="search" title={t('leftOut.noMatch')} /> : <DataTable tableId={`daily-profit-left-out-${kind}`} embedded cardBelow={640} rows={shown} rowKey={(r) => r.id} columns={columns} accessibleName={t('leftOut.title')} />}
      <PaginationFooter total={rows.length} shown={shown.length} pagination={{ page: 1, pageSize: rows.length, onPageChange: () => {}, fixedSize: true, rangeLabel: () => t(kind === 'people' ? 'leftOut.footPeople' : 'leftOut.footMachines', { shown: shown.length, count: rows.length }) }} />
    </div>
  );
};

/**
 * People and machines that no day counts (REQ-11). The server decides what a reader gets: all of it, the people without their rate
 * faults (the HR Officer), or the counts only (a Project Manager).
 */
export const LeftOutDrawer: React.FC<{ t: TFunction; from: string; to: string; onClose: () => void }> = ({ t, from, to, onClose }) => {
  const read = useLeftOut(from, to, true);
  const mayRate = usePermission()('manage', 'labourCost');
  const mayPersonHome = useMaySetPersonHome();
  const mayMachineCost = useMaySetMachineCost();
  const mayMachineHome = useMayMoveMachineHome();
  const may = useMemo<Rights>(() => ({ rate: mayRate, personHome: mayPersonHome, machineCost: mayMachineCost, machineHome: mayMachineHome }), [mayRate, mayPersonHome, mayMachineCost, mayMachineHome]);
  const list: LeftOutList | undefined = read.isError ? undefined : read.data;
  const [picked, setPicked] = useState<Kind>('people');
  const kinds: Kind[] = list ? ([list.peopleListed && 'people', list.machinesListed && 'machines'].filter(Boolean) as Kind[]) : [];
  const kind = kinds.includes(picked) ? picked : kinds[0];
  const count = (k: Kind) => (list ? (k === 'people' ? list.people.length : list.machines.length) : 0);
  return (
    <Drawer open width="wide" onClose={onClose} title={t('leftOut.title')} subtitle={t('leftOut.intro', { period: periodName(from, to) })}>
      {read.isPending ? <ListState variant="loading" rows={5} />
        : !list ? <ListState variant="error" title={t('leftOut.readFailed')} retryLabel={t('state.retry')} onRetry={() => void read.refetch()} retrying={read.isFetching} />
          : !kind ? (
            <div className="space-y-2"><p className="text-base font-semibold">{leftOutText(t, list.peopleCount, list.machineCount)}</p><ReasonLine>{t('leftOut.countsOnly')}</ReasonLine></div>
          ) : (
            <div className="space-y-4">
              <Tabs kind="view" controlsPanel idBase="left-out" ariaLabel={t('leftOut.title')} value={kind} onChange={setPicked}
                items={kinds.map((k) => ({ value: k, label: t(`leftOut.${k}`), count: count(k) }))} />
              <div role="tabpanel" id={tabPanelId('left-out', kind)} aria-labelledby={tabId('left-out', kind)} className="space-y-3">
                <Rows key={kind} t={t} kind={kind} may={may} rows={kind === 'people' ? list.people : list.machines} />
                {kind === 'people' && !list.machinesListed && <ReasonLine>{t('leftOut.ratesHidden')}</ReasonLine>}
                {kind === 'people' && <ReasonLine>{t('leftOut.vendorNote')}</ReasonLine>}
                {kind === 'machines' && !list.peopleListed && list.peopleCount > 0 && <ReasonLine>{t('notice.people', { count: list.peopleCount })}. {t('leftOut.countsOnly')}</ReasonLine>}
              </div>
            </div>
          )}
    </Drawer>
  );
};
