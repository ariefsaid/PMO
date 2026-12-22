import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';

/** #2596 FR-DSF-011..013: hidden figures say why and never read 0; a count opens the rows behind it. */
const h = vi.hoisted(() => ({ summary: null as unknown, count: { data: 7 as number | undefined, isPending: false, isError: false, refetch: vi.fn() }, kinds: [] as unknown[], projects: [] as Array<string | null>, enabled: { data: true as boolean | undefined, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useIncidents', () => ({ useOpenIncidentCount: () => h.count }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: { incidents: true } }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.enabled }));
vi.mock('@/src/hooks/useSafetyTargets', () => ({ useSafetyTargets: () => ({ data: { workedMinutes: 1800, safeMinutes: null, lostTimeIncidents: 0 }, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useSafetyDays', () => ({
  useSafetySummary: (project: string | null) => { h.projects.push(project); return { data: h.summary, isPending: false, isError: false, refetch: vi.fn() }; },
  useSafetySummaryDetail: (kind: string | null) => { h.kinds.push(kind); return { data: [{ date: '2026-03-12', work_order_id: 'w1', ref_id: null, label: '3' }], isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'p1', name: 'Pipeline', short_name: null, code: 'PL-1' }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }), useProjectIdentitiesByIds: () => ({ data: {}, isError: false, isFetching: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));

import SafetySummary from './SafetySummary';

const base = { month: '2026-03-01', timezone: 'Asia/Jakarta', projectId: null, workedMinutes: 1200, safeMinutes: 600, lostTimeIncidents: 1, recordableIncidents: 0, nearMisses: 2, toolboxTalks: 4, completeDays: 3, daysWithoutRecord: 1, hidden: {} };
const renderAt = (url = '/safety') => render(<MemoryRouter initialEntries={[url]}><SafetySummary /></MemoryRouter>);
beforeEach(() => { h.count.data = 7; h.count.isPending = false; h.count.isError = false; h.enabled.data = true; h.enabled.isError = false; h.summary = base; h.kinds.length = 0; h.projects.length = 0; });

describe('SafetySummary', () => {
  it('retries a failed module setting instead of saying safety is disabled', async () => {
    h.enabled.data = undefined;
    h.enabled.isError = true;
    renderAt();
    expect(screen.queryByText(/Safety records are turned off/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.enabled.refetch).toHaveBeenCalled();
  });
  it('shows the open incident count and list link before figures', () => {
    renderAt();
    const link = screen.getByRole('link', { name: /open incidents/i });
    expect(link).toHaveTextContent('7');
    expect(link).toHaveAttribute('href', '/incidents');
    expect(link.compareDocumentPosition(screen.getByTestId('safety-figures')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('isolates a failed count and retries it', async () => {
    h.count.data = undefined; h.count.isError = true;
    renderAt();
    expect(screen.getByTestId('safety-figures')).toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('safety-open-incidents')).getByRole('button', { name: /retry/i }));
    expect(h.count.refetch).toHaveBeenCalled();
  });
  it('holds an unknown count while loading', () => {
    h.count.data = undefined; h.count.isPending = true;
    renderAt();
    expect(screen.getByTestId('safety-open-incidents')).not.toHaveTextContent('0');
    expect(screen.getByTestId('safety-figures')).toBeInTheDocument();
  });
  it('renders inside the list page template', () => {
    renderAt();
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('Safety summary');
    expect(within(screen.getByTestId('list-page-header')).getByTestId('safety-client-view')).toBeInTheDocument();
  });
  it('shows hours as hours (minutes only when there are some) and the counts as counts', () => {
    renderAt();
    expect(screen.getByTestId('safety-figure-workedMinutes')).toHaveTextContent('20 h');
    expect(screen.getByTestId('safety-figure-safeMinutes')).toHaveTextContent('10 h');
    expect(screen.getByTestId('safety-figure-toolboxTalks')).toHaveTextContent('4');
    // The month control heads the strip; the joined figures follow it.
    expect(screen.getByLabelText('Month').compareDocumentPosition(screen.getByTestId('safety-figures')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('safety-position').firstElementChild).toHaveClass('min-[900px]:grid-cols-6');
  });

  it('groups the hub as waits, off track, position: only incident figures above zero sit under off track', () => {
    renderAt();
    const ids = (root: Element) => Array.from(root.querySelectorAll('[data-testid^="safety-figure-"]')).map((el) => el.getAttribute('data-testid'));
    const off = screen.getByTestId('safety-off-track');
    const position = screen.getByTestId('safety-position');
    expect(ids(off)).toEqual(['safety-figure-lostTimeIncidents', 'safety-figure-nearMisses']);
    expect(ids(position)).toEqual(['workedMinutes', 'safeMinutes', 'toolboxTalks', 'completeDays', 'daysWithoutRecord'].map((key) => `safety-figure-${key}`));
    // The zero incident figure is not drawn as an alert at all.
    expect(screen.queryByTestId('safety-figure-recordableIncidents')).toBeNull();
    const labels = ['safety-open-incidents', 'group-label-off-track', 'safety-off-track', 'group-label-position', 'safety-position'].map((id) => screen.getByTestId(id));
    labels.slice(1).forEach((el, i) => expect(labels[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(screen.getByTestId('group-label-off-track')).toHaveTextContent('Off track');
    expect(screen.getByTestId('group-label-position')).toHaveTextContent('Position');
  });

  it('with no incident above zero, off track is one calm line and no zero figure', () => {
    h.summary = { ...base, lostTimeIncidents: 0, recordableIncidents: 0, nearMisses: 0 };
    renderAt();
    expect(screen.getByTestId('safety-off-track')).toHaveTextContent('No incidents recorded this month.');
    for (const key of ['lostTimeIncidents', 'recordableIncidents', 'nearMisses']) expect(screen.queryByTestId(`safety-figure-${key}`)).toBeNull();
  });

  it('an unknown incident figure still shows its dash under off track, never a zero', () => {
    h.summary = { ...base, nearMisses: null, hidden: { nearMisses: 'no safety records this month' } };
    renderAt();
    expect(within(screen.getByTestId('safety-off-track')).getByTestId('safety-figure-nearMisses')).toHaveTextContent('—');
  });

  it('with no open incident, the waiting block is one calm line linking to the incident list', () => {
    h.count.data = 0;
    renderAt();
    const line = screen.getByTestId('safety-open-incidents');
    expect(line.tagName).toBe('P');
    expect(line).toHaveTextContent('No open incidents.');
    expect(within(line).getByRole('link', { name: 'All incidents' })).toHaveAttribute('href', '/incidents');
  });

  it('the client view keeps every figure in one flat grid, nonzero incidents first', () => {
    renderAt('/safety?view=client');
    const order = Array.from(screen.getByTestId('safety-figures').querySelectorAll('[data-testid^="safety-figure-"]')).map((el) => el.getAttribute('data-testid'));
    expect(order).toEqual(['lostTimeIncidents', 'nearMisses', 'workedMinutes', 'safeMinutes', 'recordableIncidents', 'toolboxTalks', 'completeDays', 'daysWithoutRecord'].map((key) => `safety-figure-${key}`));
    expect(screen.queryByTestId('group-label-off-track')).toBeNull();
  });

  it('keeps a long hour figure on one line and its rows action below the figure', () => {
    h.summary = { ...base, safeMinutes: 105738720, daysWithoutRecord: 3001 };
    renderAt();
    const figure = screen.getByTestId('safety-figure-safeMinutes');
    expect(figure.closest('.whitespace-nowrap')).not.toBeNull();
    const count = screen.getByTestId('safety-figure-daysWithoutRecord');
    // The action sits below the figure, outside its scrolling line, so a long figure never pushes it out of view.
    expect(screen.getByTestId('safety-drill-daysWithoutRecord')).toBeInTheDocument();
    expect(count).not.toContainElement(screen.getByTestId('safety-drill-daysWithoutRecord'));
    expect(count.closest('[data-kpi-figure]')).not.toContainElement(screen.getByTestId('safety-drill-daysWithoutRecord'));
  });

  it('shows configured targets beside figures, including zero, and leaves unset targets unlabelled', () => {
    renderAt();
    expect(screen.getByTestId('safety-target-workedMinutes')).toHaveTextContent('Organisation target: 30 h');
    expect(screen.getByTestId('safety-target-lostTimeIncidents')).toHaveTextContent('Organisation target: 0');
    expect(screen.queryByTestId('safety-target-safeMinutes')).toBeNull();
  });

  it('AC-DSF-012 a figure that cannot be computed is hidden with its reason, not shown as 0', async () => {
    h.summary = { ...base, workedMinutes: null, safeMinutes: null, hidden: { workedMinutes: 'no locked or approved attendance in this month', safeMinutes: 'no attendance to count from' } };
    renderAt();
    expect(screen.getByTestId('safety-figure-workedMinutes')).toHaveTextContent('—');
    expect(screen.getByTestId('safety-figure-workedMinutes')).not.toHaveTextContent('0 h');
    const line = screen.getByTestId('safety-hidden');
    // The line names each figure, its reason and the fix link, with no Why button.
    expect(line).toHaveTextContent('2 figures hidden: Worked hours, Safe hours. No locked or approved attendance in this month. No attendance to count from');
    expect(line.querySelector('summary')).toHaveTextContent('2 figures hidden · Why');
    expect(within(line).getByRole('link', { name: 'Open timesheets' })).toHaveAttribute('href', '/timesheets');
  });

  it('AC-DSF-016 opening a count lists the rows behind it', async () => {
    renderAt();
    await userEvent.click(screen.getByTestId('safety-drill-daysWithoutRecord'));
    const panel = screen.getByTestId('safety-detail');
    expect(within(panel).getAllByTestId('safety-detail-row')).toHaveLength(1);
    const table = within(panel).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Date', 'Record', 'Work order']);
    expect(within(table).getByRole('link', { name: 'Work order' })).toHaveAttribute('href', '/work-orders/w1');
    expect(h.kinds.at(-1)).toBe('days_without_record');
  });

  it('#3554 the project picker starts on All projects, narrows to one project and clears back to all', async () => {
    const user = userEvent.setup();
    renderAt();
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('All projects');
    expect(h.projects.at(-1)).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('option', { name: /Pipeline/ }));
    expect(h.projects.at(-1)).toBe('p1');
    await user.click(screen.getByRole('button', { name: 'Clear project' }));
    expect(h.projects.at(-1)).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('All projects');
  });

  it('AC-DSF-014 the client view holds figures only: no project picker, no drill-down', () => {
    renderAt('/safety?view=client');
    expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull();
    expect(screen.queryByTestId('safety-drill-daysWithoutRecord')).toBeNull();
    expect(screen.getByTestId('safety-figure-workedMinutes')).toBeInTheDocument();
  });
});
