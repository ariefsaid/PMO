import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

/** AC-SRC-006: the work order's own reports, each with its crew. */
const h = vi.hoisted(() => ({ q: { data: undefined as { rows: unknown[] } | undefined, isPending: false, isError: false, refetch: vi.fn() }, calls: [] as unknown[] }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReports: (f: unknown) => { h.calls.push(f); return h.q; } }));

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

  it('AC-SRC-006 shows the named person on a work-order report', () => {
    h.q = { data: { rows: [{ id: 'r3', work_date: '2026-03-08', crew_name: null, person_name: 'Roster person', author_name: 'Report author', status: 'draft' }] }, isPending: false, isError: false, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('Person Roster person')).toBeInTheDocument();
    expect(screen.getByText('Report author')).toBeInTheDocument();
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
