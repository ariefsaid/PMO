import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Clearance from './Clearance';

const people = Array.from({ length: 51 }, (_, i) => ({ id: `p${i}`, name: `Journey person ${String(i).padStart(2, '0')}`, code: `P-${i}` }));
vi.mock('@/src/hooks/usePeople', () => ({ usePeople: () => ({ data: people, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: [], isPending: false, isError: false }),
  useClearanceSummary: () => ({ data: [], isPending: false, isError: false }),
  useClearanceDue: () => ({ data: [], isPending: false, isError: false }),
  useClearanceItemMutations: () => ({ update: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: true, isPending: false, isError: false }) }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

describe('Clearance people pagination', () => {
  it('pages forward and back and opens a person', async () => {
    render(<ToastProvider><MemoryRouter initialEntries={['/clearance']}><Routes>
      <Route path="/clearance" element={<Clearance />} />
      <Route path="/clearance/:personId" element={<p>Person checklist</p>} />
    </Routes></MemoryRouter></ToastProvider>);
    const user = userEvent.setup();
    expect(screen.getByRole('link', { name: /Journey person 00/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('link', { name: /Journey person 50/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('link', { name: /Journey person 00/ }));
    expect(screen.getByText('Person checklist')).toBeInTheDocument();
  });
});
