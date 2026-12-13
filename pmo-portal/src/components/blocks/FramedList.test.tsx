import React from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FramedList, FramedListItem, FramedProgressRow, ListFrame, RemovableListItem, LinkedListTile } from './FramedList';

describe('FramedList', () => {
  it('keeps a linked record tile and its destination accessible', () => {
    render(<MemoryRouter><LinkedListTile surface to="/records/1">Open record</LinkedListTile></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Open record' });
    expect(link).toHaveAttribute('href', '/records/1');
    expect(link).toHaveClass('min-h-11', 'border', 'bg-card');
  });

  it('keeps removable entries and their actions in the list', () => {
    render(<ul><RemovableListItem><span>Task A</span><button>Remove task</button></RemovableListItem><RemovableListItem compact><span>Finance</span><button>Remove role</button></RemovableListItem></ul>);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveClass('bg-secondary/40', 'gap-2');
    expect(rows[1]).toHaveClass('gap-1', 'px-2');
    expect(rows[0]).toContainElement(screen.getByRole('button', { name: 'Remove task' }));
    expect(rows[1]).toContainElement(screen.getByRole('button', { name: 'Remove role' }));
  });

  it('keeps grouped list content and its accessible name in one surface', () => {
    render(<ListFrame clip role="list" aria-label="Names"><div role="listitem">Engineer</div></ListFrame>);
    const list = screen.getByRole('list', { name: 'Names' });
    expect(list).toHaveClass('rounded-card', 'border', 'bg-card', 'overflow-hidden');
    expect(list).toContainElement(screen.getByRole('listitem'));
  });

  it('retains the list name, rows, responsive classes and ref', () => {
    const ref = React.createRef<HTMLUListElement>();
    render(<FramedList ref={ref} surface aria-label="Budget categories" className="sm:hidden"><li>Materials</li></FramedList>);
    const list = screen.getByRole('list', { name: 'Budget categories' });
    expect(ref.current).toBe(list);
    expect(list).toHaveClass('divide-y', 'border', 'bg-card', 'sm:hidden');
    expect(list).toContainElement(screen.getByRole('listitem'));
  });

  it('keeps a progress row and its action in a labelled list', () => {
    render(<FramedList aria-label="Delivery phases"><li>Design <button>Edit progress</button></li></FramedList>);
    expect(screen.getByRole('list', { name: 'Delivery phases' })).toContainElement(screen.getByRole('button', { name: 'Edit progress' }));
  });

  it('gives progress details room above wrapping actions on a narrow row', () => {
    render(<FramedList aria-label="Phases"><FramedProgressRow progress={<span>Half</span>} actions={<button>Edit</button>}>Delivery phase</FramedProgressRow></FramedList>);
    const row = screen.getByRole('listitem');
    expect(row).toHaveClass('grid-cols-[64px_minmax(0,1fr)]');
    expect(row).toContainElement(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Delivery phase')).toBeInTheDocument();
  });

  it('keeps separately framed rows and their actions as list items', () => {
    render(<ul><FramedListItem compact><button>Review draft</button></FramedListItem><FramedListItem roomy>Pending</FramedListItem></ul>);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveClass('p-2', 'gap-1');
    expect(rows[0]).toContainElement(screen.getByRole('button', { name: 'Review draft' }));
    expect(rows[1]).toHaveClass('p-2.5', 'gap-2');
  });

  it('supports the matching control and panel corner treatments', () => {
    render(<><FramedList radius="control" surface aria-label="Groups" /><FramedList radius="panel" aria-label="Approvers" /></>);
    expect(screen.getByRole('list', { name: 'Groups' })).toHaveClass('rounded-control', 'bg-card');
    expect(screen.getByRole('list', { name: 'Approvers' })).toHaveClass('rounded-card');
  });

  it('allows compact, surfaced inset rows with links', () => {
    render(<ul><FramedListItem inset radius="compact" surface><a href="/work-orders/1">Work order</a></FramedListItem></ul>);
    const row = screen.getByRole('listitem');
    expect(row).toHaveClass('rounded-md', 'border', 'p-3', 'bg-card');
    expect(row).toContainElement(screen.getByRole('link', { name: 'Work order' }));
  });

  it('lets an inset row keep its own grid layout', () => {
    render(<ul><FramedListItem inset className="grid gap-3"><button>Remove item</button></FramedListItem></ul>);
    const row = screen.getByRole('listitem');
    expect(row).toHaveClass('rounded-card', 'p-3', 'grid');
    expect(row).toContainElement(screen.getByRole('button', { name: 'Remove item' }));
  });
});
