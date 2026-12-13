import { useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectMoneyScopeContext } from './useProjectMoneyScope';
import { workOrderDashboardRepository } from '@/src/lib/repositories/workOrderDashboard';

/** The same project Orders query is shared by the route and its lazily loaded table. */
export function useProjectOrdersTable(projectId: string, enabled: boolean) {
  const { currentUser } = useAuth();
  const may = usePermission();
  const moneyInScope = useContext(ProjectMoneyScopeContext);
  const canBilling = may('view', 'salesInvoice') && moneyInScope;
  const canPlan = may('view', 'workOrderPlan') && moneyInScope;
  return useQuery({
    queryKey: ['work-order-plan-vs-actual', currentUser?.org_id, 'project-table', projectId, currentUser?.id, currentUser?.role, canBilling, canPlan],
    queryFn: () => workOrderDashboardRepository.project(projectId, canBilling, canPlan),
    enabled: enabled && Boolean(currentUser?.org_id && projectId),
  });
}
