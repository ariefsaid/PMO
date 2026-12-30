import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ClearancePage from './Clearance';

const people = Array.from({ length: 120 }, (_, i) => ({ id: `p${i}`, name: i === 105 ? 'Sample Wanderer' : `Journey person ${String(i).padStart(3, '0')}`, code: `P-${String(i).padStart(3, '0')}` }));
const seen = vi.hoisted(() => ({ page: [] as { page: number; pageSize: number; search?: string }[], ids: undefined as string[] | undefined, dueIds: undefined as string[] | undefined, fail: false }));
vi.mock('@/src/hooks/usePeople', () => ({
  usePeoplePage: (input: { page: number; pageSize: number; search?: string }) => {
    seen.page.push(input);
    if (seen.fail) return { data: undefined, isPending: false, isError: true, isPlaceholderData: false, refetch: vi.fn() };
    const needle = (input.search ?? '').toLowerCase();
    const hits = people.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle));
    return { data: { rows: hits.slice((input.page - 1) * input.pageSize, input.page * input.pageSize), total: hits.length }, isPending: false, isError: false, isPlaceholderData: false };
  },
}));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: [], isPending: false, isError: false }),
  useClearanceSummary: (ids?: string[]) => (seen.ids = ids, { data: [], isPending: false, isError: false }),
  useClearanceDue: (ids?: string[]) => (seen.dueIds = ids, { data: [], isPending: false, isError: false }),
  useClearanceItemMutations: () => ({ update: { mutateAsync: vi.fn() } }),
}));
const off = vi.hoisted(() => ({ on: true }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: off.on, isPending: false, isError: false }) }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const Where = () => <p data-testid="where">{useLocation().search}</p>;
const open = (url = '/clearance') => render(<ToastProvider><MemoryRouter initialEntries={[url]}>
  <Where />
  <Routes><Route path="/clearance" element={<ClearancePage />} /></Routes>
</MemoryRouter></ToastProvider>);

describe('Clearance people search (#3851)', () => {
  beforeEach(() => { seen.page = []; seen.ids = undefined; seen.fail = false; off.on = true; });

  it('passes the typed text to the people read after 250 ms, resets the page and reads checklist state of the matches only', async () => {
    open('/clearance?page=2&pageSize=50');
    const user = userEvent.setup();
    const box = screen.getByRole('searchbox', { name: 'Search people' });
    await user.type(box, 'wanderer');
    expect(seen.page.some((c) => c.search === 'wanderer')).toBe(false); // not before the pause
    await waitFor(() => expect(seen.page.at(-1)).toMatchObject({ search: 'wanderer', page: 1 }));
    // The read is recorded while React draws; the address shows once that draw is on the page.
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('q=wanderer'));
    expect(screen.getByTestId('where').textContent).not.toContain('page=');
    expect(await screen.findByRole('link', { name: /Sample Wanderer/ })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /P-\d+/ })).toHaveLength(1);
    expect(seen.ids).toEqual(['p105']);
    expect(seen.dueIds).toEqual(['p105']);
    expect(screen.getByText('1 of 120 people match')).toBeInTheDocument();
  });

  it('says only how many match when the screen opened with a search already in the address', async () => {
    open('/clearance?q=wanderer');
    expect(await screen.findByText('1 person matches')).toBeInTheDocument();
  });

  it('marks the matched text in the name and the code', async () => {
    open('/clearance?q=wand');
    await screen.findByRole('link', { name: /Sample Wanderer/ });
    expect(Array.from(document.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['Wand']);
  });

  it('marks the matched text in the code', async () => {
    open('/clearance?q=P-105');
    await screen.findByRole('link', { name: /Sample Wanderer/ });
    expect(Array.from(document.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['P-105']);
  });

  it('fills the field from ?q= in the address', () => {
    open('/clearance?q=wand');
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveValue('wand');
    expect(seen.page.at(-1)).toMatchObject({ search: 'wand' });
  });

  it('shows the no-match message with a clear button that keeps the text until used', async () => {
    open('/clearance?q=zzzz');
    const user = userEvent.setup();
    expect(await screen.findByText(/No people for “zzzz”/)).toBeInTheDocument();
    expect(screen.queryByText('No people in the register')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveValue('zzzz');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(seen.page.at(-1)).toMatchObject({ search: '' }));
    expect(await screen.findAllByRole('link', { name: /P-\d+/ })).toHaveLength(50);
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveValue('');
  });

  it('keeps the search text when the read fails', () => {
    seen.fail = true;
    open('/clearance?q=abc');
    expect(screen.getByText('The people could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveValue('abc');
  });

  it('draws no search while the setting is off', () => {
    off.on = false;
    open('/clearance');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });
});
