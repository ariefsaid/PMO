import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({ q: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({
  useExpiringDocuments: () => h.q,
  useSubjectDocuments: () => ({ isError: false, isPending: false, refetch: vi.fn(), data: [] }),
  useRecordRenewal: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDocumentTypes: () => ({ data: [] }),
  useExpiryDocumentMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, archive: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

// The follow-up button needs the query client and the signed-in person; its own tests cover it.
vi.mock('@/src/components/tasks/FollowUpTaskButton', () => ({ FollowUpTaskButton: () => null }));

import ExpiringDocumentsPage from './ExpiringDocuments';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'd1', subject_kind: 'person', subject_id: 'p1', subject_name: 'Person One', type_name: 'Work permit', is_medical: false,
  number: 'WP-1', expires_on: '2026-12-20', days_left: 30, medical_status: null, location_note: null, ...over,
});
const renderPage = (url = '/') => render(<MemoryRouter initialEntries={[url]}><ToastProvider><ExpiringDocumentsPage /></ToastProvider></MemoryRouter>);

describe('Expiring documents list picture', () => {
  beforeEach(() => { h.q = { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; });

  it('opens on every document with the total as the count', () => {
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' })];
    renderPage();
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 documents$/);
    expect(screen.getByText('Person One')).toBeInTheDocument();
    expect(screen.getByText('Crane One')).toBeInTheDocument();
  });

  it('says nothing expires when the list is empty', () => {
    h.q.data = [];
    renderPage();
    expect(screen.getByText('Nothing expires in the next 30 days')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('names the filters when none match and clears them in one step', async () => {
    h.q.data = [row()];
    renderPage('/?kind=equipment');
    expect(screen.getByText('No documents match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('Person One')).toBeInTheDocument();
    expect(screen.queryByText('No documents match these filters.')).not.toBeInTheDocument();
  });

  it('reads the same states in Indonesian', async () => {
    h.q.data = [row()];
    const ui = (url: string) => <BahasaProvider namespaces={['ui', 'equipment']}><MemoryRouter initialEntries={[url]}><ToastProvider><ExpiringDocumentsPage /></ToastProvider></MemoryRouter></BahasaProvider>;
    const { unmount } = render(ui('/'));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^1 dokumen$/);
    unmount();
    render(ui('/?kind=equipment'));
    expect(screen.getByText('Tidak ada dokumen yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
