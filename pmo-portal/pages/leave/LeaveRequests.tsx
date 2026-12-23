import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useLeaveEnabled, useLeaveRequests, useLeaveSettings } from '@/src/hooks/useLeave';
import { LeaveRequestList } from './LeaveRequestList';
import { LeaveRequestForm } from './LeaveRequestForm';
import LeaveSettingsPage from './LeaveSettings';

/** /leave (#2708): my requests, and the requests waiting for my decision. Off until the organisation switches it on. */
const LeaveRequestsPage: React.FC = () => {
  const { t } = useTranslation('crews');
  const settings = useLeaveSettings();
  const enabled = useLeaveEnabled();
  const requests = useLeaveRequests();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const isAdmin = may('manage', 'leaveRequest', { record: { viewOnly } });
  const canRequest = may('request', 'leaveRequest', { record: { viewOnly } });
  const [creating, setCreating] = useState(false);
  const [params] = useSearchParams();
  if (params.get('view') === 'settings') return <LeaveSettingsPage />;
  const rows = requests.data ?? [];
  const waiting = rows.filter((r) => r.can_decide);
  const mine = rows.filter((r) => !r.can_decide);
  const settingsLink = isAdmin
    ? <Link className={buttonClasses('outline')} to="/leave?view=settings"><Icon name="admin" />{t('crews:leave.settings', 'Set up in Administration')}</Link> : null;
  return (
    <ListPage forceFrame bodyInset={false} title={t('crews:leave.title', 'Leave')}
      countLine={enabled && !requests.isPending && !requests.isError ? t('crews:leave.countLine', { count: rows.length, defaultValue: '{{count}} leave requests' }) : undefined}
      primaryAction={(settingsLink || (enabled && canRequest)) ? (
        <span className="flex flex-wrap gap-2">
          {settingsLink}
          {enabled && canRequest && mine.length > 0 && <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('crews:leave.request', 'Request leave')}</Button>}
        </span>
      ) : undefined}>
      {settings.isPending && <ListState variant="loading" rows={3} />}
      {!settings.isPending && !enabled && (
        <ListState variant="empty" icon="cal" title={t('crews:leave.off', 'Leave requests are turned off for your organisation. An Admin can turn them on under Modules.')} />
      )}
      {enabled && requests.isError && (
        <ListState variant="error" title={t('crews:leave.loadError', 'Leave requests could not be loaded.')} onRetry={() => void requests.refetch()} retryLabel={t('crews:retry', 'Retry')} />
      )}
      {enabled && requests.isPending && <ListState variant="loading" shape="table" rows={4} />}
      {enabled && !requests.isPending && !requests.isError && (
        <div className="space-y-6">
          {waiting.length > 0 && (
            <Card variant="bare" className="space-y-0 bg-waiting-surface" role="region" aria-labelledby="leave-waiting-title">
              <CardHead id="leave-waiting-title">{t('crews:leave.waiting', 'Waiting for your decision ({{count}})', { count: waiting.length })}</CardHead>
              <LeaveRequestList rows={waiting} tableId="leave-waiting-table" decide />
            </Card>
          )}
          <Card variant="bare" className="space-y-0"><CardHead>{t('crews:leave.mine', 'Requests')}</CardHead><LeaveRequestList rows={mine} tableId="leave-requests-table"
            emptyAction={canRequest ? { label: t('crews:leave.request', 'Request leave'), onClick: () => setCreating(true) } : undefined} /></Card>
        </div>
      )}
      {creating && <LeaveRequestForm onClose={() => setCreating(false)} />}
    </ListPage>
  );
};

export default LeaveRequestsPage;
