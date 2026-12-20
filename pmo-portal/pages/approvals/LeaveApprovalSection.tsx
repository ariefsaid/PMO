import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { useLeaveRequests } from '@/src/hooks/useLeave';
import { LeaveRequestList } from '../leave/LeaveRequestList';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

/** "Leave requests awaiting you" on /approvals (#2708). Renders nothing while leave is off or nothing waits for the viewer. */
export const LeaveApprovalSection: React.FC<{ selectedLeaveId?: string; onDecided?: () => string | void }> = ({ selectedLeaveId, onDecided }) => {
  const { t } = useTranslation('crews');
  const { data } = useLeaveRequests();
  const search = useApprovalSearch();
  const rows = (data ?? []).filter((r) => r.can_decide && (
    selectedLeaveId
      ? r.id === selectedLeaveId
      : matchesApprovalSearch(search, r.person_name, r.type_name, r.reason, r.status, r.start_date, r.end_date, ...r.waiting_for_names)
  ));
  if (rows.length === 0) return null;
  return (
    <section aria-label={t('crews:leave.sectionLabel', 'Leave requests awaiting you')} className="mb-4">
      <Card seam className="bg-waiting-surface">
        <CardHead className="rounded-t-lg">{t('crews:leave.waiting', 'Waiting for your decision ({{count}})', { count: rows.length })}</CardHead>
        <LeaveRequestList rows={rows} tableId="approvals-leave-table" decide decisionInBar={Boolean(selectedLeaveId)} onDecided={onDecided} />
      </Card>
    </section>
  );
};
