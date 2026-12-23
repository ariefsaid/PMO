import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '../DataTable';

interface Row { id: string; name: string }
const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: (r) => r.name }];
const mk = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));

function renderPaged(page: number, total = 205, onPageChange = vi.fn()) {
  render(
    <DataTable rows={mk(Math.min(50, total - (page - 1) * 50))} columns={columns} rowKey={(r) => r.id}
      total={total} pagination={{ page, pageSize: 50, onPageChange }} />,
  );
  return onPageChange;
}

describe('DataTable pagination (#843)', () => {
  it('does not show a footer or rows-per-page control for an empty list', () => {
    renderPaged(1, 0);
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
  });
  it('keeps the footer when a filter leaves no visible rows but the total is above zero', () => {
    render(<DataTable rows={[]} columns={columns} rowKey={(r: Row) => r.id}
      total={100} pagination={{ page: 1, pageSize: 50, onPageChange: vi.fn() }} />);
    expect(screen.getByText('Rows per page')).toBeInTheDocument();
  });
  it('names the visible range at the left and marks the current page', () => {
    renderPaged(1);
    expect(screen.getByText('Showing 1 to 50 of 205')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    expect(within(nav).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('button', { name: 'Page 5' })).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('button', { name: /load more/i })).toBeNull();
  });

  it('shows the middle and last page ranges', () => {
    renderPaged(3);
    expect(screen.getByText('Showing 101 to 150 of 205')).toBeInTheDocument();
  });
  it('shows a short last page', () => {
    renderPaged(5);
    expect(screen.getByText('Showing 201 to 205 of 205')).toBeInTheDocument();
  });

  it('changes page from a number, Next and Previous', async () => {
    const onPageChange = renderPaged(3);
    await userEvent.click(screen.getByRole('button', { name: 'Page 5' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(onPageChange.mock.calls.map((c) => c[0])).toEqual([5, 4, 2]);
  });

  it('disables Previous on the first page and Next on the last', () => {
    renderPaged(1);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
  });
  it('disables Next on the last page', () => {
    renderPaged(5);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('draws the dead end of the pager apart from the live end, and it cannot be clicked or focused (#843)', async () => {
    const onPageChange = renderPaged(1);
    const prev = screen.getByRole('button', { name: 'Previous page' });
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(prev).toBeDisabled();
    expect(prev).toHaveClass('text-text-disabled');
    expect(next).not.toHaveClass('text-text-disabled');
    await userEvent.click(prev);
    await userEvent.tab();
    expect(prev).not.toHaveFocus();
    expect(onPageChange).not.toHaveBeenCalled();
    await userEvent.click(next);
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('shows no pager when everything fits on one page, only the count', () => {
    renderPaged(1, 12);
    expect(screen.getByText('Showing 1 to 12 of 12')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).toBeNull();
  });

  it('is reachable by keyboard', async () => {
    const onPageChange = renderPaged(2);
    screen.getByRole('button', { name: 'Page 3' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  it('offers 25, 50 and 100 rows by default, keeping any caller size (E09-REQ-04)', () => {
    const withSizes = (pageSizes?: number[]) => {
      const view = render(
        <DataTable rows={mk(10)} columns={columns} rowKey={(r: Row) => r.id}
          total={120} pagination={{ page: 1, pageSize: 25, onPageChange: vi.fn(), onPageSizeChange: vi.fn(), ...(pageSizes ? { pageSizes } : {}) }} />,
      );
      const offered = within(screen.getByRole('combobox', { name: 'Rows per page' })).getAllByRole('option').map((o) => o.textContent);
      view.unmount();
      return offered;
    };
    expect(withSizes()).toEqual(['25', '50', '100']);
    expect(withSizes([10, 25, 50])).toEqual(['10', '25', '50']);
  });

  it('shows visible Previous and Next text beside the accessible page names (E09-REQ-03)', () => {
    renderPaged(3);
    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    // The accessible name stays "Previous page"/"Next page" (Label in Name) while the visible word is Previous/Next.
    expect(within(nav).getByRole('button', { name: 'Previous page' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    expect(within(nav).getByText('Previous')).toBeInTheDocument();
    expect(within(nav).getByText('Next')).toBeInTheDocument();
  });
});
