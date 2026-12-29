import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { useTranslation } from 'react-i18next';
import { formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { useProjectIdleCost } from '@/src/hooks/useIdleCost';
import { totalIdleAmount } from '@/src/lib/db/idleCost';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { DataTable, type Column } from '@/src/components/templates/table';
import { ListState } from '@/src/components/blocks/ListState';

/**
 * Idle time of one work order by idle reason (#2673, FR-IHC-006): hours and cost of recorded idle time at the work
 * order's hourly cost. Rendered only when the read returns rows, so an organisation with either switch off sees nothing.
 * It is a lost-time view of cost already inside the direct cost, never added to it. Cost words only.
 */
type Props = { projectId: string | undefined; workOrderId: string; testId: string; scope?: { key: readonly unknown[]; read: (projectId: string) => Promise<import('@/src/lib/db/idleCost').IdleCostRow[]>; invalidate: (projectId: string) => Promise<unknown> } };
/** Loads only with a project and a signed-in session (the read is org-scoped); a bare render shows nothing. */
export const IdleCostBlock: React.FC<Props> = ({ projectId, ...rest }) => {
  const signedIn = useContext(AuthContext) !== undefined;
  return projectId && signedIn ? <IdleCostRows projectId={projectId} {...rest} /> : null;
};

const IdleCostRows: React.FC<Props & { projectId: string }> = ({ projectId, workOrderId, testId, scope }) => {
  const { t } = useTranslation('workOrderPva');
  const q = useProjectIdleCost(projectId, true, scope);
  if (q.isError) return <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => { if (scope) void scope.invalidate(projectId).then(() => q.refetch()); else void q.refetch(); }} />;
  const rows = (q.data ?? []).filter((r) => r.workOrderId === workOrderId);
  if (rows.length === 0) return null;
  const money = (v: string | null, cur: string) => (v === null ? t('idle.noRate', 'No rate') : formatTableMoney(v, cur) ?? v);
  const cur = rows[0].currency;
  const total = totalIdleAmount(rows);
  const hours = Number(sumDecimal(rows.map((r) => r.hours), 2));
  // The scope is people_and_equipment (1731) exactly when the read carries the split.
  const split = rows.some((r) => r.peopleAmount !== null || r.equipmentAmount !== null);
  const sum = (pick: (r: (typeof rows)[number]) => string | null) => {
    const v = rows.map(pick).filter((x): x is string => x !== null);
    return v.length === 0 ? null : sumDecimal(v, 2);
  };
  const title = t('idle.title', 'Idle time cost by reason');
  type TableRow = { kind: 'reason'; row: (typeof rows)[number] } | { kind: 'total' };
  const tableRows: TableRow[] = [...rows.map((row): TableRow => ({ kind: 'reason', row })), { kind: 'total' }];
  const columns: Column<TableRow>[] = [
    { key: 'reason', header: t('idle.reason', 'Reason'), rowHeader: true, cell: (r) => r.kind === 'total' ? t('idle.total', 'Total idle') : r.row.reasonLabel },
    { key: 'hours', header: t('idle.hours', 'Hours'), align: 'num', cell: (r) => formatNumberExact(r.kind === 'total' ? hours : Number(r.row.hours)) },
    ...(split ? [
      { key: 'people', header: t('idle.people', 'People'), align: 'num' as const, cell: (r: TableRow) => r.kind === 'total' ? money(sum((row) => row.peopleAmount), cur) : money(r.row.peopleAmount, r.row.currency) },
      { key: 'equipment', header: t('idle.equipment', 'Equipment'), align: 'num' as const, cell: (r: TableRow) => r.kind === 'total' ? money(sum((row) => row.equipmentAmount), cur) : money(r.row.equipmentAmount ?? '0.00', r.row.currency) },
    ] : []),
    { key: 'cost', header: t('idle.cost', 'Cost'), align: 'num', cell: (r) => r.kind === 'total' ? money(total, cur) : money(r.row.amount, r.row.currency) },
  ];
  return (
    <div className="mt-4 min-w-0" data-testid={testId}>
      <p className="py-1 font-semibold">{title}</p>
      <DataTable tableId="idle-cost-block" embedded compactRows sortable={false} cardValuesEnd accessibleName={title}
        rows={tableRows} columns={columns} rowKey={(r) => r.kind === 'total' ? 'total' : `reason:${r.row.reasonId}`}
        rowTestId={(r) => `${testId}-${r.kind === 'total' ? 'total' : r.row.reasonId}`} />
      <p className="py-1 text-sm text-muted-foreground">{split
        ? t('idle.noteFull', 'Shown apart: the people hours are already in labour cost and the standby money is already in equipment cost, so they are not added again. People are the crew present each day at the work order\'s average hourly cost.')
        : t('idle.note', 'Shown apart: this time was already paid, so it is part of the direct cost above and is not added again. Cost at the work order\'s average hourly cost.')}</p>
    </div>
  );
};
