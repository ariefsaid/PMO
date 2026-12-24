import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { list, listStatusesByProject: (ids: string[]) => list(ids).then((rows: unknown) => Object.fromEntries(ids.map((id) => [id, rows]))) } } }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: ({ requireWorkOrder }: { requireWorkOrder: boolean }) => <span>{requireWorkOrder ? 'Work order required' : 'Project level available'}</span> }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
import { useTimesheetSpkRequirements } from './useTimesheetSpkRequirements';
import { TimesheetAttributionSummary } from './TimesheetAttributionSummary';

const row = { rowId: 'row', projectId: 'project', attribution: { workOrderId: null, disciplineId: null } };
const user = { org_id: 'org', id: 'u', role: 'Engineer', manager_id: null } as never;
function Row() {
  const spk = useTimesheetSpkRequirements(user, [row], true);
  return <><TimesheetAttributionSummary row={row} onChange={() => {}} requirement={spk.requirements.project} missing={spk.missing.includes('row')} enabled /><button disabled={spk.unavailable || spk.missing.length > 0}>Save</button></>;
}
it('allows project-level saving when all linked orders are cancelled', async () => {
  list.mockResolvedValue([{ id: 'order', status: 'Cancelled' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Row /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit work order and discipline' }));
  expect(screen.getByText('Project level available')).toBeInTheDocument();
});
