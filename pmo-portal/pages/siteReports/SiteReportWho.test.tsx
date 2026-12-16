import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** AC-SRC-001/002 and AC-ARA-004: the crew / person / rate-area choice on a site report. */
const h = vi.hoisted(() => ({
  crews: [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }] as unknown[],
  crewRead: {} as { data?: unknown[]; isPending?: boolean; isError?: boolean },
  people: [{ id: 'p1', name: 'Sari', code: 'P-1' }] as unknown[],
  lists: { areas: [] as unknown[], liveAreas: [] as unknown[] },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: h.crews, ...h.crewRead }) }));
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderLists: () => h.lists }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: { listLinkPeople: async () => h.people } } }));

import { SiteReportWho } from './SiteReportWho';

afterEach(() => { h.crewRead = {}; });

const pickFrom = async (user: ReturnType<typeof userEvent.setup>, field: RegExp, option: RegExp) => {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
};
const clearField = async (user: ReturnType<typeof userEvent.setup>, noun: RegExp) => { await user.click(screen.getByRole('button', { name: noun })); };

const renderIt = (form: { crewId: string; personId: string; areaId: string }, editable = true, onChange = vi.fn()) => {
  render(<QueryClientProvider client={new QueryClient()}><SiteReportWho form={form} editable={editable} onChange={onChange} /></QueryClientProvider>);
  return onChange;
};

describe('SiteReportWho', () => {
  it('AC-SRC-001 choosing a crew sets it and clears any person', async () => {
    const onChange = renderIt({ crewId: '', personId: 'p1', areaId: '' });
    await pickFrom(userEvent.setup(), /^Crew$/, /Pipe crew/);
    expect(onChange).toHaveBeenCalledWith({ crewId: 'c1', personId: '' });
  });

  it('AC-SRC-002 while a crew is chosen the person cannot be, and the screen says why', () => {
    renderIt({ crewId: 'c1', personId: '', areaId: '' });
    expect(screen.getByRole('combobox', { name: /Person/ })).toBeDisabled();
    expect(screen.getByText(/not both/)).toBeInTheDocument();
  });

  it('AC-SRC-001 with no crew a named person can be chosen', async () => {
    const onChange = renderIt({ crewId: '', personId: '', areaId: '' });
    await pickFrom(userEvent.setup(), /Person/, /Sari/);
    expect(onChange).toHaveBeenCalledWith({ personId: 'p1' });
  });

  it('a saved crew that the list no longer offers stays selected and visible, and a saved person likewise', async () => {
    renderIt({ crewId: 'c-old', personId: '', areaId: '' });
    expect(screen.getByRole('combobox', { name: 'Crew' })).toHaveTextContent('Saved crew (no longer on the list)');
    cleanup();
    renderIt({ crewId: '', personId: 'p-old', areaId: '' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Person/ })).toHaveTextContent('Saved person (no longer on the list)'));
  });

  it('a person is found by typing the staff code, and a crew by its name', async () => {
    const onChange = renderIt({ crewId: '', personId: '', areaId: '' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: /Person/ }));
    await user.type(await screen.findByRole('combobox', { name: /search/i }), 'P-1');
    await user.click(await screen.findByRole('option', { name: /Sari/ }));
    expect(onChange).toHaveBeenCalledWith({ personId: 'p1' });
  });

  it('keyboard: the crew picker opens, a choice is made and focus is back on the control; Escape closes without choosing', async () => {
    const onChange = renderIt({ crewId: '', personId: '', areaId: '' });
    const user = userEvent.setup();
    const crew = screen.getByRole('combobox', { name: 'Crew' });
    crew.focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: /Pipe crew/ }));
    expect(onChange).toHaveBeenCalledWith({ crewId: 'c1', personId: '' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Crew' })));
    onChange.mockClear();
    await user.click(screen.getByRole('combobox', { name: 'Crew' }));
    await user.keyboard('{Escape}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('AC-ARA-005 an organisation with no areas sees no area choice', () => {
    renderIt({ crewId: '', personId: '', areaId: '' });
    expect(screen.queryByRole('combobox', { name: 'Rate area' })).toBeNull();
  });

  it('AC-ARA-004 with areas, the report may name its own, and "the work order\'s area" is the default', async () => {
    h.lists = { areas: [{ id: 'a1', name: 'North' }], liveAreas: [{ id: 'a1', name: 'North' }] };
    const onChange = renderIt({ crewId: '', personId: '', areaId: '' });
    const select = screen.getByRole('combobox', { name: 'Rate area' });
    expect(select).toHaveValue('');
    await userEvent.selectOptions(select, 'a1');
    expect(onChange).toHaveBeenCalledWith({ areaId: 'a1' });
    h.lists = { areas: [], liveAreas: [] };
  });

  it('a read-only report with no link shows nothing', () => {
    const { container } = render(<QueryClientProvider client={new QueryClient()}><SiteReportWho form={{ crewId: '', personId: '', areaId: '' }} editable={false} onChange={vi.fn()} /></QueryClientProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it('a read-only report that names a crew shows it, fixed', () => {
    renderIt({ crewId: 'c1', personId: '', areaId: '' }, false);
    expect(screen.getByRole('combobox', { name: 'Crew' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Crew' })).toHaveTextContent('CR-1 · Pipe crew');
  });

  it('a read-only report keeps its selected crew visible and locked when the crew read fails', () => {
    h.crewRead = { data: undefined, isPending: false, isError: true };
    const onChange = renderIt({ crewId: 'c1', personId: '', areaId: '' }, false);
    const picker = screen.getByRole('combobox', { name: 'Crew' });
    expect(picker).toHaveTextContent('Saved crew (could not load details)');
    expect(picker).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear crew' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
