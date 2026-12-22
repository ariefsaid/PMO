import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ListPage } from '../ListPage';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function wide() {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: true, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}
beforeEach(() => { window.localStorage.clear(); wide(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('the list toolbar as the approved picture draws it', () => {
  it('names the group control by its label alone while no grouping is chosen', () => {
    render(<ListPage title="Work orders" groupConfig={{
      label: 'Group by', value: 'none', onChange: vi.fn(),
      options: [{ value: 'none', label: 'None' }, { value: 'status', label: 'Status' }],
    }} />);
    const select = screen.getByLabelText('Group by') as HTMLSelectElement;
    expect(select.selectedOptions[0]).toHaveTextContent(/^Group by$/);
    expect(within(select).getByRole('option', { name: 'Group by: Status' })).toBeInTheDocument();
  });

  it('shows the column chooser as its name only, with no hidden count', () => {
    render(<ListPage title="Work orders" columnsConfig={{
      listId: 'picture-test', columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], hiddenKeys: new Set(['b']), onChange: vi.fn(), onReset: vi.fn(),
    }} />);
    expect(screen.getByTestId('list-columns-button')).toHaveTextContent(/^Columns$/);
    expect(screen.queryByTestId('list-columns-hidden-count')).toBeNull();
  });
});

describe('the pager range line', () => {
  it('reads "Menampilkan 1-10 dari 16" in Indonesian, with Sebelumnya and Berikutnya', () => {
    const id = JSON.parse(readFileSync(join(process.cwd(), 'public/locales/id/projects.json'), 'utf8'));
    expect(id.listPage.showingRange).toBe('Menampilkan {{from}}-{{to}} dari {{total}}');
    expect(id.pagination.previous).toBe('Sebelumnya');
    expect(id.pagination.next).toBe('Berikutnya');
  });
});
