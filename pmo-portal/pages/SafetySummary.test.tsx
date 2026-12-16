import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';

/** #2596 FR-DSF-011..013: hidden figures say why and never read 0; a count opens the rows behind it. */
const h = vi.hoisted(() => ({ summary: null as unknown, kinds: [] as unknown[], enabled: { data: true as boolean | undefined, isPending: false, isError: false, refetch: vi.fn() },
  pickerEnabled: vi.fn(),
  projects: { data: [{ id: 'p1', name: 'Pipeline' }] as unknown, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }, summaryArgs: [] as unknown[] }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.enabled }));
vi.mock('@/src/hooks/useSafetyTargets', () => ({ useSafetyTargets: () => ({ data: { workedMinutes: 1800, safeMinutes: null, lostTimeIncidents: 0 }, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useSafetyDays', () => ({
  useSafetySummary: (...a: unknown[]) => { h.summaryArgs.push(a[0]); return { data: h.summary, isPending: false, isError: false, refetch: vi.fn() }; },
  useSafetySummaryDetail: (kind: string | null) => { h.kinds.push(kind); return { data: [{ date: '2026-03-12', work_order_id: 'w1', ref_id: null, label: '3' }], isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: (enabled = true) => { h.pickerEnabled(enabled); return h.projects; } }));

import SafetySummary from './SafetySummary';

const base = { month: '2026-03-01', timezone: 'Asia/Jakarta', projectId: null, workedMinutes: 1200, safeMinutes: 600, lostTimeIncidents: 1, recordableIncidents: 0, nearMisses: 2, toolboxTalks: 4, completeDays: 3, daysWithoutRecord: 1, hidden: {} };
const renderAt = (url = '/safety') => render(<MemoryRouter initialEntries={[url]}><SafetySummary /></MemoryRouter>);
beforeEach(() => { h.enabled.data = true; h.enabled.isError = false; h.summary = base; h.kinds.length = 0; h.summaryArgs.length = 0; h.projects.data = [{ id: 'p1', name: 'Pipeline' }]; h.projects.isPending = false; h.projects.isError = false; h.projects.isFetching = false; Object.assign(h.projects, { isFetched: false }); h.projects.refetch = vi.fn(); });

describe('SafetySummary', () => {
  it('retries a failed module setting instead of saying safety is disabled', async () => {
    h.enabled.data = undefined;
    h.enabled.isError = true;
    renderAt();
    expect(screen.queryByText(/Safety records are turned off/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.enabled.refetch).toHaveBeenCalled();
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
    expect(screen.getByTestId('safety-figures').firstElementChild).toHaveClass('min-[900px]:grid-cols-6', 'min-[900px]:[&>*:nth-child(n+7)]:col-span-3');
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
    expect(screen.getByTestId('safety-hidden')).toHaveTextContent('2 figures hidden');
    await userEvent.click(within(screen.getByTestId('safety-hidden')).getByRole('button', { name: 'Why' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Worked hours: no locked or approved attendance in this month');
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

  it('AC-DSF-014 the client view holds figures only: no project picker, no drill-down', () => {
    renderAt('/safety?view=client');
    expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull();
    expect(screen.queryByTestId('safety-drill-daysWithoutRecord')).toBeNull();
    expect(screen.getByTestId('safety-figure-workedMinutes')).toBeInTheDocument();
  });

  describe('project filter states', () => {
    it('says the projects are loading and keeps a chosen project unambiguous', async () => {
      const view = renderAt();
      await userEvent.selectOptions(screen.getByLabelText('Project'), 'p1');
      h.projects.data = undefined; h.projects.isPending = true;
      view.rerender(<MemoryRouter initialEntries={['/safety']}><SafetySummary /></MemoryRouter>);
      const select = screen.getByLabelText('Project') as HTMLSelectElement;
      expect(select).toHaveAccessibleDescription(/Loading projects/);
      expect(select).toHaveValue('p1');
      expect(within(select).getByRole('option', { name: 'Loading project…' })).toBeInTheDocument();
      expect(screen.getByTestId('safety-figures')).toBeInTheDocument();
    });
    it('on failure names the problem, offers Retry for the project query only, and keeps the figures', async () => {
      h.projects.data = undefined; h.projects.isError = true;
      renderAt();
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the projects");
      expect(screen.getByTestId('safety-figure-workedMinutes')).toBeInTheDocument();
      const retry = screen.getByRole('button', { name: /retry/i });
      await userEvent.click(retry);
      expect(h.projects.refetch).toHaveBeenCalledTimes(1);
    });
    it('sends one request for a second Retry activation during the same retry and keeps focus', async () => {
      h.projects.data = undefined; h.projects.isError = true; h.projects.isFetching = true;
      renderAt();
      const retry = screen.getByRole('button', { name: /retry/i });
      retry.focus();
      await userEvent.click(retry);
      expect(h.projects.refetch).not.toHaveBeenCalled();
      expect(retry).toHaveFocus();
    });
    it('keeps a selected project visible by its known name, and as unavailable when the lookup succeeded without it', async () => {
      const view = renderAt();
      await userEvent.selectOptions(screen.getByLabelText('Project'), 'p1');
      expect(screen.getByRole('option', { name: 'Pipeline' })).toBeInTheDocument();
      h.projects.data = [{ id: 'p2', name: 'Other' }];
      view.rerender(<MemoryRouter initialEntries={['/safety']}><SafetySummary /></MemoryRouter>);
      const select = screen.getByLabelText('Project') as HTMLSelectElement;
      expect(within(select).getByRole('option', { name: 'Project not in the list' })).toBeInTheDocument();
    });
    it('does not start the picker request in the figures-only client view', () => {
      renderAt('/safety?view=client');
      expect(h.pickerEnabled).toHaveBeenLastCalledWith(false);
    });

    it('retains keyboard focus as retry returns to pending and permits just one read', async () => {
      Object.assign(h.projects, { data: undefined, isError: true, isFetched: true });
      const view = renderAt();
      const retry = screen.getByRole('button', { name: /retry/i });
      await userEvent.click(retry);
      Object.assign(h.projects, { isPending: true, isError: false, isFetching: true });
      view.rerender(<MemoryRouter initialEntries={['/safety']}><SafetySummary /></MemoryRouter>);
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.keyboard('{Enter}');
      expect(h.projects.refetch).toHaveBeenCalledTimes(1);
    });

    it('can retry a refresh without discarding the selected name or marking it invalid', async () => {
      const view = renderAt();
      await userEvent.selectOptions(screen.getByLabelText('Project'), 'p1');
      h.projects.isError = true;
      view.rerender(<MemoryRouter initialEntries={['/safety']}><SafetySummary /></MemoryRouter>);
      expect(screen.getByLabelText('Project')).toHaveDisplayValue('Pipeline');
      expect(screen.getByLabelText('Project')).not.toHaveAttribute('aria-invalid', 'true');
      await userEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(h.summaryArgs.at(-1)).toBe('p1');
      expect(h.projects.refetch).toHaveBeenCalledTimes(1);
    });

    it('client view adds no project control, error or retry when the project read fails', () => {
      h.projects.data = undefined; h.projects.isError = true;
      renderAt('/safety?view=client');
      expect(screen.queryByLabelText('Project')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
    });
  });
});
