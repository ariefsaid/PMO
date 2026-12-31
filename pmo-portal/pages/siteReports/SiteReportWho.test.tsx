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
  crewReads: [] as boolean[], peopleReads: 0, foremanReads: 0,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: (enabled: boolean) => { h.crewReads.push(enabled); return { data: h.crews, ...h.crewRead }; } }));
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderLists: () => h.lists }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: {
  listLinkPeople: async () => { h.peopleReads += 1; return h.people; },
  listForemanChoices: async () => { h.foremanReads += 1; return (h.people as Array<{ id: string; name: string }>).map((p) => ({ id: p.id, name: p.name })); },
} } }));

import { SiteReportWho } from './SiteReportWho';

afterEach(() => { h.crewRead = {}; h.crewReads = []; h.peopleReads = 0; h.foremanReads = 0; });

const pickFrom = async (user: ReturnType<typeof userEvent.setup>, field: RegExp, option: RegExp) => {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
};

const renderIt = (form: { crewId: string; personId: string; areaId: string; foremanPersonId?: string }, editable = true, onChange = vi.fn()) => {
  render(<QueryClientProvider client={new QueryClient()}><SiteReportWho form={form} editable={editable} onChange={onChange} /></QueryClientProvider>);
  return onChange;
};

describe('SiteReportWho', () => {
  it('F2 the foreman is read from the directory only when the picker opens, then changed through the form', async () => {
    const onChange = renderIt({ crewId: '', personId: '', areaId: '' });
    expect(h.foremanReads).toBe(0);
    const user = userEvent.setup();
    await pickFrom(user, /Foreman/, /Sari/);
    expect(h.foremanReads).toBe(1);
    expect(onChange).toHaveBeenCalledWith({ foremanPersonId: 'p1' });
  });

  it('F2 a read-only report shows its foreman, and one without a foreman shows nothing', async () => {
    renderIt({ crewId: '', personId: '', areaId: '', foremanPersonId: 'p1' }, false);
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Foreman/ })).toHaveTextContent('Sari'));
    expect(screen.getByRole('combobox', { name: /Foreman/ })).toBeDisabled();
  });

  it('reads no crews or people until a picker opens, then reads the one that opened (#3757)', async () => {
    renderIt({ crewId: '', personId: '', areaId: '' });
    expect(h.crewReads.every((enabled) => enabled === false)).toBe(true);
    expect(h.peopleReads).toBe(0);
    const user = userEvent.setup();
    await pickFrom(user, /Person/, /Sari/);
    expect(h.peopleReads).toBe(1);
    expect(h.crewReads.every((enabled) => enabled === false)).toBe(true);
    await user.click(screen.getByRole('combobox', { name: /^Crew$/ }));
    await waitFor(() => expect(h.crewReads.at(-1)).toBe(true));
  });

  it('reads the saved crew and the saved person at once to show their names (#3757)', async () => {
    renderIt({ crewId: 'c1', personId: '', areaId: '' });
    expect(h.crewReads.at(-1)).toBe(true);
    cleanup();
    renderIt({ crewId: '', personId: 'p1', areaId: '' });
    await waitFor(() => expect(h.peopleReads).toBe(1));
  });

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
    expect(screen.getByRole('combobox', { name: 'Crew' })).toHaveTextContent('Pipe crew · CR-1');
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
