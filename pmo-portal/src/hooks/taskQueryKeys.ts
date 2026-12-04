import type { QueryClient } from '@tanstack/react-query';
import { invalidateWorkOrderRecord } from '@/src/lib/routeQueries/useWorkOrderRecord';

export function invalidateTaskProjections(qc: QueryClient, orgId: string | undefined, projectId?: string | null, meetingId?: string | null) {
  if (!orgId) return;
  void qc.invalidateQueries({ queryKey: projectId ? ['tasks', orgId, projectId] : ['tasks', orgId] });
  void qc.invalidateQueries({ queryKey: ['tasks', orgId, 'one'] });
  void qc.invalidateQueries({ queryKey: ['task', orgId] });
  void qc.invalidateQueries({ queryKey: projectId ? ['milestones', orgId, projectId] : ['milestones', orgId] });
  void qc.invalidateQueries({ queryKey: ['tasks', orgId, 'work-order'] });
  // A task write moves the work order page's open-task count, which rides the page's own record read (#3249).
  invalidateWorkOrderRecord(qc, orgId);
  void qc.invalidateQueries({ queryKey: ['calendar-tasks', orgId] });
  void qc.invalidateQueries({ queryKey: ['my-tasks', orgId] });
  void qc.invalidateQueries({ queryKey: ['task-linked-records', orgId] });
  void qc.invalidateQueries({ queryKey: meetingId ? ['meeting-action-items', orgId, meetingId] : ['meeting-action-items', orgId] });
  void qc.invalidateQueries({ predicate: q => q.queryKey[0] === 'projects-delivery' && q.queryKey[2] === orgId });
  void qc.invalidateQueries({ queryKey: ['projects-money', orgId, 'list-health'] });
}
