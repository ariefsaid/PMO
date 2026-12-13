import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { isLightAccount } from '@/src/auth/lightAccount';
import { sessionTokenMatchesUser } from './earlyRouteRead';
import { createSessionReadClient } from './supabase/client';
import { dashboardKey, homeNeedsKey } from './homeQueryKeys';
import { myTasksKey } from './myTasksKey';
import { timesheetWindowFloor, timesheetsKey } from './timesheetWindow';
import { MONEY_STALE_TIME } from './queryPolicies';

const homeRead: Partial<Record<Role, 'company' | 'manager' | 'engineer'>> = {
  Admin: 'company', Executive: 'company', Finance: 'company', 'Project Manager': 'manager', Engineer: 'engineer',
};

/** Start the initial Home read while the routed app and its catalogues are loading. */
export function InitialHomeRead() {
  const auth = useAuth();
  const client = useQueryClient();
  const latest = useRef(auth);
  latest.current = auth;
  const { currentUser, session, role, loading, profileError } = auth;
  const userId = currentUser?.id;
  const orgId = currentUser?.org_id;
  const token = session?.access_token;
  const kind = role ? homeRead[role] : undefined;
  const invitePending = session?.user?.user_metadata?.invite_pending === true;
  const lightAccount = isLightAccount(currentUser);

  useEffect(() => {
    if (window.location.pathname !== '/' || !userId || !orgId || !token || !role || !kind
      || loading || profileError || invitePending || lightAccount || session?.user.id !== userId
      || !sessionTokenMatchesUser(token, userId)) return;
    const isCurrent = () => {
      const current = latest.current;
      return !current.loading && !current.profileError && current.role === role
        && current.currentUser?.id === userId && current.currentUser.org_id === orgId
        && current.session?.user.id === userId && current.session.access_token === token
        && current.session.user.user_metadata?.invite_pending !== true;
    };
    if (kind === 'engineer') void client.prefetchQuery({
      queryKey: myTasksKey(orgId, userId), retry: false,
      queryFn: async () => {
        if (!isCurrent()) throw new Error('Session changed');
        const tasks = await import('./repositories/tasks').then(({ sessionTaskReads }) => sessionTaskReads.listByAssignee(createSessionReadClient(token), userId));
        if (!isCurrent()) throw new Error('Session changed');
        return tasks;
      },
    });
    const fromWeek = kind === 'engineer' ? timesheetWindowFloor(new Date(), 4) : undefined;
    const queryKey = kind === 'company' ? dashboardKey(orgId) : kind === 'engineer' ? timesheetsKey(orgId, userId, fromWeek) : homeNeedsKey(orgId, userId, role);
    void client.prefetchQuery({
      queryKey,
      staleTime: kind === 'company' ? MONEY_STALE_TIME : undefined,
      retry: false,
      queryFn: async () => {
        if (!isCurrent()) throw new Error('Session changed');
        const scoped = createSessionReadClient(token);
        const result = kind === 'company'
          ? await import('./repositories/dashboard').then(({ sessionDashboardReads }) => sessionDashboardReads.executive(scoped))
          : kind === 'engineer'
            ? await import('./repositories/timesheets').then(({ sessionTimesheetReads }) => sessionTimesheetReads.list(scoped, userId, { fromWeek }))
            : await import('./db/homeNeeds').then(({ readHomeNeeds }) => readHomeNeeds(role, false, scoped));
        if (!isCurrent()) throw new Error('Session changed');
        return result;
      },
    });
  }, [client, userId, orgId, token, role, kind, loading, profileError, invitePending, lightAccount, session]);
  return null;
}
