import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Clearance from './Clearance';

const people = Array.from({ length: 51 }, (_, i) => ({ id: `p${i}`, name: `Journey person ${String(i).padStart(2, '0')}`, code: `P-${i}` }));
const asked = vi.hoisted(() => ({ ids: undefined as string[] | undefined }));
vi.mock('@/src/hooks/usePeople', () => ({ usePeoplePage: ({ page, pageSize }: { page: number; pageSize: number }) => ({ data: { rows: people.slice((page - 1) * pageSize, page * pageSize), total: people.length }, isPending: false, isError: false, isPlaceholderData: false }) }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: [], isPending: false, isError: false }),
  useClearanceSummary: (ids?: string[]) => (asked.ids = ids, { data: [], isPending: false, isError: false }),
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
    expect(asked.ids).toEqual(['p50']); // the state of the people on this page only (#3757)
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('link', { name: /Journey person 00/ }));
    expect(screen.getByText('Person checklist')).toBeInTheDocument();
  });
});
