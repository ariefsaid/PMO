import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

// The export reads positions through the batched read, 200 floats a call, and writes no file when any answer is missing.
const h = vi.hoisted(() => ({
  listAllFloats: vi.fn(), getPositions: vi.fn(), getPosition: vi.fn(), exportXlsx: vi.fn(),
  listFloats: vi.fn(), countFloats: vi.fn(),
}));
vi.mock('@/src/lib/db/imprest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/db/imprest')>()),
  listAllFloats: h.listAllFloats, getPositions: h.getPositions, getPosition: h.getPosition,
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { imprest: { listFloats: h.listFloats, countFloats: h.countFloats, getPositions: vi.fn().mockResolvedValue([]) } },
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [] }) }));

import ImprestFloatsPage from './ImprestFloats';

const id = (i: number) => `f-${i}`;
const row = (i: number) => ({ id: id(i), currency: 'IDR', float_amount: 1, created_at: '2026-11-01T00:00:00Z', project: { name: `Site ${i}` }, custodian: { full_name: 'Finn' } });
const position = (floatId: string) => ({ float_id: floatId, float_amount: 1, cash_book: 1, advances_out: 0, receipts_waiting: 0, replenishment_in_flight: 0, gap: 0, funded_total: 1, last_count_at: null, last_count_variance: null, month: '2026-11-01', plan_lines: [] });

const open = async (count: number) => {
  h.listAllFloats.mockResolvedValue(Array.from({ length: count }, (_, i) => row(i)));
  h.listFloats.mockResolvedValue({ rows: [row(0)], truncated: false });
  h.countFloats.mockResolvedValue(count);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><ToastProvider><ImprestFloatsPage /></ToastProvider></MemoryRouter></QueryClientProvider>);
  const user = userEvent.setup();
  const trigger = await screen.findByRole('button', { name: 'Export' });
  // On a narrow screen the toolbar folds Export into a menu: open it, then press the real Export button.
  if (trigger.hasAttribute('data-mobile-toolbar-disclosure-trigger')) await user.click(trigger);
  const real = (await screen.findAllByRole('button', { name: 'Export' })).find((b) => !b.hasAttribute('data-mobile-toolbar-disclosure-trigger'))!;
  await waitFor(() => expect(real).toBeEnabled());
  await user.click(real);
};

describe('site cash export positions', () => {
  beforeEach(() => { vi.clearAllMocks(); h.getPositions.mockImplementation(async (ids: string[]) => ids.map(position)); });

  it('201 floats take two batched reads and no per-float read', async () => {
    await open(201);
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    expect(h.getPositions.mock.calls.map(([ids]) => ids.length)).toEqual([200, 1]);
    expect(h.getPosition).not.toHaveBeenCalled();
    expect(h.exportXlsx.mock.calls[0][0]).toHaveLength(201);
  });

  it('a failed read shows the export error and writes no file', async () => {
    h.getPositions.mockRejectedValue(new Error('network'));
    await open(3);
    expect(await screen.findByText('Could not complete the export. Try again.')).toBeInTheDocument();
    expect(h.exportXlsx).not.toHaveBeenCalled();
  });

  it('a float missing from the answer shows the export error and writes no file', async () => {
    h.getPositions.mockImplementation(async (ids: string[]) => ids.slice(1).map(position));
    await open(3);
    expect(await screen.findByText('Could not complete the export. Try again.')).toBeInTheDocument();
    expect(h.exportXlsx).not.toHaveBeenCalled();
  });
});
