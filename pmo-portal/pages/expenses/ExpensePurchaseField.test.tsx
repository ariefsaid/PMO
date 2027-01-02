import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';

const h = vi.hoisted(() => ({ search: vi.fn(), named: vi.fn(), feature: true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.feature }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ claimPurchaseReads: { search: h.search, named: h.named } }));
import { ExpensePurchaseField, LinePurchase } from './ExpensePurchaseField';

const CABLE = { id: 'p1', number: 'PO-1', title: 'Cable' };
const wrap = (node: React.ReactNode) => render(<QueryClientTestProvider><MemoryRouter>{node}</MemoryRouter></QueryClientTestProvider>);
const Field = ({ start = '', onPick = vi.fn() }: { start?: string; onPick?: (id: string, label: string) => void }) => {
  const [value, setValue] = useState(start);
  return <ExpensePurchaseField projectId="proj-1" value={value} onChange={(id, label) => { setValue(id); onPick(id, label); }} />;
};
beforeEach(() => { vi.clearAllMocks(); h.feature = true; h.search.mockResolvedValue({ rows: [CABLE], hasMore: false }); h.named.mockResolvedValue([CABLE]); });

describe('the purchase of an expense line', () => {
  it('says what the field is for and searches the purchases of the project on the server', async () => {
    const onPick = vi.fn();
    wrap(<Field onPick={onPick} />);
    const field = screen.getByRole('combobox', { name: /Purchase/ });
    expect(field).toHaveAccessibleDescription(/counts once in daily profit/);
    await userEvent.click(field);
    await screen.findByRole('option', { name: /PO-1 · Cable/ });
    expect(h.search).toHaveBeenCalledWith('proj-1', '', 0);
    fireEvent.change(screen.getByPlaceholderText('Search by number or title'), { target: { value: 'cab' } });
    await waitFor(() => expect(h.search).toHaveBeenCalledWith('proj-1', 'cab', 0));
    await userEvent.click(await screen.findByRole('option', { name: /PO-1 · Cable/ }));
    expect(onPick).toHaveBeenCalledWith('p1', 'PO-1 · Cable');
    expect(screen.getByRole('combobox', { name: /Purchase/ })).toHaveTextContent('PO-1 · Cable');
  });
  it('shows the saved purchase by number and title and takes it away', async () => {
    const onPick = vi.fn();
    wrap(<Field start="p1" onPick={onPick} />);
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Purchase/ })).toHaveTextContent('PO-1 · Cable'));
    await userEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(onPick).toHaveBeenCalledWith('', '');
  });
  it('is not offered when the organisation has no purchases', () => {
    h.feature = false;
    wrap(<Field />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(h.search).not.toHaveBeenCalled();
  });
});

describe('the purchase on a saved line', () => {
  it('is a link for a person who can open it, and every line shares one read', async () => {
    h.named.mockResolvedValue([CABLE, { id: 'p2', number: null, title: 'Paint' }]);
    wrap(<><LinePurchase id="p1" ids={['p1', 'p2']} /><LinePurchase id="p2" ids={['p1', 'p2']} /></>);
    expect(await screen.findByRole('link', { name: 'Purchase: PO-1 · Cable' })).toHaveAttribute('href', '/procurement/p1');
    expect(screen.getByRole('link', { name: 'Purchase: Paint' })).toBeInTheDocument();
    expect(h.named).toHaveBeenCalledTimes(1);
  });
  it('names nothing that the person cannot open', async () => {
    h.named.mockResolvedValue([]);
    wrap(<LinePurchase id="p1" ids={['p1']} />);
    expect(await screen.findByText('A purchase that you cannot open')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    await act(async () => {});
  });
});
