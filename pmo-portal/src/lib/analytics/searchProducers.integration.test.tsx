// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { AnalyticsConfig } from './config';

const sink = vi.hoisted(() => ({
  init: vi.fn(), capture: vi.fn(), identify: vi.fn(), register: vi.fn(), reset: vi.fn(),
  captureException: vi.fn(), opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn(),
}));
vi.mock('posthog-js', () => ({ default: sink }));
vi.mock('react-router', async (importOriginal) => ({ ...await importOriginal(), useNavigate: () => vi.fn() }));
vi.mock('@/src/hooks/useDeliveryRecordSearch', () => ({
  useDeliveryRecordSearch: () => ({ items: [], isFetching: false, isError: false, hasMore: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useReferenceRecordSearch', () => ({
  useReferenceRecordSearch: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }),
}));

import { analyticsClient } from './client';
import { SearchMini } from '@/src/components/templates/table/TableControls';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields/Combobox';
import { CompanyChoice } from '@/src/components/companies/CompanyChoice';
import { CommandPalette, type PaletteItem } from '@/src/components/shell/CommandPalette';

const config: AnalyticsConfig = {
  enabled: true, demoMode: false, replayAndAutocapture: false, posthogKey: 'ph_test',
  posthogHost: 'https://events.invalid', appEnv: 'test', isProd: false, demoAudience: 'internal', demoAccount: 'local',
};
const SECRET = 'Zq-secret-name';
const OPTIONS: ComboboxOption[] = [{ value: 'rec-1', label: `${SECRET} Ltd` }, { value: 'rec-2', label: 'Other Co' }];

const events = (name: string) => sink.capture.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);
const noLeak = () => expect(JSON.stringify(sink.capture.mock.calls)).not.toMatch(/Zq-secret|rec-1|Other Co|nomatch/);

beforeEach(async () => {
  Object.values(sink).forEach((fn) => fn.mockReset());
  localStorage.clear();
  analyticsClient.__resetForTests();
  analyticsClient.init(config);
  await analyticsClient.ready();
  sink.capture.mockClear();
});
afterEach(() => { analyticsClient.__resetForTests(); vi.useRealTimers(); });

