import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
const mutate = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const row = vi.hoisted(() => ({ id: 'l1', person_name: 'Ayu', type_name: 'Annual leave', start_date: '2026-10-01', end_date: '2026-10-01', days: 1, status: 'Pending', can_decide: true, is_mine: false, waiting_for_names: [], reason: 'Rest' }));
vi.mock('@/src/hooks/useLeave', () => ({ useLeaveRequests: () => ({ data: [row] }), useLeaveMutations: () => ({ decide: { mutateAsync: mutate, isPending: false }, cancel: { mutateAsync: vi.fn() } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../crews/crewErrors', () => ({ useLeaveErrorText: () => () => 'Error' }));
vi.mock('@/src/components/templates/table/AutoPagedDataTable', () => ({ AutoPagedDataTable: ({ rows, columns }: { rows: unknown[]; columns: Array<{ key: string; cell: (row: unknown) => React.ReactNode }> }) => <div>{columns.find((c) => c.key === 'decide')?.cell(rows[0])}</div> }));
import { DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { LeaveApprovalSection } from './LeaveApprovalSection';
it('advances after the selected leave decision succeeds', async () => {
  const onDecided = vi.fn();
  render(<LeaveApprovalSection selectedLeaveId="l1" onDecided={onDecided} />);
  await userEvent.click(screen.getByRole('button', { name: /^approve$/i }));
  expect(mutate).toHaveBeenCalledWith({ id: 'l1', decision: 'Approved', note: null });
  expect(onDecided).toHaveBeenCalledOnce();
});

it('places the selected leave actions in the queue decision bar', () => {
  const Harness = () => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}><section aria-label="Evidence"><LeaveApprovalSection selectedLeaveId="l1" /></section><div ref={setTarget} role="region" aria-label="Decision bar" /></DecisionBarProvider>;
  };
  render(<Harness />);
  expect(within(screen.getByRole('region', { name: 'Decision bar' })).getByRole('button', { name: /^approve$/i })).toBeEnabled();
  expect(within(screen.getByRole('region', { name: 'Evidence' })).queryByRole('button', { name: /^approve$/i })).toBeNull();
});
