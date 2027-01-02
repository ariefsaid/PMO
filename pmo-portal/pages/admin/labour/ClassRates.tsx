import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import type { Column } from '@/src/components/templates/table';
import type { ActionSpec } from '@/src/components/blocks/ListState';
import { useLabourCostMutations } from '@/src/hooks/useLabourCost';
import type { LabourRate } from '@/src/lib/db/labourCost';
import { formatDay } from '@/src/lib/format';
import { rateSubject, type LabourDrafts } from '../useLabourDrafts';
import { ArchiveRateDialog, EndRateDialog } from './rateDialogs';
import type { RateText } from './rateText';

/** The rates of a class or a role. One person's rates stand with that person. */
export const ClassRates: React.FC<{
  query: { data?: LabourRate[]; isError: boolean; refetch: () => unknown }; canManage: boolean; draft: LabourDrafts; blocked: (key: string) => boolean;
  text: RateText; emptyAction?: ActionSpec; fail: (e: unknown) => void;
}> = ({ query, canManage, draft, blocked, text, emptyAction, fail }) => {
  const { t } = useTranslation('labourCost');
  const m = useLabourCostMutations();
  const rates = query.data ?? [];
  const [observed, setObserved] = useState<LabourRate[]>([]);
  const [endFor, setEndFor] = useState<LabourRate | null>(null);
  const [archiveFor, setArchiveFor] = useState<LabourRate | null>(null);
  const { shared, stage, saving } = draft;

  const columns = useMemo<Column<LabourRate>[]>(() => [
    { key: 'subject', header: t('administration:labourCost.appliesTo', 'Applies to'), kind: 'primary', rowHeader: true,
      cell: (r) => (r.subjectKind === 'class' ? text.className(r.classId) : text.roleName(r.roleKey)),
      secondaryCell: (r) => (r.subjectKind === 'class' ? t('administration:labourCost.subjectClassCell', 'People with no login in this class') : t('roleClass', 'Role · class {{name}}', { name: text.className(r.classId) })) },
    { key: 'rate', header: t('administration:labourCost.rate', 'Rate'), kind: 'money', sortValue: (r) => Number(r.amount),
      cell: (r) => <div className="flex flex-col items-end"><span>{text.money(r.amount)} {text.basis(r.basis)}</span>
        {Number(r.overtimeMultiplier) > 1 && <span className="text-muted-foreground">{t('administration:labourCost.overtimeShort', 'Overtime ×{{n}}', { n: text.number(r.overtimeMultiplier) })}</span>}</div> },
    { key: 'since', header: t('since', 'Applies since'), kind: 'date', sortValue: (r) => r.effectiveFrom, cell: (r) => (r.effectiveTo ? text.period(r.effectiveFrom, r.effectiveTo) : formatDay(r.effectiveFrom)) },
  ], [t, text]);

  const current = (row: LabourRate) => (state: { enabled: boolean; rates: LabourRate[] }) => state.enabled && state.rates.some((r) => JSON.stringify(r) === JSON.stringify(row));
  return <div data-testid="labour-rates">
    <AutoPagedDataTable tableId="labour-class-rates" rows={rates} columns={columns} rowKey={(r) => r.id} accessibleName={t('tabs.classRates', 'Class and role rates')}
      state={query.isError ? 'error' : !query.data ? 'loading' : rates.length === 0 ? 'empty' : undefined} onRetry={() => void query.refetch()}
      errorTitle={t('ratesError', 'Rates could not be loaded')} emptyTitle={t('noRates', 'No rates yet')} emptyAction={emptyAction}
      rowMenu={canManage ? (r) => [
        { label: t('administration:labourCost.end', 'End'), disabled: blocked('rate:' + r.id), onClick: () => { setObserved(rates); setEndFor(r); } },
        { label: t('administration:labourCost.archive', 'Archive'), disabled: blocked('rate:' + r.id), onClick: () => { setObserved(rates); setArchiveFor(r); } },
      ] : undefined} />
    {endFor && <EndRateDialog min={endFor.effectiveFrom} pending={m.endRate.isPending} onClose={() => setEndFor(null)}
      onEnd={(endDate) => {
        if (!canManage || saving) return;
        if (!shared) { m.endRate.mutate({ id: endFor.id, endDate }, { onSuccess: () => setEndFor(null), onError: fail }); return; }
        stage('rate:' + endFor.id, {
          interval: { kind: 'rate', subject: rateSubject(endFor), from: endFor.effectiveFrom, to: endFor.effectiveTo && endDate > endFor.effectiveTo ? endDate : endFor.effectiveTo },
          label: [t('administration:labourCost.end', 'End'), text.roleName(endFor.roleKey), text.className(endFor.classId), formatDay(endDate)].filter(Boolean).join(' · '),
          current: current(endFor), write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'end', row: endFor, endDate, observed }),
        });
        setEndFor(null);
      }} />}
    {archiveFor && <ArchiveRateDialog pending={m.archiveRate.isPending} onClose={() => setArchiveFor(null)}
      onArchive={() => {
        if (!canManage || saving) return;
        if (!shared) return m.archiveRate.mutate(archiveFor.id, { onSuccess: () => setArchiveFor(null), onError: (e) => { setArchiveFor(null); fail(e); } });
        stage('rate:' + archiveFor.id, {
          interval: { kind: 'rate', subject: rateSubject(archiveFor), from: archiveFor.effectiveFrom, to: archiveFor.effectiveTo },
          label: [t('administration:labourCost.archiveRate', 'Archive rate'), text.roleName(archiveFor.roleKey), text.className(archiveFor.classId), formatDay(archiveFor.effectiveFrom)].filter(Boolean).join(' · '),
          current: current(archiveFor), write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'archive', row: archiveFor, observed }),
        });
        setArchiveFor(null);
      }} />}
  </div>;
};
