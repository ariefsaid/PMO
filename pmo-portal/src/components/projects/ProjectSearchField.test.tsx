import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

const { search } = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { searchPickerOptions: search } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));

import { ProjectSearchField, type ProjectChoice } from './ProjectSearchField';

const p = (id: string, name: string, code: string | null, short_name: string | null = null) => ({ id, name, short_name, code });
const page = (rows: ReturnType<typeof p>[], hasMore = false) => ({ rows, hasMore });

function Harness({ initial = '', selected = null, onValue }: { initial?: string; selected?: ProjectChoice | null; onValue?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  const [picked, setPicked] = useState<ProjectChoice | null>(selected);
  return (
    <ProjectSearchField label="Project" value={value} selected={picked} noneLabel="No project"
      onChange={(id, project) => { setValue(id); setPicked(project); onValue?.(id); }} />
  );
}
const renderField = (props: React.ComponentProps<typeof Harness> = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness {...props} /></QueryClientProvider>,
);

const searchBox = () => screen.findByRole('combobox', { name: /^search /i });
beforeEach(() => { search.mockReset(); });

describe('ProjectSearchField (#3553)', () => {
  it('reads nothing until opened, then one bounded first page', async () => {
    search.mockResolvedValue(page([p('a', 'Alpha Yard', 'A-1')]));
    renderField();
    expect(search).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    await screen.findByRole('option', { name: /Alpha Yard/ });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({ query: '', offset: 0 });
  });

  it('finds a project beyond page one by partial title, picks it by keyboard, returns focus and saves only its id', async () => {
    search.mockImplementation(async ({ query }: { query: string }) =>
      query === 'harb' ? page([p('p-77', 'Harbour Upgrade', 'HB-77')]) : page([p('a', 'Alpha Yard', 'A-1')], true));
    const onValue = vi.fn();
    renderField({ onValue });
    const user = userEvent.setup();
    const trigger = screen.getByRole('combobox', { name: 'Project' });
    await user.click(trigger);
    await user.type(await searchBox(), 'harb');
    const option = await screen.findByRole('option', { name: /Harbour Upgrade/ });
    expect(search).toHaveBeenLastCalledWith({ query: 'harb', offset: 0 });
    expect(screen.queryByRole('option', { name: /Alpha Yard/ })).not.toBeInTheDocument();
    expect(option).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValue).toHaveBeenCalledWith('p-77');
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Harbour Upgrade');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Project' })).toHaveFocus());
  });

  it('tells similar titles apart by code and contractual title, and finds by code', async () => {
    search.mockImplementation(async ({ query }: { query: string }) =>
      page([p('x1', 'Terminal Expansion', 'TE-01', 'Terminal'), p('x2', 'Terminal Expansion Phase 2', 'TE-02', 'Terminal')]
        .filter((r) => !query || (r.code ?? '').toLowerCase().includes(query.toLowerCase()))));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'TerminalTerminal Expansion · TE-01', 'TerminalTerminal Expansion Phase 2 · TE-02',
    ]);
    await user.type(await searchBox(), 'te-02');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(search).toHaveBeenLastCalledWith({ query: 'te-02', offset: 0 });
  });

  it('never lets a late answer to an earlier text replace the current rows', async () => {
    let releaseOld: (v: unknown) => void = () => undefined;
    search.mockImplementation(({ query }: { query: string }) =>
      query === 'ha' ? new Promise((r) => { releaseOld = r; }) : Promise.resolve(page([p('n', 'Harbour New', 'N-1')])));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.type(await searchBox(), 'ha');
    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'ha', offset: 0 }));
    await user.keyboard('r');
    await screen.findByRole('option', { name: /Harbour New/ });
    releaseOld(page([p('old', 'Hangar Old', 'O-1')]));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('option', { name: /Hangar Old/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Harbour New/ })).toBeInTheDocument();
  });

  it('shows loading while the typed text is ahead of the searched text, not the old rows', async () => {
    search.mockImplementation(({ query }: { query: string }) => query ? new Promise(() => undefined) : Promise.resolve(page([p('a', 'Alpha Yard', 'A-1')])));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await screen.findByRole('option', { name: /Alpha Yard/ });
    await user.type(await searchBox(), 'z');
    expect(screen.getByTestId('combo-loading')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Alpha Yard/ })).not.toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    search.mockResolvedValue(page([]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.type(await searchBox(), 'zzz');
    expect(await screen.findByText(/No project matches "zzz"/)).toBeInTheDocument();
  });

  it('offers Retry after a failed read and recovers', async () => {
    search.mockRejectedValueOnce(new Error('down')).mockResolvedValue(page([p('a', 'Alpha Yard', 'A-1')]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('option', { name: /Alpha Yard/ })).toBeInTheDocument();
  });

  it('pages further results with Show more, from the number already loaded', async () => {
    search.mockImplementation(async ({ offset }: { offset: number }) =>
      offset === 0 ? page([p('a', 'Alpha Yard', 'A-1')], true) : page([p('b', 'Bravo Yard', 'B-1')]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('button', { name: 'Show more projects' }));
    expect(await screen.findByRole('option', { name: /Bravo Yard/ })).toBeInTheDocument();
    expect(search).toHaveBeenLastCalledWith({ query: '', offset: 1 });
  });

  it('keeps a saved closed project shown without reading it, clears to the optional no-project choice', async () => {
    const onValue = vi.fn();
    renderField({ initial: 'old', selected: { id: 'old', name: 'Closed Job', short_name: null }, onValue });
    const trigger = screen.getByRole('combobox', { name: 'Project' });
    expect(trigger).toHaveTextContent('Closed Job');
    expect(search).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Clear project' }));
    expect(onValue).toHaveBeenCalledWith('');
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('No project');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Project' })).toHaveFocus());
  });

  it('announces the number of results politely', async () => {
    search.mockResolvedValue(page([p('a', 'Alpha Yard', 'A-1'), p('b', 'Bravo Yard', 'B-1')]));
    renderField();
    await userEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    await screen.findAllByRole('option');
    await waitFor(() => expect(screen.getAllByRole('status').map((n) => n.textContent)).toContain('2 projects found'));
  });
});
