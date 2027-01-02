import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ person: { data: { id: 'p1', name: 'Budi Santoso', code: 'PRS-1' }, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({ usePerson: () => h.person }));
vi.mock('@/src/hooks/useClearance', () => ({ usePersonChecklist: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: false }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/pages/people/HomeProjectSection', () => ({ HomeProjectSection: ({ person }: { person: { id: string } }) => <div data-testid="home-project">{person.id}</div> }));
vi.mock('./ExpiryDocumentsCard', () => ({ ExpiryDocumentsCard: () => <div data-testid="docs-card" /> }));
vi.mock('../admin/MarkLeftDialog', () => ({ MarkLeftDialog: () => null }));

import PersonDetail from './PersonDetail';

describe('/people/:personId', () => {
  it('renders inside the record template, with the trail back to the people list', () => {
    render(
      <MemoryRouter initialEntries={['/people/p1']}><ToastProvider>
        <Routes><Route path="/people/:personId" element={<PersonDetail />} /></Routes>
      </ToastProvider></MemoryRouter>,
    );
    const shell = screen.getByTestId('record-shell');
    expect(within(shell).getByRole('heading', { name: 'Budi Santoso' })).toBeInTheDocument();
    expect(within(shell).getByTestId('docs-card')).toBeInTheDocument();
    expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  });
});
