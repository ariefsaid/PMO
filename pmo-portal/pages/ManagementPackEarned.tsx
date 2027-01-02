import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useManagementPackEarned } from '@/src/hooks/useManagementPackEarned';
import { useNearOrIdle } from '@/src/hooks/useNearViewport';
import { projectEarnedBilled, type Figure } from '@/src/lib/earnedBilledProfit';
import { moneyUnits, type ExactMoney } from '@/src/lib/projectFinances';
import { EarnedBilledTable, type EbCell, type EbTableRow } from '@/src/components/finance/EarnedBilledTable';

/**
 * Management pack: earned and billed revenue with the gap and margin on each basis, per project (#2733, FR-EBR-021).
 * Earned, names, cost and billed come in one read (`management_pack_earned_billed`, #3356); cost and billed use the SAME
 * plan-versus-actual roll-up as the project tab (shared parsers and rollup), so the pack and the tab never disagree. Existing pack columns and totals are untouched.
 * Nothing renders while the organisation setting is off or the role may not read work-order money.
 */
const EarnedSection: React.FC = () => {
  const { t } = useTranslation('workOrderPva');
  const { on, read, rows } = useManagementPackEarned();

  if (!on) return null;
  const title = t('earnedBilled.packTitle', 'Earned and billed revenue by project');
  if (read.isPending || read.isError) {
    return (
      <Card className="min-w-0" data-testid="pack-earned">
        <CardHead level={2} className="text-base">{title}</CardHead>
        <CardPad className="pt-0">
          {read.isError
            ? <ListState variant="error" title={t('earnedBilled.loadError', 'Earned and billed revenue could not be loaded.')} retryLabel={t('profit.retry', 'Try again')} onRetry={() => { void read.refetch(); }} />
            : <ListState variant="loading" rows={3} />}
        </CardPad>
      </Card>
    );
  }
  if (rows.length === 0) return null;

  const money = (v: ExactMoney | null, currency: string) =>
    v === null ? t('profit.unknown', 'Unknown') : formatExactMoney(v, currency, getNumberLocale()) ?? t('profit.unknown', 'Unknown');
  const reasonText = (reason: Figure['reason']) => {
    switch (reason) {
      case 'restricted': return t('profit.restricted', 'Restricted');
      case 'not-available': return t('earnedBilled.notAvailable', 'Not available');
      case 'incomplete': return t('earnedBilled.incompleteWorkOrders', 'Incomplete: work orders without validated progress');
      case 'not-comparable': return t('profit.notComparable', 'Not comparable (other currency)');
      case 'cost-unknown': return t('profit.costUnknown', 'Cost unknown');
      default: return '';
    }
  };
  const cell = (f: Figure, currency: string, loss = false): EbCell => {
    if (f.amount === null) return { text: reasonText(f.reason), words: true };
    const units = moneyUnits(f.amount);
    return { words: false, text: loss && units !== null && units < 0n ? t('profit.loss', 'Loss of {{amount}}', { amount: money(f.amount.replace('-', ''), currency) }) : money(f.amount, currency) };
  };

  const columns = [
    { key: 'earned', label: t('earnedBilled.col.earned', 'Earned') },
    { key: 'billed', label: t('earnedBilled.col.billed', 'Billed') },
    { key: 'gap', label: t('earnedBilled.col.gap', 'Earned, not yet billed') },
    { key: 'marginEarned', label: t('earnedBilled.col.marginEarned', 'Margin on earned') },
    { key: 'marginBilled', label: t('earnedBilled.col.marginBilled', 'Margin on billed') },
  ];
  const labourCounts = Object.values(read.data.rollups).some((project) => !(project instanceof Error) && project.labour !== undefined && !project.labour.unknown && !project.rollup.restricted);
  const tableRows: EbTableRow[] = rows.map((r) => {
    const project = read.data.rollups[r.projectId];
    const label = read.data.names[r.projectId] ?? r.projectId;
    const testId = `pack-earned-row-${r.projectId}-${r.currency}`;
    if (!project || project instanceof Error) return { key: testId, testId, label, cells: columns.map(() => ({ text: t('earnedBilled.notAvailable', 'Not available'), words: true })) };
    const tot = projectEarnedBilled(project.rollup, r.currency, {
      earned: r.earned, unratedLines: r.unratedLines, workOrders: r.workOrders, withoutProgress: r.workOrdersWithoutProgress,
    });
    const restricted: Figure = { amount: null, reason: 'restricted' };
    const f = project.rollup.restricted ? { earned: restricted, billed: restricted, gap: restricted, marginEarned: restricted, marginBilled: restricted } : tot;
    return {
      key: testId, testId, label,
      cells: [cell(f.earned, r.currency), cell(f.billed, r.currency), cell(f.gap, r.currency), cell(f.marginEarned, r.currency, true), cell(f.marginBilled, r.currency, true)],
    };
  });

  return (
    <Card className="min-w-0" data-testid="pack-earned">
      <CardHead level={2} className="text-base">{title}</CardHead>
      <CardPad className="pt-0">
        <p className="mb-2 text-sm text-muted-foreground">{t('earnedBilled.packNote', 'Earned is validated daily progress to date; cost and billed are the project tab\'s figures, so they agree.')}</p>
        <EarnedBilledTable caption={title} firstColumn={t('earnedBilled.col.project', 'Project')} columns={columns} rows={tableRows} />
        {labourCounts && <p className="mt-2 text-sm text-muted-foreground" data-testid="labour-included">{t('labourIncluded.words', 'Cost includes labour, hours times rate.')}</p>}
      </CardPad>
    </Card>
  );
};

/** The section sits under the pack table, so its reads (the switch, the earned rows, the roll-ups) start when it comes near or once the browser is idle after the first screen. */
const ManagementPackEarned: React.FC = () => {
  const [ref, near] = useNearOrIdle();
  return near ? <EarnedSection /> : <div ref={ref} data-testid="pack-earned-pending" />;
};

export default ManagementPackEarned;
