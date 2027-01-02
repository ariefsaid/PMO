import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ListState } from '@/src/components/blocks/ListState';
import { ListPage, type ListPageProps } from './ListPage';
import { axeViolations } from '../__tests__/axe';

/**
 * The list page template, tested only through its inputs: what a screen hands it is what a person sees.
 * The look (spacing, colour, size) is the tokens' and blocks' job and is not pinned here.
 */
function renderPage(props: Partial<ListPageProps> = {}) {
  return render(
    <MemoryRouter>
      <ListPage title="Orders" {...props}>
        <p>the rows</p>
      </ListPage>
    </MemoryRouter>,
  );
}

const cards = [
  { label: 'Needs you', tone: 'warning' as const, count: '3 orders', value: '$289K', caption: 'Waiting for a decision', testId: 'card-needs' },
  { label: 'Waiting', tone: 'info' as const, count: '12 orders', value: '$4.4M', caption: 'With the supplier', testId: 'card-waiting' },
];

describe('ListPage template', () => {
  it('shows the title as the page heading and the body it is given', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Orders' })).toBeInTheDocument();
    expect(screen.getByText('the rows')).toBeInTheDocument();
  });

  it('marks previous results, withholds stale figures and keeps the search usable', async () => {
    const change = vi.fn();
    renderPage({
      resultsPending: true,
      count: 24,
      countLine: '24 orders, 3 need approval',
      showing: { shown: 24, total: 120 },
      pagination: { page: 2, pageSize: 10, onPageChange: vi.fn() },
      paginationShown: 10,
      paginationTotal: 24,
      searchConfig: { value: 'new', resultCount: 24, onChange: change, ariaLabel: 'Search orders' },
    });
    expect(screen.getByText('Updating results…')).toHaveAttribute('role', 'status');
    expect(screen.getByText('the rows')).toBeInTheDocument();
    expect(screen.queryByText(/24 orders|Showing /)).toBeNull();
    const search = screen.getByLabelText('Search orders');
    await userEvent.type(search, 's');
    expect(change).toHaveBeenCalledWith('news');
    expect(search).toHaveFocus();
  });

  it('shows a descriptive count line once under the title', () => {
    renderPage({ count: 24, countLine: '24 orders, 3 need approval', searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' } });
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('24 orders, 3 need approval');
    expect(screen.queryByText('24')).not.toBeInTheDocument();
  });

  it('draws no card around a page with no list controls, so its sections are not pressed against a card edge', () => {
    const { unmount } = renderPage();
    expect(screen.getByText('the rows').closest('[data-slot="card"]')).toHaveClass('border-0', 'bg-transparent');
    unmount();
    renderPage({ searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' } });
    expect(screen.getByText('the rows').closest('[data-slot="card"]')).not.toHaveClass('border-0');
  });

  it('shows the primary action only when the screen passes one (the screen gates it by permission)', () => {
    const { unmount } = renderPage({ primaryAction: <button type="button">New order</button> });
    expect(screen.getByRole('button', { name: 'New order' })).toBeInTheDocument();
    unmount();
    renderPage({ primaryAction: undefined });
    expect(screen.queryByRole('button', { name: 'New order' })).not.toBeInTheDocument();
  });

  it('draws the figure cards above the list, and a card with an action filters when pressed', async () => {
    const onNeeds = vi.fn();
    renderPage({ summary: { cards: [{ ...cards[0], onClick: onNeeds, active: true }, cards[1]] } });
    const needs = screen.getByTestId('card-needs');
    expect(within(needs).getByText('$289K')).toBeInTheDocument();
    expect(needs).toHaveTextContent('3 orders');
    expect(needs).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(needs);
    expect(onNeeds).toHaveBeenCalledTimes(1);
    // A card without an action is a plain figure, not a button.
    expect(screen.getByTestId('card-waiting').tagName).not.toBe('BUTTON');
  });

  it('offers the views as one menu with a count on each option, and reports a change', async () => {
    const onChange = vi.fn();
    renderPage({
      viewsConfig: {
        semantics: 'menu',
        ariaLabel: 'Order lists',
        value: 'all',
        onChange,
        options: [{ value: 'needs', label: 'Needs you', count: 3 }, { value: 'all', label: 'All', count: 24 }],
      },
    });
    const menu = screen.getByRole('combobox', { name: 'Order lists' });
    expect(within(menu).getByRole('option', { name: 'All 24' })).toBeInTheDocument();
    await userEvent.selectOptions(menu, 'needs');
    expect(onChange).toHaveBeenCalledWith('needs');
  });

  it('keeps status views in the toolbar as a single selectable menu', async () => {
    const onChange = vi.fn();
    renderPage({
      viewsConfig: { ariaLabel: 'Order lists', value: 'all', onChange, options: [
        { value: 'all', label: 'All', count: 24 }, { value: 'open', label: 'Open', count: 3, testId: 'open-view' },
      ] },
      searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' },
    });
    const toolbar = screen.getByTestId('list-page-toolbar');
    const menu = within(toolbar).getByRole('combobox', { name: 'Order lists' });
    expect(within(toolbar).getByRole('searchbox', { name: 'Search orders' })).toBeInTheDocument();
    expect(screen.getByTestId('open-view')).toBeInTheDocument();
    await userEvent.selectOptions(menu, 'open');
    expect(onChange).toHaveBeenCalledWith('open');
  });

  it('reports what is typed in the search box', async () => {
    const onChange = vi.fn();
    renderPage({ searchConfig: { value: '', onChange, ariaLabel: 'Search orders' } });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search orders' }), 'a');
    expect(onChange).toHaveBeenCalledWith('a');
  });

  it('offers a group-by choice and reports a change; a hidden one is not drawn', async () => {
    const onChange = vi.fn();
    const group = { label: 'Group by', value: 'next', onChange, options: [{ value: 'next', label: 'Next step' }, { value: 'none', label: 'None' }] };
    const { unmount } = renderPage({ groupConfig: group });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'none');
    expect(onChange).toHaveBeenCalledWith('none');
    unmount();
    renderPage({ groupConfig: { ...group, hidden: true } });
    expect(screen.queryByRole('combobox', { name: 'Group by' })).not.toBeInTheDocument();
  });

  it('shows the saved-views slot beside the view menu', () => {
    renderPage({
      viewsConfig: {
        semantics: 'menu', ariaLabel: 'Order lists', value: 'all', onChange: () => {}, options: [{ value: 'all', label: 'All', count: 24 }],
        savedViewsSlot: <button type="button">Saved views</button>,
      },
    });
    expect(screen.getByRole('combobox', { name: 'Order lists' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saved views' })).toBeInTheDocument();
  });

  it('shows the page size at the left of the pager', () => {
    renderPage({ pagination: { page: 1, pageSize: 50, onPageChange: () => {} }, paginationTotal: 100, paginationShown: 50 });
    expect(screen.getByText('Rows per page')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
  });

  it('lets a list change its page size when it supplies a handler', async () => {
    const onPageSizeChange = vi.fn();
    renderPage({ pagination: { page: 1, pageSize: 50, onPageChange: () => {}, onPageSizeChange }, paginationTotal: 100, paginationShown: 50 });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '25');
    expect(onPageSizeChange).toHaveBeenCalledWith(25);
  });

  it('says how many rows are shown', () => {
    renderPage({ showing: { shown: 3, total: 24 } });
    expect(screen.getByText(/3 of 24/)).toBeInTheDocument();
  });

  it('has no serious accessibility violation with cards, views, search and group-by on', async () => {
    const { container } = renderPage({
      primaryAction: <button type="button">New order</button>,
      summary: { cards },
      viewsConfig: { semantics: 'menu', ariaLabel: 'Order lists', value: 'all', onChange: () => {}, options: [{ value: 'all', label: 'All', count: 24 }] },
      searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' },
      groupConfig: { label: 'Group by', value: 'next', onChange: () => {}, options: [{ value: 'next', label: 'Next step' }] },
      showing: { shown: 3, total: 24 },
    });
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });

  it('insets text lines placed in the list card to the card content edge, and leaves tables flush', () => {
    render(<ListPage title="At risk"><p>Explanation</p><table><tbody><tr><td>Row</td></tr></tbody></table></ListPage>);
    const slot = screen.getByTestId('list-page-slot');
    expect(slot).toHaveClass('[&>p]:px-3');
    expect(slot).toContainElement(screen.getByText('Explanation'));
    expect(screen.getByRole('table').parentElement).toBe(slot);
  });

  describe('searchConfig.inHeader', () => {
    it('draws the search on the title row on a wide screen and not in the toolbar', () => {
      renderPage({ searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders', inHeader: true } });
      const header = screen.getByTestId('list-page-header');
      expect(within(header).getByRole('searchbox', { name: 'Search orders' })).toBeInTheDocument();
      expect(screen.getAllByRole('searchbox')).toHaveLength(1);
      expect(screen.queryByTestId('list-page-toolbar-row')).toBeNull();
    });

    it('keeps the search in the narrow toolbar, and other lists keep it in the toolbar', () => {
      renderPage({ searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' } });
      expect(within(screen.getByTestId('list-page-toolbar-row')).getByRole('searchbox')).toBeInTheDocument();
      const old = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      try {
        renderPage({ searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search narrow', inHeader: true } });
        expect(within(screen.getByTestId('list-page-mobile-toolbar')).getByRole('searchbox', { name: 'Search narrow' })).toBeInTheDocument();
      } finally { window.matchMedia = old; }
    });
  });

  describe('toolbarCount', () => {
    const chrome = {
      searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' },
      count: 16,
      countLine: '16 orders, 3 need approval',
      showing: { shown: 3, total: 16 },
    };

    it('keeps a long two-filter builder scrollable and its controls accessible in the desktop toolbar', async () => {
      const remove = vi.fn();
      const longProject = 'A project with a deliberately long name that must remain available';
      renderPage({
        ...chrome,
        toolbarCount: '3 of 16 orders',
        activeFilterCount: 2,
        filterBuilder: <div data-slot="filters"><button type="button">Status: Issued</button><button type="button" onClick={remove}>{longProject}</button></div>,
        groupConfig: { label: 'Group by', value: 'none', onChange: () => {}, options: [{ value: 'none', label: 'None' }] },
      });
      const row = screen.getByTestId('list-page-toolbar-row');
      const project = within(row).getByRole('button', { name: longProject });
      expect(project.parentElement?.parentElement).toHaveClass('min-w-0', 'overflow-x-auto');
      expect(within(row).getByRole('searchbox', { name: 'Search orders' })).toBeInTheDocument();
      expect(within(row).getByRole('combobox', { name: 'Group by' })).toBeInTheDocument();
      expect(within(row).getByTestId('list-page-count')).toHaveTextContent('3 of 16 orders');
      await userEvent.click(project);
      expect(remove).toHaveBeenCalledOnce();
    });

    it('places the count at the right end of the desktop toolbar row, replacing the header and footer count lines', () => {
      renderPage({ ...chrome, toolbarCount: '3 of 16 orders' });
      const row = screen.getByTestId('list-page-toolbar-row');
      expect(within(row).getByTestId('list-page-count')).toHaveTextContent('3 of 16 orders');
      // The header count line and the footer count line no longer repeat it.
      expect(screen.queryByText('16 orders, 3 need approval')).toBeNull();
      expect(screen.queryByText('Showing 3 of 16')).toBeNull();
      expect(screen.getAllByTestId('list-page-count')).toHaveLength(1);
    });

    it('keeps the count on the narrow toolbar, right-aligned', () => {
      const old = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      try {
        renderPage({ ...chrome, toolbarCount: '3 of 16 orders' });
        const toolbar = screen.getByTestId('list-page-mobile-toolbar');
        expect(within(toolbar).getByTestId('list-page-count')).toHaveTextContent('3 of 16 orders');
        expect(screen.getAllByTestId('list-page-count')).toHaveLength(1);
      } finally { window.matchMedia = old; }
    });

    it('keeps the header count line when no toolbar count is supplied', () => {
      renderPage(chrome);
      expect(within(screen.getByTestId('list-page-toolbar-row')).queryByTestId('list-page-count')).toBeNull();
      expect(screen.getByTestId('list-page-count')).toHaveTextContent('16 orders, 3 need approval');
    });
  });
  describe('the picture\'s one toolbar row and phone list', () => {
    const phoneOn = () => vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    afterEach(() => vi.unstubAllGlobals());

    it('phoneControls is the whole control row on a phone, and is ignored on a wide screen', () => {
      phoneOn();
      const { unmount } = renderPage({ phoneControls: <button type="button">Phone filter</button>, viewsConfig: { semantics: 'menu', ariaLabel: 'Views', value: 'all', onChange: () => {}, options: [{ value: 'all', label: 'All' }] } });
      expect(within(screen.getByTestId('list-page-toolbar')).getByRole('button', { name: 'Phone filter' })).toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: 'Views' })).toBeNull();
      unmount();
      vi.unstubAllGlobals();
      renderPage({ phoneControls: <button type="button">Phone filter</button> });
      expect(screen.queryByRole('button', { name: 'Phone filter' })).toBeNull();
    });

    it('phoneSummaryBelowControls puts the figures under the control row on a phone', () => {
      phoneOn();
      renderPage({ phoneControls: <button type="button">Phone filter</button>, phoneSummaryAfterList: false, phoneSummaryBelowControls: true, summary: { exceptions: [{ key: 'a', label: 'Order value', value: 'Rp 1,92 M' }] } });
      const controls = screen.getByRole('button', { name: 'Phone filter' });
      const figures = screen.getByText('Order value');
      expect(controls.compareDocumentPosition(figures) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('summaryNoticeBelowSummary puts the notice under the figures', () => {
      renderPage({ summaryNotice: <p>A notice</p>, summaryNoticeBelowSummary: true, summary: { exceptions: [{ key: 'a', label: 'Order value', value: 'Rp 1,92 M' }] } });
      expect(screen.getByText('Order value').compareDocumentPosition(screen.getByText('A notice')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps the group select as narrow as its label, not as wide as its longest option', () => {
      renderPage({ groupConfig: { label: 'Group by', value: 'none', onChange: () => {}, options: [{ value: 'none', label: 'None' }, { value: 'next', label: 'Group by: Next step in the flow' }] } });
      // It follows the chosen option, so nothing caps it below that option's own words.
      const box = screen.getByRole('combobox', { name: 'Group by' }).parentElement;
      expect(box).toHaveClass('min-w-fit', 'max-w-full', '[&>select]:field-sizing-content');
      expect(box).not.toHaveClass('max-w-80');
    });

    it('draws search, views menu, filters, group, columns, layout and count in one row', () => {
      renderPage({
        searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' },
        viewsConfig: { semantics: 'menu', ariaLabel: 'Views', value: 'all', onChange: () => {}, options: [{ value: 'all', label: 'All', count: 7 }, { value: 'late', label: 'Late', count: 2 }] },
        filterBuilder: <button type="button">Add filter</button>,
        groupConfig: { label: 'Group by', value: 'none', onChange: () => {}, options: [{ value: 'none', label: 'None' }] },
        layouts: { ariaLabel: 'Layout', value: 'table', onChange: () => {}, options: [{ value: 'table', label: 'Table' }, { value: 'cards', label: 'Cards' }] },
        toolbarCount: '7 projects',
      });
      const row = screen.getByTestId('list-page-toolbar-row');
      expect(row.parentElement?.children).toHaveLength(1);
      expect(within(row).getByRole('combobox', { name: 'Views' })).toBeInTheDocument();
      // Every view and its count stays reachable from the one menu.
      expect(within(row).getByRole('option', { name: 'Late 2' })).toBeInTheDocument();
      expect(within(row).getByTestId('list-page-count')).toHaveTextContent('7 projects');
    });

    it('draws three or more icon layouts as icons that keep their names, so the row does not wrap', () => {
      renderPage({ layouts: { ariaLabel: 'Layout', value: 'table', onChange: () => {}, options: [
        { value: 'table', label: 'Table', icon: 'table' }, { value: 'cards', label: 'Cards', icon: 'cards' }, { value: 'board', label: 'Board', icon: 'cal' },
      ] }, toolbarCount: '7 projects' });
      expect(screen.getByRole('tab', { name: 'Cards' })).toBeInTheDocument();
      expect(screen.getByText('Cards')).toHaveClass('sr-only');
    });

    it('draws two icon layouts as icons when the page asks for icon only', () => {
      renderPage({ layouts: { ariaLabel: 'Layout', value: 'table', iconOnly: true, onChange: () => {}, options: [
        { value: 'table', label: 'Table', icon: 'table' }, { value: 'board', label: 'Board', icon: 'cal' },
      ] }, toolbarCount: '7 projects' });
      expect(screen.getByText('Board')).toHaveClass('sr-only');
    });

    it('lets a page set the width of the group select', () => {
      renderPage({
        groupConfig: { label: 'Group by', value: 'none', onChange: () => {}, className: 'w-[190px]', options: [{ value: 'none', label: 'None' }, { value: 'next', label: 'Group by: Next step' }] },
        toolbarCount: '24 purchases',
      });
      expect(screen.getByLabelText('Group by').parentElement).toHaveClass('w-[190px]');
    });

    it('shows the short count in the toolbar and the longer count in the footer', () => {
      renderPage({
        groupConfig: { label: 'Group by', value: 'next', onChange: () => {}, options: [{ value: 'none', label: 'None' }, { value: 'next', label: 'Group by: Next step' }] },
        toolbarCount: '24 purchases', footerCount: '24 purchases, 3 need approval',
      });
      expect(screen.getByTestId('list-page-count')).toHaveTextContent('24 purchases');
      expect(screen.getByTestId('list-page-footer-count')).toHaveTextContent('24 purchases, 3 need approval');
    });

    it('puts the layout switch on the title row, not the toolbar, when the page asks for it', () => {
      renderPage({ layoutsInHeader: true, searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search' }, layouts: { ariaLabel: 'Layout', value: 'table', onChange: () => {}, options: [
        { value: 'table', label: 'Table', icon: 'table' }, { value: 'cards', label: 'Cards', icon: 'cards' }, { value: 'board', label: 'Board', icon: 'cal' },
      ] } });
      expect(within(screen.getByTestId('list-page-header')).getByRole('tab', { name: 'Cards' })).toBeInTheDocument();
      expect(within(screen.getByTestId('list-page-toolbar-row')).queryByRole('tab', { name: 'Cards' })).toBeNull();
    });

    it('right-aligns the count on a phone list that has its own controls', () => {
      phoneOn();
      renderPage({ toolbarCount: '16 orders', phoneListControls: <button type="button">Sort</button>, searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' } });
      expect(screen.getByTestId('list-page-count')).toHaveClass('w-full', 'text-end');
    });

    it('keeps the primary action beside the title on a phone', () => {
      phoneOn();
      renderPage({ primaryAction: <button type="button">New order</button>, searchConfig: { value: '', onChange: () => {}, ariaLabel: 'Search orders' } });
      expect(screen.getByTestId('list-page-header')).toHaveClass('flex-nowrap');
    });

    it('keeps a figure caption on one line', () => {
      renderPage({ summary: { oneLineCaptions: true, exceptions: [{ key: 'a', label: 'Order value', value: 'Rp 1,92 M', sub: 'of 16 orders' }] } });
      expect(screen.getByText('of 16 orders')).toHaveClass('whitespace-nowrap');
    });

    it('draws the figure strip after a phone list as one line per figure, label left and value right', () => {
      phoneOn();
      renderPage({ summary: { exceptions: [{ key: 'a', label: 'Late', value: 5, sub: 'of 16' }, { key: 'b', label: 'Billed', value: 'Rp 687 jt', sub: 'of 16' }] } });
      const band = screen.getByTestId('list-figure-band');
      expect(band).toHaveAttribute('data-phone-rows', 'true');
      expect(band.textContent).toContain('Late');
    });

    it('puts the figures after the list on a phone inside a record tab too', () => {
      phoneOn();
      render(<ListPage title="Orders" embedded summary={{ exceptions: [{ key: 'a', label: 'Late', value: 5 }] }}><p>First order</p></ListPage>);
      const list = screen.getByText('First order');
      expect(list.compareDocumentPosition(screen.getByTestId('list-figure-band')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('starts the loading bars inside the card, not on its border', () => {
      const { container } = render(<ListPage title="Orders" searchConfig={{ value: '', onChange: () => {}, ariaLabel: 'Search orders' }}><ListState variant="loading" shape="table" /></ListPage>);
      expect(container.querySelector('[data-loading-feedback]')).toHaveClass('px-3');
    });
  });
});
