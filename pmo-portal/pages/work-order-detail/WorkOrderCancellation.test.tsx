import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/testQueryClient';

const state = vi.hoisted(() => ({ history: { data: undefined as unknown, isError: false }, lookup: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useRecordHistory', () => ({ useRecordHistory: () => state.history }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { recordHistory: { lookupProfiles: state.lookup } } }));
import { WorkOrderCancellation } from './WorkOrderCancellation';

beforeEach(() => { state.history = { data: undefined, isError: false }; state.lookup.mockReset(); });
const renderBanner = () => render(<QueryClientProvider client={makeTestQueryClient()}><WorkOrderCancellation id="w1" at="2026-12-20T10:00:00Z" reason="Client withdrew" /></QueryClientProvider>);

describe('cancelled work order attribution', () => {
  it('uses the actor on the cancellation transition', async () => {
    state.history.data = { pages: [{ events: [{ source: 'change', actorId: 'p1', changes: { status: { new: 'Cancelled' } } }] }] };
    state.lookup.mockResolvedValue([{ id: 'p1', full_name: 'Ayu Manager' }]);
    renderBanner();
    expect(await screen.findByText(/Cancelled by Ayu Manager/)).toBeVisible();
    expect(state.lookup).toHaveBeenCalledWith(['p1']);
  });
  it('does not resolve stale or denied history and shows an unavailable actor', () => {
    state.history = { data: { pages: [{ events: [{ source: 'change', actorId: 'p1', changes: { status: { new: 'Cancelled' } } }] }] }, isError: true };
    renderBanner();
    expect(screen.getByText(/Person unavailable/)).toBeVisible();
    expect(state.lookup).not.toHaveBeenCalled();
  });
  it('shows an unavailable actor when the profile read is denied', async () => {
    state.history.data = { pages: [{ events: [{ source: 'change', actorId: 'p1', changes: { status: { new: 'Cancelled' } } }] }] };
    state.lookup.mockRejectedValue(new Error('denied'));
    renderBanner();
    expect(await screen.findByText(/Person unavailable/)).toBeVisible();
    expect(state.lookup).toHaveBeenCalledWith(['p1']);
  });
  it('does not mistake an unrelated event for the cancelling actor', () => {
    state.history.data = { pages: [{ events: [{ source: 'change', actorId: 'p2', changes: { status: { new: 'Issued' } } }] }] };
    renderBanner();
    expect(screen.getByText(/Person unavailable/)).toBeVisible();
    expect(state.lookup).not.toHaveBeenCalled();
  });
});
