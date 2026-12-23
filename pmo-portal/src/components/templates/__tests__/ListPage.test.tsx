import { render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { ListPage } from '../ListPage';

describe('ListPage shell', () => {
  it('puts a dashboard header and its figures above the list card', () => {
    render(<ListPage dashboard title="Equipment" count={2} headerSubtitle="Today" primaryAction={<button>New</button>} summary={<div>Machine figures</div>} searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search' }}><div>Machine rows</div></ListPage>);
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByText('Today')).toBeInTheDocument();
    expect(within(header).getByTestId('list-page-count')).toHaveTextContent('2 equipment');
    expect(within(header).getByRole('button', { name: 'New' })).toBeInTheDocument();
    expect(header.closest('[data-slot="card"]')).toBeNull();
    expect(screen.getByText('Machine figures').closest('[data-slot="card"]')).toBeNull();
    expect(screen.getByText('Machine rows').closest('[data-slot="card"]')).not.toBeNull();
  });

  it('keeps saved views beside the requested status tabs', async () => {
    const onChange = vi.fn();
    render(<ListPage title="Sales" viewsConfig={{ options: [{ value: 'open', label: 'Open' }, { value: 'lost', label: 'Lost' }], value: 'open', onChange, ariaLabel: 'Project scope', semantics: 'tabs', savedViewsSlot: <button>Save view</button> }} />);
    expect(screen.getByRole('button', { name: 'Save view' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Lost' }));
    expect(onChange).toHaveBeenCalledWith('lost');
  });
  it('renders the canonical header row: title + count + right-aligned primary action', () => {
    render(
      <ListPage
        title="Companies"
        count={42}
        primaryAction={<button type="button">New company</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: /Companies/ })).toBeInTheDocument();
    // The count line names the records under the title.
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('42 companies');
    // the primary action lives in the header (top-right), not the toolbar
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('button', { name: 'New company' })).toBeInTheDocument();
  });

  it('renders an embedded title as an h2 without adding a page-level heading', () => {
    render(<ListPage title="Invoices" headingLevel={2} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Invoices' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('phone users can open the filter sheet and still filter, export and import', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const onFilter = vi.fn();
    const onExport = vi.fn();
    try {
      render(<ListPage title="Companies" search={<input aria-label="Search companies" />} filters={<button onClick={onFilter}>Suppliers</button>} exportAction={<button onClick={onExport}>Export companies</button>} importAction={<button>Import companies</button>} />);
      expect(screen.getByRole('textbox', { name: 'Search companies' })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Suppliers' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
      const sheet = await screen.findByRole('dialog', { name: 'Filters' });
      await userEvent.click(within(sheet).getByRole('button', { name: 'Suppliers' }));
      expect(onFilter).toHaveBeenCalledOnce();
      await userEvent.click(within(sheet).getByRole('button', { name: 'Export companies' }));
      expect(onExport).toHaveBeenCalledOnce();
      expect(within(sheet).getByRole('button', { name: 'Import companies' })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await screen.findByRole('textbox', { name: 'Search companies' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('omits the toolbar entirely when no toolbar slots are supplied', () => {
    render(
      <ListPage title="Empty" primaryAction={<button type="button">New</button>}>
        body
      </ListPage>,
    );
    expect(screen.queryByTestId('list-page-toolbar')).not.toBeInTheDocument();
  });

  it('renders the body content and an optional banner above the toolbar', () => {
    render(
      <ListPage
        title="Companies"
        banner={<div data-testid="slot-banner">blocked</div>}
        search={<div data-testid="slot-search">search</div>}
      >
        <div data-testid="list-body">rows</div>
      </ListPage>,
    );
    expect(screen.getByTestId('slot-banner')).toBeInTheDocument();
    expect(screen.getByTestId('list-body')).toBeInTheDocument();
  });

  it('pads the body of a framed page by default, and lets a page that draws to the edge switch it off', () => {
    const { rerender } = render(<ListPage title="Roster" forceFrame><input aria-label="Work order" /></ListPage>);
    expect(screen.getByTestId('list-page-slot')).toHaveClass('px-3');
    rerender(<ListPage title="Roster" forceFrame bodyInset={false}><input aria-label="Work order" /></ListPage>);
    expect(screen.getByTestId('list-page-slot')).not.toHaveClass('px-3');
    rerender(<ListPage title="Roster"><input aria-label="Work order" /></ListPage>);
    expect(screen.getByTestId('list-page-slot')).not.toHaveClass('px-3');
  });

  it('can inset a form body while keeping it in the page frame', () => {
    render(<ListPage title="Move stock" forceFrame bodyClassName="p-3"><form aria-label="Move stock"><input aria-label="Quantity" /></form></ListPage>);
    const body = screen.getByRole('form', { name: 'Move stock' });
    expect(body.parentElement).toHaveClass('p-3');
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).toContainElement(body);
  });

  it('states "Showing {count} of {total}" once, in the footer, when count < total', () => {
    render(
      <ListPage
        title="Companies"
        count={5}
        total={20}
      />,
    );
    // The title names the count and the footer states the visible range.
    expect(screen.getAllByText('Showing 5 of 20')).toHaveLength(1);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('5 companies');
  });

  it('#1791: the footer shows "Showing x of y" and the title names the count', () => {
    const { rerender } = render(
      <ListPage
        title="Companies"
        count={20}
        total={20}
      />,
    );
    expect(screen.getAllByText('Showing 20 of 20')).toHaveLength(1);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('20 companies');

    rerender(
      <ListPage
        title="Companies"
        count={42}
      />,
    );
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('42 companies');
  });
});
