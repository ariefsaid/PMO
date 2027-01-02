import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** #3857 — the shared crew picker shows head count and free or busy, free crews first, and never claims a crew is free when the read failed. */
const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, calls: [] as unknown[][], refetch: vi.fn() }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrewAvailability: (...a: unknown[]) => { h.calls.push(a); return h.q; } }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-29' }));
import { CrewChoice } from './CrewChoice';

const crews = [
  { id: 'c7', code: 'C-07', name: 'Cakra Crew' }, { id: 'c11', code: 'C-11', name: 'Mitra Crew' },
  { id: 'c4', code: 'C-04', name: 'Bahari Crew' }, { id: 'c2', code: 'C-02', name: 'Delta Crew' },
];
const settled = { isPending: false, isError: false, isFetched: true, isFetching: false, failureCount: 0, refetch: h.refetch };
const data = {
  c7: { people: 8, busy: { name: 'WO-1042', until: '2027-01-20' } }, c11: { people: 1, busy: { name: null, until: null } }, c4: { people: 6, busy: null },
};
const range = { from: '2027-01-05', to: null };
const open = async (props: Partial<React.ComponentProps<typeof CrewChoice>> = {}) => {
  const onChange = vi.fn();
  render(<CrewChoice label="Crew" crews={crews} value="" onChange={onChange} availableOn={range} {...props} />);
  await userEvent.click(screen.getByRole('combobox', { name: 'Crew' }));
  return onChange;
};

describe('CrewChoice availability (#3857)', () => {
  // The organisation day is 29 Dec 2026, and a day in the current year shows without its year.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T05:00:00Z') }); h.calls = []; h.refetch.mockClear(); h.q = { ...settled, data }; });
  afterEach(() => { vi.useRealTimers(); });

  it('lists free crews first, each with free or busy and its head count', async () => {
    await open();
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Bahari Crew · C-04Free · 6 people', 'Delta Crew · C-02Free · No people placed',
      'Cakra Crew · C-07Busy on WO-1042 to 20 Jan 2027 · 8 people', 'Mitra Crew · C-11Busy on another work order, no end date · 1 person',
    ]);
    expect(options[0]).toHaveAccessibleName('Bahari Crew · C-04');
    expect(options[0]).toHaveAccessibleDescription('Free · 6 people');
  });
  it('asks for the dates of the form, and only while the list is open', async () => {
    render(<CrewChoice label="Crew" crews={crews} value="" onChange={vi.fn()} availableOn={range} />);
    expect(h.calls.at(-1)).toEqual(['2027-01-05', null, false]);
    await userEvent.click(screen.getByRole('combobox', { name: 'Crew' }));
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['2027-01-05', null, true]));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['2027-01-05', null, false]));
  });
  it('shows today where the caller has no dates, and the start day alone while the end is before it', async () => {
    const { rerender } = render(<CrewChoice label="Crew" crews={crews} value="" onChange={vi.fn()} availableOn="today" />);
    expect(h.calls.at(-1)?.slice(0, 2)).toEqual(['2026-12-29', '2026-12-29']);
    rerender(<CrewChoice label="Crew" crews={crews} value="" onChange={vi.fn()} availableOn={{ from: '2027-01-05', to: '2027-01-01' }} />);
    expect(h.calls.at(-1)?.slice(0, 2)).toEqual(['2027-01-05', '2027-01-05']);
    rerender(<CrewChoice label="Crew" crews={crews} value="" onChange={vi.fn()} availableOn={{ from: '', to: null }} />);
    expect(h.calls.at(-1)?.slice(0, 2)).toEqual(['2026-12-29', null]);
  });
  it('a busy crew can still be chosen by its code, storing the crew id', async () => {
    const onChange = await open();
    await userEvent.type(await screen.findByRole('combobox', { name: /^Search crew/ }), 'C-07');
    await userEvent.click(await screen.findByRole('option', { name: 'Cakra Crew · C-07' }));
    expect(onChange.mock.calls[0][0]).toBe('c7');
  });
  it('a failed read lists every crew as unknown, never free, and offers Retry', async () => {
    h.q = { ...settled, data: undefined, isError: true };
    await open();
    expect(await screen.findByText('Availability could not be loaded. Crews are listed without it.')).toBeInTheDocument();
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(4);
    options.forEach((o) => { expect(o).toHaveTextContent('Availability unknown'); expect(o).not.toHaveTextContent('Free'); });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalledOnce();
  });
  it('waits for the first answer instead of showing a crew as free or unknown', async () => {
    h.q = { ...settled, data: undefined, isPending: true, isFetched: false, isFetching: true };
    await open();
    expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
    expect(screen.queryByRole('option')).toBeNull();
  });
  it('without availableOn it stays the plain picker and reads nothing', async () => {
    await open({ availableOn: undefined });
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent(/^Cakra Crew · C-07$/);
    expect(h.calls).toEqual([]);
  });
});
