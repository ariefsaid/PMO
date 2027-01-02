import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';

/**
 * #3284 role-job: a Quantity Surveyor's own job on /site-reports — find the report waiting on them,
 * narrow the list, and take it away as a spreadsheet. The job role is the built-in one the database
 * admits (`quantity_surveyor` validates by default while no validator roles are set, #2825 RR-3); the
 * access level stays Engineer, as it ships.
 */
const h = vi.hoisted(() => ({
  realRole: 'Engineer',
  builtInRole: 'quantity_surveyor' as string | null,
  validateRoles: [] as string[],
  rows: [] as unknown[],
  hasMore: false,
  queue: [] as unknown[],
  counts: { draft: 1, submitted: 3, returned: 0, validated: 5 } as Record<string, number> | undefined,
  calls: [] as Array<[unknown, number]>,
  crews: [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }] as unknown[],
  exportXlsx: vi.fn(),
}));
// The export reads every page of the filter itself: two windows here, of which the screen holds the first.
vi.mock('@/src/lib/repositories', () => ({
  repositories: { dailySiteReport: { list: async (_filter: unknown, page: number) => (page === 0 ? { rows: h.rows, hasMore: true } : { rows: [h.rows[0]], hasMore: false }),
    steps: async () => ({ checkStep: false, enterRoles: [], checkRoles: [], validateRoles: [], checkerSeesRevenue: false, builtInRolesEnabled: true }) } },
}));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: h.crews }) }));
vi.mock('@/src/hooks/useDailySiteReports', async (importOriginal) => ({
  // The steps hook is the real one, as before it moved into this file.
  ...(await importOriginal<typeof import('@/src/hooks/useDailySiteReports')>()),
  useDailyReportValidateRoles: () => ({ data: h.validateRoles, isPending: false, isError: false }),
  useDailySiteReports: (filter: unknown, page: number) => { h.calls.push([filter, page]); return { data: { rows: h.rows, hasMore: h.hasMore }, isPending: false, isError: false, refetch: vi.fn() }; },
  useDailySiteReportStatusCounts: () => ({ data: h.counts }),
  useDsrValidationQueue: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('./NewSiteReportDialog', () => ({ NewSiteReportDialog: () => <div data-testid="new-dialog" /> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: h.builtInRole } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import SiteReports from './SiteReports';
import { viewMenu, pickView } from '@/src/test/pickView';

const row = (id: string, status: string, crew_name: string | null = null) => ({
  id, work_date: '2026-03-10', work_order_label: `WO ${id}`, author_name: 'Field One', status, crew_name, person_name: null,
});
/** The status choices show once the check setting has answered. */
const statusChoices = () => screen.findByRole('combobox', { name: /^Status$/ });
const renderPage = (url = '/site-reports') => render(
  <QueryClientTestProvider><MemoryRouter initialEntries={[url]}><SiteReports /></MemoryRouter></QueryClientTestProvider>,
);

beforeEach(() => {
  h.realRole = 'Engineer';
  h.builtInRole = 'quantity_surveyor';
  h.validateRoles = [];
  h.rows = [];
  h.hasMore = false;
  h.queue = [];
  h.calls.length = 0;
  h.crews = [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }];
  h.exportXlsx.mockClear();
});

describe('#3284 the Quantity Surveyor finds, filters and exports on /site-reports', () => {
  it('finds the report waiting on them: the Waiting to validate tab counts them and the row says how long it has waited', async () => {
    h.rows = [{ ...row('a', 'submitted', 'Pipe crew'), work_date: '2026-03-01' }];
    renderPage();
    expect(screen.queryByTestId('dsr-queue')).toBeNull();
    await statusChoices();
    const tab = within(viewMenu(/^Status$/)).getByRole('option', { name: /Waiting to validate/ });
    expect(tab).toHaveTextContent('3');
    expect(screen.getByTestId('dsr-waiting')).toHaveTextContent(/\d+ days/);
    expect(screen.getByTestId('dsr-crew')).toHaveTextContent('Crew Pipe crew');
    await pickView(/^Status$/, 'Waiting to validate');
    await waitFor(() => expect(h.calls.at(-1)).toEqual([{ status: 'submitted' }, 0]));
  });

  it('narrows the list by status and by crew, and the read follows the choice', async () => {
    h.rows = [row('a', 'submitted', 'Pipe crew'), row('b', 'draft')];
    renderPage('/site-reports?crew=c1');
    await statusChoices();
    // The status pills are the block's toggle strip; the crew chip rides the address.
    await pickView(/^Status$/, 'Waiting to validate');
    await waitFor(() => expect(h.calls.at(-1)).toEqual([{ status: 'submitted', crewId: 'c1' }, 0]));
  });

  it('exports the reports on screen as a spreadsheet, carrying the columns the list shows', async () => {
    h.rows = [row('a', 'submitted', 'Pipe crew'), row('b', 'draft')];
    renderPage();
    // One Export & import menu in the header; the loaded-rows Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string; exportValue?: (r: unknown) => unknown }>, string];
    expect(rows).toHaveLength(3); // the two on screen and the one on the next page
    expect(entity).toBe('Site reports');
    expect(columns.map((c) => c.key)).toEqual(['workOrder', 'date', 'crew', 'foreman', 'author', 'status', 'waiting']);
    expect(columns[0].exportValue?.(row('a', 'submitted'))).toBe('WO a');
  });
});
