import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

/** AC-SRC-006: the work order's own reports, each with its crew. */
const h = vi.hoisted(() => ({ q: { data: undefined as { rows: unknown[] } | undefined, isPending: false, isError: false, refetch: vi.fn() }, calls: [] as unknown[] }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReports: (f: unknown) => { h.calls.push(f); return h.q; } }));

const exported = vi.hoisted(() => ({ columns: [] as Array<{ key: string; header: string; exportOnly?: boolean; exportValue?: (r: unknown) => unknown }> }));
vi.mock('@/src/components/export', () => ({ ExportButton: (p: { columns: typeof exported.columns }) => { exported.columns = p.columns; return <button type="button">Export</button>; } }));

import { SiteReportsSection } from './SiteReportsSection';

const renderIt = () => render(<MemoryRouter><SiteReportsSection workOrderId="w1" /></MemoryRouter>);

describe('SiteReportsSection', () => {
  it('AC-SRC-006 lists this work order\'s reports with their crew and links to each', () => {
    h.q = { data: { rows: [{ id: 'r1', work_date: '2026-03-10', crew_name: 'Pipe crew', author_name: 'Field One', status: 'draft' }, { id: 'r2', work_date: '2026-03-09', crew_name: null, author_name: null, status: 'validated' }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('Bulk decisions are unavailable. Review each item separately.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open reports' })).toHaveAttribute('href', '/site-reports');
    expect(h.calls.at(-1)).toEqual({ workOrderId: 'w1' });
    expect(screen.getByText('Crew Pipe crew')).toBeInTheDocument();
    // Each report stays reachable from the row itself, as it was from the list it replaced (#3282).
    const rowLinks = screen.getAllByRole('link', { name: /Open the report of/ });
    expect(rowLinks).toHaveLength(2);
    expect(rowLinks[0]).toHaveAttribute('href', '/site-reports/r1');
  });

  it('F2 each report of the work order shows its foreman, and a report with none shows a dash', () => {
    h.q = { data: { rows: [{ id: 'r1', work_date: '2026-03-10', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Typist', status: 'draft' }, { id: 'r2', work_date: '2026-03-10', foreman_name: null, crew_name: null, author_name: 'Typist', status: 'draft' }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    const names = screen.getAllByTestId('wo-report-foreman').map((n) => n.textContent);
    expect(names).toEqual(['Budi Foreman', '—']);
  });

  it('F2 a day with two reports is one group with its report count and the total hours and idle time of the rows already read', () => {
    h.q = { data: { rows: [
      { id: 'r1', work_date: '2026-03-10', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Typist', status: 'submitted', total_minutes: 540, idle_minutes: 30 },
      { id: 'r2', work_date: '2026-03-10', foreman_name: 'Sari Foreman', crew_name: null, author_name: 'Typist', status: 'draft', total_minutes: 480, idle_minutes: 15 },
      { id: 'r3', work_date: '2026-03-09', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Typist', status: 'validated', total_minutes: 60, idle_minutes: 0 },
    ] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    const heading = screen.getByRole('button', { name: /2 reports/ });
    expect(heading.closest('tr')).toHaveTextContent('Total time 17h 00m · idle 45 min');
    expect(screen.getByRole('button', { name: /1 report$/ }).closest('tr')).toHaveTextContent('Total time 1h 00m');
    expect(h.calls.at(-1)).toEqual({ workOrderId: 'w1' });
  });

  it('F2 the typist sits under the foreman, also when the report has no foreman, and there is no Author column', () => {
    h.q = { data: { rows: [
      { id: 'r1', work_date: '2026-03-10', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Wati', status: 'draft' },
      { id: 'r2', work_date: '2026-03-09', foreman_name: null, crew_name: null, author_name: 'Sari', status: 'draft' },
    ] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getAllByTestId('wo-report-typed-by').map((n) => n.textContent)).toEqual(['Typed by Wati', 'Typed by Sari']);
    expect(screen.queryByRole('columnheader', { name: 'Author' })).toBeNull();
  });

  it('INV-6 the exported file keeps the author, the foreman and the hours as their own columns', async () => {
    h.q = { data: { rows: [{ id: 'r1', work_date: '2026-03-10', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Wati', status: 'draft', total_minutes: 540 }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    await userEvent.setup().click(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /export & import/i }));
    const byKey = Object.fromEntries(exported.columns.map((c) => [c.key, c]));
    expect(byKey.author_name.exportValue?.(h.q.data!.rows[0])).toBe('Wati');
    expect(byKey.foreman_name.exportValue?.(h.q.data!.rows[0])).toBe('Budi Foreman');
    expect(byKey.total_minutes.exportValue?.(h.q.data!.rows[0])).toBe(540);
    expect(byKey.author_name.exportOnly).toBe(true);
    expect(screen.queryByRole('columnheader', { name: 'Author' })).toBeNull();
  });

  it('F2 the day group shows the weekday, no total when no report has hours, and no Date column while grouped by day', async () => {
    h.q = { data: { rows: [
      { id: 'r1', work_date: '2026-12-30', foreman_name: 'Budi Foreman', crew_name: null, author_name: 'Wati', status: 'draft', total_minutes: null, idle_minutes: 0 },
      { id: 'r2', work_date: '2026-12-30', foreman_name: 'Sari Foreman', crew_name: null, author_name: 'Wati', status: 'draft', total_minutes: null, idle_minutes: 0 },
    ] }, isPending: false, isError: false, refetch: vi.fn() };
    const user = userEvent.setup();
    renderIt();
    const row = screen.getByRole('button', { name: /2 reports/ }).closest('tr')!;
    expect(row).toHaveTextContent('Wednesday, 30 Dec');
    expect(row).not.toHaveTextContent('Total time');
    expect(screen.queryByRole('columnheader', { name: 'Date' })).toBeNull();
    await user.selectOptions(screen.getByLabelText(/group by/i), 'none');
    expect(screen.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
  });

  it('F2 grouped by day, Foreman is the first column and the crew or person column shows only when a report has one', () => {
    const base = { work_date: '2026-03-10', foreman_name: 'Budi Foreman', author_name: 'Wati', status: 'draft' };
    h.q = { data: { rows: [{ id: 'r1', ...base, crew_name: null }] }, isPending: false, isError: false, refetch: vi.fn() };
    const first = renderIt();
    expect(screen.getAllByRole('columnheader')[0]).toHaveTextContent('Foreman');
    expect(screen.queryByRole('columnheader', { name: /Crew or person/ })).toBeNull();
    first.unmount();
    h.q = { data: { rows: [{ id: 'r1', ...base, crew_name: 'Pipe crew' }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    const heads = screen.getAllByRole('columnheader').map((c) => c.textContent);
    expect(heads[0]).toContain('Foreman');
    expect(heads[1]).toContain('Crew or person');
  });

  it('AC-SRC-006 shows the named person on a work-order report', () => {
    h.q = { data: { rows: [{ id: 'r3', work_date: '2026-03-08', crew_name: null, person_name: 'Roster person', author_name: 'Report author', status: 'draft' }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('Person Roster person')).toBeInTheDocument();
    expect(screen.getByText('Typed by Report author')).toBeInTheDocument();
  });

  it('searches and groups the reports on the shared list block, and offers Export (#3282)', async () => {
    h.q = { data: { rows: [
      { id: 'r1', work_date: '2026-03-10', crew_name: 'Pipe crew', author_name: 'Field One', status: 'draft' },
      { id: 'r2', work_date: '2026-03-09', crew_name: 'Civil crew', author_name: 'Field Two', status: 'validated' },
    ] }, isPending: false, isError: false, refetch: vi.fn() };
    const user = userEvent.setup();
    renderIt();

    expect(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /export & import/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Search site reports/i), 'Civil');
    expect(screen.queryByText('Crew Pipe crew')).not.toBeInTheDocument();
    expect(screen.getByText('Crew Civil crew')).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Search site reports/i));
    await user.selectOptions(screen.getByLabelText(/group by/i), 'status');
    expect(screen.getByRole('button', { name: /validated/i })).toBeInTheDocument();
  });

  it('says so when there are none', () => {
    h.q = { data: { rows: [] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('No site reports on this work order yet.')).toBeInTheDocument();
  });

  it('a successful empty answer still reports zero reports', () => {
    h.q = { data: { rows: [] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('0 site reports')).toBeInTheDocument();
  });

  it('a pending read withholds the count, the range and the total', () => {
    h.q = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.queryByText('0 site reports')).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing 0 of 0/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-page-count')).not.toBeInTheDocument();
  });

  it('a failed read withholds the count, the range and the total', () => {
    h.q = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderIt();
    expect(screen.queryByText('0 site reports')).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing 0 of 0/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-page-count')).not.toBeInTheDocument();
  });
});
