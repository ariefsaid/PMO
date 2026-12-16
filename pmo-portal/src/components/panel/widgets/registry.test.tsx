import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { renderWidget } from './registry';

function CurrentPath() {
  const location = useLocation();
  return <output aria-label="Current path">{location.pathname}</output>;
}

describe('renderWidget registry (FR-ATC-005)', () => {
  it('AC-ATC-005 data_table renders via the sortable Records Table', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_table',
          columns: [{ key: 'name', label: 'Project' }, { key: 'status', label: 'Status' }],
          rows: [{ name: 'Alpha', status: 'Open' }],
        })}
      </MemoryRouter>,
    );
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('Open').parentElement).toHaveClass('rounded-badge');
    await user.click(screen.getByRole('button', { name: 'Project' }));
    expect(screen.getByRole('columnheader', { name: 'Project' })).toHaveAttribute('aria-sort', 'ascending');
    expect(document.querySelector('pre')).toBeNull();
  });

  it('AC-ATC-006 data_insight renders via registry as KPITile', () => {
    render(
      <MemoryRouter>
        {renderWidget({ kind: 'data_insight', label: 'Over-budget projects', value: 3 })}
      </MemoryRouter>,
    );
    expect(screen.getByText('Over-budget projects')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders a data_chart widget inside a ChartFrame without throwing', () => {
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_chart',
          chartType: 'bar',
          series: [{ label: 'Alpha', value: 3 }],
        })}
      </MemoryRouter>,
    );
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('renders Context Cards with their count, excerpt, source type and source name', () => {
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'context_cards',
          totalChunks: 32,
          cards: [{ title: 'Delivery schedule', characterCount: 290, excerpt: 'The schedule is current.', sourceType: 'PDF', sourceName: 'Schedule.pdf' }],
        })}
      </MemoryRouter>,
    );
    expect(screen.getByText('All chunks 32')).toBeInTheDocument();
    expect(screen.getByText('Delivery schedule')).toBeInTheDocument();
    expect(screen.getByText('290 characters')).toBeInTheDocument();
    expect(screen.getByText('The schedule is current.')).toBeInTheDocument();
    expect(screen.getByText('PDF')).toBeInTheDocument();
    expect(screen.getByText('Schedule.pdf')).toBeInTheDocument();
  });

  it('renders Records Table rows with numbers, status pills, safe links and sortable columns', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'records_table',
          columns: [{ key: 'name', label: 'Name' }, { key: 'status', label: 'Status' }],
          rows: [
            { id: 'row-b', name: 'Beta', status: 'Open', href: '/projects/row-b' },
            { id: 'row-a', name: 'Alpha', status: 'Complete', href: 'javascript:alert(1)' },
          ],
        })}
        <CurrentPath />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /beta/i })).toHaveAttribute('href', '/projects/row-b');
    expect(screen.queryByRole('link', { name: /alpha/i })).not.toBeInTheDocument();
    expect(screen.getByText('Open').parentElement).toHaveClass('rounded-badge');
    expect(screen.getByText('1')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /beta/i }));
    expect(screen.getByRole('status', { name: 'Current path' })).toHaveTextContent('/projects/row-b');

    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
  });

  // ── Item 5 (F1, Discover finding): data_table caption + scroll mask ──────────

  it('data_table caption labels the Records Table', () => {
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_table',
          columns: [{ key: 'name', label: 'Project' }],
          rows: [{ name: 'Alpha' }],
          caption: 'Active projects',
        })}
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Active projects' })).toBeInTheDocument();
  });

  it('data_table without a caption renders no empty heading', () => {
    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_table',
          columns: [{ key: 'name', label: 'Project' }],
          rows: [{ name: 'Alpha' }],
        })}
      </MemoryRouter>,
    );
    // No caption supplied — the table renders without a labeled header element.
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('item 5 data_table renders the scroll-mask affordance when content overflows (scrollWidth>clientWidth)', () => {
    // jsdom never computes real layout — only DataTable's inner scrollport
    // overflows; the enclosing widget wrappers remain fitting scrollports.
    const scrollWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.matches('[data-testid="dt-table-branch"]') ? 600 : 300;
      });
    const clientWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(300);

    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_table',
          columns: [{ key: 'name', label: 'Project' }],
          rows: [{ name: 'Alpha' }],
          caption: 'Wide data',
        })}
      </MemoryRouter>,
    );

    expect(screen.getByTestId('data-table-widget-scroll-mask')).toBeInTheDocument();

    scrollWidthSpy.mockRestore();
    clientWidthSpy.mockRestore();
  });

  it('item 5 data_table renders NO scroll-mask affordance when content fits (scrollWidth<=clientWidth)', () => {
    const scrollWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockReturnValue(300);
    const clientWidthSpy = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(300);

    render(
      <MemoryRouter>
        {renderWidget({
          kind: 'data_table',
          columns: [{ key: 'name', label: 'Project' }],
          rows: [{ name: 'Alpha' }],
          caption: 'Narrow data',
        })}
      </MemoryRouter>,
    );

    expect(screen.queryByTestId('data-table-widget-scroll-mask')).toBeNull();

    scrollWidthSpy.mockRestore();
    clientWidthSpy.mockRestore();
  });
});
