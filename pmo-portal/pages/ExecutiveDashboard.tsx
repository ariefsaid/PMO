import React from 'react';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { PMDashboard } from '@/src/components/dashboard/PMDashboard';
import { MyDeliveries } from '@/src/components/my/MyDeliveries';
import { ListState } from '@/src/components/blocks/ListState';

const CompanyDashboard = React.lazy(() => import('@/src/components/dashboard/hub/company/CompanyDashboard').then((m) => ({ default: m.CompanyDashboard })));
const EngineerDashboard = React.lazy(() => import('@/src/components/dashboard/EngineerDashboard').then((m) => ({ default: m.EngineerDashboard })));

const RoleDashboard: React.FC = () => {
  const { effectiveRole } = useEffectiveRole();
  if (effectiveRole === 'Project Manager') return <PMDashboard />;
  return <React.Suspense fallback={<div data-testid="role-dashboard-loading"><ListState variant="loading" shape="cards" /></div>}>
    {effectiveRole === 'Engineer' ? <EngineerDashboard /> : <CompanyDashboard role={effectiveRole === 'Finance' ? 'Finance' : effectiveRole === 'Admin' ? 'Admin' : 'Executive'} />}
  </React.Suspense>;
};

/** The home of every full account; a transfer sent to the person leads it ("a delivery for you") for any role. */
const ExecutiveDashboard: React.FC = () => (
  <>
    <MyDeliveries />
    <RoleDashboard />
  </>
);

export default ExecutiveDashboard;
