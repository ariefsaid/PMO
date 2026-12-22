/** On a phone, a list that hands its Export & import to the page header shows it beside the primary actions, not in Options. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { ListPage } from '../ListPage';

afterEach(() => vi.unstubAllGlobals());

function phone() {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}

describe('phone header: Export & import sits with the page actions', () => {
  it('puts the embedded list export in the page header on a phone', () => {
    phone();
    render(
      <ListPage title="Receivables" embeddedExportToHeader primaryAction={<button type="button">New invoice</button>}>
        <ListPage title="Invoices" hideHeader exportImport={{ content: <button type="button">Export file</button> }}>rows</ListPage>
      </ListPage>,
    );
    // The same "Export & import" menu button as on a wide screen, in the header row.
    const exportButton = screen.getByRole('button', { name: 'Export & import' });
    // It sits in the same row as the page's primary action.
    const row = screen.getByRole('button', { name: 'New invoice' }).parentElement!;
    expect(row).toContainElement(exportButton);
  });
});
