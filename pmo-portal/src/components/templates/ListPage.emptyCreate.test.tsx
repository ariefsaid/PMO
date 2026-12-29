import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from './ListPage';
import { DataTable } from './table/DataTable';
import { ListState } from '@/src/components/blocks/ListState';

/** #2956: a truly empty list shows one create action, in its empty state. The header hides its copy only then. */
const header = <button type="button">New record</button>;
const create = (onClick = vi.fn()) => ({ label: 'New record', onClick, create: true });
const buttons = () => screen.queryAllByRole('button', { name: 'New record' });

describe('#2956 one create action on an empty list', () => {
  it('keeps the empty state button and hides the header copy', async () => {
    const onClick = vi.fn();
    render(<ListPage title="Records" primaryAction={header}><ListState variant="empty" title="No records yet" action={create(onClick)} /></ListPage>);
    expect(buttons()).toHaveLength(1);
    await userEvent.click(buttons()[0]);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('applies to the empty state of a table', () => {
    render(<ListPage title="Records" primaryAction={header}>
      <DataTable rows={[]} columns={[{ key: 'a', header: 'A', cell: () => null }]} rowKey={() => ''} tableId="empty-create" state="empty" emptyAction={create()} />
    </ListPage>);
    expect(buttons()).toHaveLength(1);
    expect(screen.getByTestId('list-page-header')).not.toContainElement(buttons()[0]);
  });

  it('keeps the header button when a filter hides every row, and shows it again once rows arrive', () => {
    const page = (body: React.ReactNode) => <ListPage title="Records" primaryAction={header}>{body}</ListPage>;
    const { rerender } = render(page(<ListState variant="empty" title="No match" action={{ label: 'Clear all filters', onClick: vi.fn() }} />));
    expect(screen.getByTestId('list-page-header')).toContainElement(buttons()[0]);
    rerender(page(<ListState variant="empty" title="No records yet" action={create()} />));
    expect(screen.getByTestId('list-page-header')).not.toContainElement(buttons()[0]);
    rerender(page(<p>One record</p>));
    expect(screen.getByTestId('list-page-header')).toContainElement(buttons()[0]);
  });

  it('keeps the other header actions of an empty list', () => {
    render(<ListPage title="Records" besidePrimaryAction={<button type="button">Import</button>} primaryAction={header}>
      <ListState variant="empty" title="No records yet" action={create()} />
    </ListPage>);
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    expect(buttons()).toHaveLength(1);
  });

  it('hides the page header copy when the empty list sits in a nested list without a header', () => {
    render(<ListPage title="Records" primaryAction={header}>
      <ListPage title="Inner" hideHeader><ListState variant="empty" title="No records yet" action={create()} /></ListPage>
    </ListPage>);
    expect(buttons()).toHaveLength(1);
  });

  it('offers no create action to a person who may not create', () => {
    render(<ListPage title="Records"><ListState variant="empty" title="No records yet" /></ListPage>);
    expect(buttons()).toHaveLength(0);
  });
});
