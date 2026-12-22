/** #2685 AC-MRI-015 — a decided step leaves the inbox without a reload (the decision refreshes the material-request queries). */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const h = vi.hoisted(() => ({ waiting: vi.fn(), picker: vi.fn() }));
vi.mock('@/src/lib/repositories/materialRequests', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/materialRequests')>();
  return { ...actual, materialRequestRepository: { ...actual.materialRequestRepository, waitingForMe: h.waiting, headers: async (ids: string[]) => ids.map((id) => ({ id, number: 'MR-0007', workOrderId: 'wo1', projectId: 'p1', neededBy: '2026-12-01' })) } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: (enabled?: boolean) => { h.picker(enabled); return { data: undefined }; } }));
// The real RequestWorkOrder renders a link; the row must not wrap it in another.
vi.mock('../materialRequests/shared', () => ({ RequestWorkOrder: () => <a href="/work-orders/wo1">WO</a> }));

import { MaterialRequestApprovalSection } from './MaterialRequestApprovalSection';
import { MATERIAL_REQUEST_QUERY_ROOT } from '@/src/hooks/useMaterialRequests';

// The first render of this section pays the cold cost of the module graph and the language files, which can pass the
// one second a find query waits. Render it once here, outside any test's wait, so each test measures only its own work.
beforeAll(async () => {
  h.waiting.mockResolvedValue([{ requestId: 'mr-7', stepPosition: 1, role: 'Finance', label: 'Stock check', actingFor: null, submittedAt: '2026-11-20T08:00:00Z' }]);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={qc}><MaterialRequestApprovalSection /></QueryClientProvider></MemoryRouter>);
  await screen.findByRole('link', { name: 'MR-0007' }, { timeout: 15_000 });
  cleanup();
}, 30_000);

describe('AC-MRI-012 row markup', () => {
  it('no link sits inside another link, and the request number is the one link to the request', async () => {
    h.waiting.mockReset();
    h.waiting.mockResolvedValue([{ requestId: 'mr-7', stepPosition: 1, role: 'Finance', label: 'Stock check', actingFor: null, submittedAt: '2026-11-20T08:00:00Z' }]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<MemoryRouter><QueryClientProvider client={qc}><MaterialRequestApprovalSection /></QueryClientProvider></MemoryRouter>);
    const number = await screen.findByRole('link', { name: 'MR-0007' });
    expect(number).toHaveAttribute('href', '/material-requests/mr-7');
    expect(container.querySelectorAll('a a').length).toBe(0);
    expect(container.querySelectorAll('a[href="/material-requests/mr-7"]').length).toBe(1);
  });
});

describe('AC-MRI-015 the row leaves when its step is decided', () => {
  it('refreshing the material-request queries drops the decided request', async () => {
    h.waiting.mockResolvedValueOnce([{ requestId: 'mr-7', stepPosition: 1, role: 'Finance', label: 'Stock check', actingFor: null, submittedAt: '2026-11-20T08:00:00Z' }]);
    h.waiting.mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={qc}><MaterialRequestApprovalSection /></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText('MR-0007')).toBeInTheDocument();
    // What every decision mutation does on success (useMaterialRequestMutations).
    await qc.invalidateQueries({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, 'org-1'] });
    await waitFor(() => expect(screen.queryByText('MR-0007')).toBeNull());
  });
});

describe('PERF-3182 the project names the rows show', () => {
  const step = { requestId: 'mr-7', stepPosition: 1, role: 'Finance', label: 'Stock check', actingFor: null, submittedAt: '2026-11-20T08:00:00Z' };
  const show = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MaterialRequestApprovalSection /></QueryClientProvider></MemoryRouter>);
  it('are asked for as soon as a step is waiting, not after its row has drawn', async () => {
    h.picker.mockReset();
    h.waiting.mockReset();
    h.waiting.mockResolvedValue([step]);
    show();
    await waitFor(() => expect(h.picker).toHaveBeenLastCalledWith(true));
  });
  it('are not asked for when nothing waits', async () => {
    h.picker.mockReset();
    h.waiting.mockReset();
    h.waiting.mockResolvedValue([]);
    show();
    await waitFor(() => expect(h.waiting).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(h.picker.mock.calls.every(([on]) => on === false)).toBe(true);
  });
});
