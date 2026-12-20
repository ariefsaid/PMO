import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ retry: vi.fn(), positionRetry: vi.fn(), ownershipError: true, ledgerError: false, missingBudget: false, canViewInvoice: true, positionsPending: false, positionMissing: false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (_action: string, entity: string) => entity !== 'salesInvoice' || h.canViewInvoice }));
vi.mock('@/src/hooks/useBudget', () => ({ useProjectBudget: () => ({ data: h.missingBudget ? undefined : 100, isPending: false, isError: false, refetch: h.retry }) }));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 10, isPending: false, isError: false, ownershipPending: false, ownershipError: h.ownershipError, ledgerError: h.ledgerError, ledgerPending: false, refetch: h.retry }),
  useProjectReservedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: h.retry }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({ useProjectBudgetPositions: () => ({ data: h.positionMissing ? {} : { p1: {} }, isPending: h.positionsPending, isError: false, refetch: h.positionRetry }) }));
import { DecisionSupportPanel } from '@/src/components/procurement/DecisionSupportPanel';
it('reports unavailable budget evidence and retries the existing reads', async () => {
  const state = vi.fn();
  const retryOwnership = vi.fn();
  render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={state} onEvidenceRetry={retryOwnership} /></MemoryRouter>);
  await waitFor(() => expect(state).toHaveBeenCalledWith('error'));
  await userEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(h.retry).toHaveBeenCalled();
  expect(retryOwnership).toHaveBeenCalled();
});


it('reports missing budget data as unavailable evidence', async () => {
  h.ownershipError = false; h.missingBudget = true;
  try {
    const state = vi.fn();
    render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={state} /></MemoryRouter>);
    await waitFor(() => expect(state).toHaveBeenCalledWith('error'));
  } finally { h.ownershipError = true; h.missingBudget = false; }
});


it('does not treat an unavailable-by-role position read as a failed evidence request', async () => {
  h.ownershipError = false; h.canViewInvoice = false; h.positionsPending = true;
  try {
    const state = vi.fn();
    render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={state} /></MemoryRouter>);
    await waitFor(() => expect(state).toHaveBeenCalledWith('ready'));
  } finally { h.ownershipError = true; h.canViewInvoice = true; h.positionsPending = false; }
});


it('does not retry a position read that the role cannot access', async () => {
  h.canViewInvoice = false; h.positionRetry.mockClear();
  try {
    render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={vi.fn()} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.positionRetry).not.toHaveBeenCalled();
  } finally { h.canViewInvoice = true; }
});


it('reports a failed ledger-basis read as unavailable evidence', async () => {
  h.ownershipError = false; h.ledgerError = true;
  try {
    const state = vi.fn();
    render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={state} /></MemoryRouter>);
    await waitFor(() => expect(state).toHaveBeenCalledWith('error'));
  } finally { h.ownershipError = true; h.ledgerError = false; }
});


it('reports a missing project budget position as unavailable evidence', async () => {
  h.ownershipError = false; h.positionMissing = true;
  try {
    const state = vi.fn();
    render(<MemoryRouter><DecisionSupportPanel projectId="p1" totalValue={10} projectName="Project" status="Requested" currency="USD" onEvidenceStateChange={state} /></MemoryRouter>);
    await waitFor(() => expect(state).toHaveBeenCalledWith('error'));
  } finally { h.ownershipError = true; h.positionMissing = false; }
});
