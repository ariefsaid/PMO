import React from 'react';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import type { LeaveRequestRow } from '@/src/lib/repositories/leave';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { useLeaveRequests } from '@/src/hooks/useLeave';
import { LeaveRequestList } from '../leave/LeaveRequestList';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

/** "Leave requests awaiting you" on /approvals (#2708). Renders nothing while leave is off or nothing waits for the viewer. */
export const LeaveApprovalSection: React.FC<{ selectedLeaveId?: string; selectedRow?: LeaveRequestRow; onDecided?: () => string | void }> = ({ selectedLeaveId, selectedRow, onDecided }) => {
  const { t } = useTranslation('crews');
  const { data, isPending, isError, prerequisitePending, prerequisiteError, refetch } = useLeaveRequests();
  const evidencePending = Boolean(isPending || prerequisitePending);
  const evidenceFailed = Boolean(isError || prerequisiteError || (!evidencePending && !data));
  const search = useApprovalSearch();
  const source = selectedRow && (evidenceFailed || evidencePending) && !(data ?? []).some((row) => row.id === selectedRow.id)
    ? [...(data ?? []), selectedRow]
    : data ?? [];
  const rows = source.filter((r) => r.can_decide && (
    selectedLeaveId
      ? r.id === selectedLeaveId
      : matchesApprovalSearch(search, r.person_name, r.type_name, r.reason, r.status, r.start_date, r.end_date, ...r.waiting_for_names)
  ));
  if (rows.length === 0) return null;
  return (
    <section aria-label={t('crews:leave.sectionLabel', 'Leave requests awaiting you')} className="mb-4">
      {selectedLeaveId && evidenceFailed && <ListState variant="error" title={t('crews:leave.evidenceFailure', 'Decision evidence could not be loaded.')} onRetry={() => void refetch()} />}
      <Card seam className="bg-waiting-surface">
        <CardHead className="rounded-t-lg">{t('crews:leave.waiting', 'Waiting for your decision ({{count}})', { count: rows.length })}</CardHead>
        <LeaveRequestList rows={rows} tableId="approvals-leave-table" decide decisionInBar={Boolean(selectedLeaveId)} decisionDisabled={Boolean(selectedLeaveId && (evidencePending || evidenceFailed))} onDecided={onDecided} />
      </Card>
    </section>
  );
};
