import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ materialLoads: 0, standing: { data: false, isPending: false, isError: false }, timesheet: { data: false, isPending: false, isError: false } }));
vi.mock('@/src/hooks/useMaterialRequests', () => { h.materialLoads++; return { useWaitingForMe: () => ({}) }; });
vi.mock('@/src/hooks/useHasTimesheetApprovalWork', () => ({ useHasTimesheetApprovalWork: () => h.timesheet }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({ useTimesheetsAwaitingApproval: () => ({}) }));
vi.mock('@/src/hooks/useWaitingDecisions', () => ({ useDecisionStanding: () => h.standing, useDatabaseWaiting: () => ({}) }));

import { useApprovalsEntryOffered } from './useWaitingForYou';

it('decides whether to show Approvals without loading the waiting-list feature', () => {
  const { result, rerender } = renderHook(() => useApprovalsEntryOffered());
  expect(h.materialLoads).toBe(0);
  expect(result.current).toBe(false);
  h.standing.isPending = true;
  rerender();
  expect(result.current).toBe(true);
  h.standing.isPending = false;
  h.timesheet.data = true;
  rerender();
  expect(result.current).toBe(true);
});