describe('shared search producers reach the analytics sink with bounded payloads', () => {
  it('table search: one outcome per intent, Enter after debounce adds nothing, unknown stays unknown', () => {
    vi.useFakeTimers();
    const Wrapper: React.FC<{ count?: number }> = ({ count }) => {
      const [v, setV] = React.useState('');
      return <SearchMini aria-label="s" value={v} onChange={(e) => setV(e.target.value)}
        searchSurface="companies-list" module="companies" resultCount={count} />;
    };
    const { rerender } = render(<Wrapper count={0} />);
    const input = screen.getByLabelText('s');
    fireEvent.change(input, { target: { value: 'nomatch' } });
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(events('search_outcome')).toEqual([
      { search_surface: 'companies-list', module: 'companies', result_state: 'no_matches', result_count: 0 },
    ]);
    expect(events('search_used')).toHaveLength(1);

    rerender(<Wrapper count={undefined} />);
    fireEvent.change(input, { target: { value: 'nomatch2' } });
    act(() => { vi.advanceTimersByTime(500); });
    expect(events('search_outcome')[1]).toEqual(
      { search_surface: 'companies-list', module: 'companies', result_state: 'unknown_count' },
    );
    noLeak();
  });

  it('table search without a declared surface emits nothing', () => {
    vi.useFakeTimers();
    render(<SearchMini aria-label="s" value="abc" onChange={() => {}} resultCount={2} />);
    act(() => { vi.advanceTimersByTime(600); });
    expect(sink.capture).not.toHaveBeenCalled();
  });

  it('combobox: failed outcome, one explicit retry, then matches and one selection', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const loadOptions = vi.fn(() => (++calls === 1 ? Promise.reject(new Error('x')) : Promise.resolve(OPTIONS)));
    render(<Combobox label="Client" value={null} onChange={() => {}} loadOptions={loadOptions}
      searchSurface="companies-list" module="companies" />);
    await user.click(screen.getByRole('combobox', { name: 'Client' }));
    await screen.findByRole('button', { name: /Retry/ });
    expect(events('search_outcome')).toEqual([
      { search_surface: 'companies-list', module: 'companies', result_state: 'failed' },
    ]);
    expect(events('search_retried')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(events('search_retried')).toEqual([{ search_surface: 'companies-list', module: 'companies' }]);
    await screen.findByRole('option', { name: new RegExp(SECRET) });
    // no query typed: a ready list is not a search result, so still one outcome
    expect(events('search_outcome')).toHaveLength(1);

    await user.type(screen.getByRole('combobox', { name: /search/i }), 'Zq');
    await waitFor(() => expect(events('search_outcome')).toHaveLength(2), { timeout: 2000 });
    expect(events('search_outcome')[1]).toEqual(
      { search_surface: 'companies-list', module: 'companies', result_state: 'matches', result_count: 1 },
    );
    await user.click(screen.getByRole('option', { name: new RegExp(SECRET) }));
    expect(events('search_result_selected')).toEqual([{ search_surface: 'companies-list', module: 'companies' }]);
    noLeak();
  });

  it('combobox with an undeclared surface emits nothing', async () => {
    const user = userEvent.setup();
    render(<Combobox label="Client" value={null} onChange={() => {}} loadOptions={() => Promise.reject(new Error('x'))} />);
    await user.click(screen.getByRole('combobox', { name: 'Client' }));
    await screen.findByRole('button', { name: /Retry/ });
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(sink.capture).not.toHaveBeenCalled();
  });

  it('command palette: failed outcome once, explicit retry, no-matches, selection', async () => {
    const run = vi.fn();
    const items: PaletteItem[] = [{ id: 'nav-sales', group: 'Navigate', title: 'Sales Pipeline', icon: 'pipe', run }];
    const onRetry = vi.fn();
    const { rerender } = render(<CommandPalette open items={items} onClose={vi.fn()} error onRetry={onRetry} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole('combobox'), 'ab');
    await waitFor(() => expect(events('search_outcome')).toHaveLength(1), { timeout: 2000 });
    expect(events('search_outcome')[0]).toEqual(
      { search_surface: 'command-palette', module: 'shell', result_state: 'failed' },
    );
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(events('search_retried')).toEqual([{ search_surface: 'command-palette', module: 'shell' }]);

    rerender(<CommandPalette open items={items} onClose={vi.fn()} onRetry={onRetry} />);
    await waitFor(() => expect(events('search_outcome')).toHaveLength(2), { timeout: 2000 });
    expect(events('search_outcome')[1]).toEqual(
      { search_surface: 'command-palette', module: 'shell', result_state: 'no_matches', result_count: 0 },
    );
    await user.clear(screen.getByRole('combobox'));
    await user.type(screen.getByRole('combobox'), 'sales');
    await waitFor(() => expect(events('search_outcome')).toHaveLength(3), { timeout: 2000 });
    expect(events('search_outcome')[2]).toEqual(
      { search_surface: 'command-palette', module: 'shell', result_state: 'matches', result_count: 1 },
    );
    await user.click(screen.getByText('Sales Pipeline'));
    expect(events('search_result_selected')).toEqual([{ search_surface: 'command-palette', module: 'shell' }]);
    expect(events('search_outcome')).toHaveLength(3);
  });

  it('shared CompanyChoice declares its own picker identity end to end', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onChange = vi.fn();
    const companies = [{ id: 'co-77', name: `${SECRET} Ltd` }, { id: 'co-78', name: 'Other Co' }];
    const props = { label: 'Client', companies, value: '', onChange, noun: 'company', onRetry };
    const { rerender } = render(<CompanyChoice {...props} status="error" />);
    await user.click(screen.getByRole('combobox', { name: 'Client' }));
    await screen.findByRole('button', { name: /Retry/ });
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(events('search_retried')).toEqual([{ search_surface: 'company-picker', module: 'companies' }]);
    rerender(<CompanyChoice {...props} />);
    await user.type(await screen.findByRole('combobox', { name: /search/i }), 'Zq');
    await waitFor(() => expect(events('search_outcome')).toHaveLength(2), { timeout: 2000 });
    expect(events('search_outcome')).toEqual([
      { search_surface: 'company-picker', module: 'companies', result_state: 'failed' },
      { search_surface: 'company-picker', module: 'companies', result_state: 'matches', result_count: 1 },
    ]);
    await user.click(screen.getByRole('option', { name: new RegExp(SECRET) }));
    expect(events('search_result_selected')).toEqual([{ search_surface: 'company-picker', module: 'companies' }]);
    expect(JSON.stringify(sink.capture.mock.calls)).not.toMatch(/co-77|Zq/);
  });

  it('opt-out emits nothing', async () => {
    analyticsClient.optOut();
    vi.useFakeTimers();
    render(<SearchMini aria-label="s" value="abc" onChange={() => {}} searchSurface="companies-list" module="companies" resultCount={2} />);
    act(() => { vi.advanceTimersByTime(600); });
    expect(sink.capture).not.toHaveBeenCalled();
  });
});
