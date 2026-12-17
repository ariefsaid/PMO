import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { clearRowReturn, useQueueBack } from '@/src/hooks/useRowReturn';

const h = vi.hoisted(() => ({ present: true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm1', org_id: 'org1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useWaitingForMe: () => ({ data: h.present ? [{ requestId: 'r1', stepPosition: 1, label: 'Review', submittedAt: '2026-12-16', actingFor: null }] : [], isPending: false, isError: false, refetch: vi.fn() }),
  useMaterialRequestHeaders: () => ({ data: [{ id: 'r1', number: 'MR-001', projectId: 'p1', workOrderId: 'w1', neededBy: '2026-12-17' }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock('../materialRequests/shared', () => ({ RequestWorkOrder: () => <span>Foundation work</span> }));

import { MaterialRequestApprovalSection } from './MaterialRequestApprovalSection';

function Record() {
  const navigate = useNavigate();
  const back = useQueueBack(() => navigate('/material-requests'));
  return <><h1>Request detail</h1><button onClick={back}>Back</button></>;
}

function view() {
  return render(<MemoryRouter initialEntries={['/approvals']}><Routes>
    <Route path="/approvals" element={<><h1>Approvals</h1><MaterialRequestApprovalSection /></>} />
    <Route path="/material-requests/r1" element={<Record />} />
    <Route path="/material-requests" element={<h1>Request register</h1>} />
  </Routes></MemoryRouter>);
}

beforeEach(() => { h.present = true; clearRowReturn(); });

it('returns from a request to its approval row with keyboard focus', async () => {
  view();
  await userEvent.click(screen.getByRole('link', { name: 'MR-001' }));
  expect(screen.getByRole('heading', { name: 'Request detail' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('heading', { name: 'Approvals' })).toBeVisible();
  await waitFor(() => expect(screen.getByRole('link', { name: 'MR-001' })).toHaveFocus());
});

it('returns to the queue without restoring a request that has left it', async () => {
  view();
  await userEvent.click(screen.getByRole('link', { name: 'MR-001' }));
  h.present = false;
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByRole('heading', { name: 'Approvals' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'MR-001' })).toBeNull();
});
