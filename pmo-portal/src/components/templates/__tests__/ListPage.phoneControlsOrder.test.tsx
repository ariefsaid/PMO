/** Phone toolbar order from the names picture: search beside the view select, then the filter buttons, then Options. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { ListPage } from '../ListPage';

afterEach(() => vi.unstubAllGlobals());

describe('phone toolbar order', () => {
  it('puts search and the view select on one row, the filter buttons under it and Options last', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    render(
      <ListPage
        title="Invoices"
        phoneControlsAfterFilters
        searchConfig={{ value: '', onChange: () => undefined, placeholder: 'Search', ariaLabel: 'Search invoices', searchSurface: 's', module: 'm', resultCount: 1 }}
        viewsConfig={{ options: [{ value: 'All', label: 'All' }, { value: 'Paid', label: 'Paid' }], value: 'All', onChange: () => undefined, ariaLabel: 'Status', semantics: 'tabs' }}
        mobilePrimaryFilter={<button type="button">Add filter</button>}
        groupConfig={{ label: 'Group by', options: [{ value: 'none', label: 'None' }], value: 'none', onChange: () => undefined }}
      >rows</ListPage>,
    );
    const searchRow = screen.getByTestId('list-page-mobile-search-row');
    expect(searchRow).toContainElement(screen.getByTestId('list-page-mobile-views'));
    const filter = screen.getByRole('button', { name: 'Add filter' });
    const options = screen.getByRole('button', { name: /Options/ });
    expect(searchRow.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(filter.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gives a toolbar that holds only the search field the whole width on a phone', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    render(
      <ListPage
        title="Approvals"
        searchConfig={{ value: '', onChange: () => undefined, placeholder: 'Search', ariaLabel: 'Search approvals', searchSurface: 's', module: 'm', resultCount: 1 }}
      >rows</ListPage>,
    );
    expect(screen.getByRole('searchbox', { name: 'Search approvals' }).closest('[class*="flex-1"]')).not.toBeNull();
  });
});
