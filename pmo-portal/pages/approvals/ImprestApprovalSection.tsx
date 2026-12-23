import React, { useMemo } from 'react';
import { useBuiltInRoleKey } from '@/src/auth/usePermission';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useImprestAwaiting } from '@/src/hooks/useImprest';
import { availablePlanActions, availableReplenishmentActions, canDecideImprest } from '@/src/lib/imprest/imprestRules';
import { formatCurrency, formatMonthYearShort } from '@/src/lib/format';
import { useRowReturn, useRowReturnState } from '@/src/hooks/useRowReturn';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

/** "Site cash awaiting you" on /approvals (FR-IMP-073): Submitted plans the viewer may decide and replenishments they may
 *  approve or pay. Decisions happen on the float page. Out-of-plan claims already appear in the expense section.
 *  Hidden when none; a failed read shows an error, never a false empty inbox. */
export const ImprestApprovalSection: React.FC<{ selectedItemKey?: string }> = ({ selectedItemKey }) => {
  const { t } = useTranslation();
  const userId = useAuth().currentUser?.id;
  const { realRole } = useEffectiveRole();
  const builtInRoleKey = useBuiltInRoleKey();
  const search = useApprovalSearch();
  const { data, isPending, isError, refetch } = useImprestAwaiting(canDecideImprest(realRole));
  const rows = useMemo(() => {
    const plans = (data?.plans ?? [])
      .filter((p) => p.float && availablePlanActions({ userId, realRole, custodianId: p.float.custodian_id, plan: p, builtInRoleKey }).includes('approvePlan'))
      .map((p) => ({ key: `plan:${p.id}`, floatId: p.float_id, label: t('imprest:approvals.plan', 'Plan {{month}}', { month: formatMonthYearShort(p.month) }),
        project: p.float?.project?.name ?? '—', amount: formatCurrency(Number(p.total), p.float?.currency ?? ''), kind: t('imprest:approvals.planKind', 'Site cash plan') }));
    const reps = (data?.replenishments ?? [])
      .filter((r) => r.float && availableReplenishmentActions({ userId, realRole, custodianId: r.float.custodian_id, rep: r, builtInRoleKey })
        .some((a) => a === 'approveReplenishment' || a === 'payReplenishment'))
      .map((r) => ({ key: `rep:${r.id}`, floatId: r.float_id, label: r.number,
        project: r.float?.project?.name ?? '—', amount: formatCurrency(Number(r.amount), r.float?.currency ?? ''),
        kind: r.status === 'Approved' ? t('imprest:approvals.toPay', 'Top-up to pay') : t('imprest:approvals.toApprove', 'Top-up to approve') }));
    return [...plans, ...reps];
  }, [data, userId, realRole, t, builtInRoleKey]);
  const visibleRows = useMemo(() => rows.filter((row) => (
    selectedItemKey ? row.key === selectedItemKey : matchesApprovalSearch(search, row.label, row.project, row.kind)
  )), [rows, search, selectedItemKey]);
  const rowIds = useMemo(() => visibleRows.map((r) => r.key), [visibleRows]);
  const returnState = useRowReturnState();
  const { panelRef, remember } = useRowReturn({ scope: 'imprest', rowIds, ready: !isPending && !isError });
  if (isPending) return null;
  if (isError) {
    return <div className="mb-4"><ListState variant="error" title={t('imprest:approvals.error', 'Site cash awaiting you could not be loaded.')}
      sub={t('imprest:approvals.errorSub', 'Everything else below is unaffected.')} onRetry={() => void refetch()} /></div>;
  }
  if (visibleRows.length === 0) return null;
  return (
    <section ref={panelRef} aria-label={t('imprest:approvals.label', 'Site cash awaiting you')} className="mb-4">
      <Card seam>
        <CardHead className="rounded-t-lg">{t('imprest:approvals.heading', 'Site cash awaiting you ({{count}})', { count: visibleRows.length })}</CardHead>
        <ul className="divide-y divide-border rounded-b-lg border-t border-border">
          {visibleRows.map((r) => (
            <li key={r.key} data-return-row={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
              <Link to={`/imprest/${r.floatId}`} state={returnState} data-return-open="record" onClick={(e) => remember(e, r.key, 'record')} className="font-medium text-primary-text hover:underline">{r.label}</Link>
              <span className="min-w-0 flex-1 truncate">{r.project}</span>
              <span className="text-muted-foreground">{r.kind}</span>
              <span className="tabular-nums">{r.amount}</span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
};
