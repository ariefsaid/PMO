import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DataTable, type Column } from '@/src/components/ui';
import { Checkbox } from '@/src/components/blocks/Checkbox';

type Row = { id: string; name: string };
const rows: Row[] = [{ id: 'a', name: 'Bill A' }, { id: 'b', name: 'Bill B' }];

// The screen rebuilds its columns on every render, and the checked state lives in the screen, not in the row.
const Picker: React.FC = () => {
  const [picked, setPicked] = useState<Set<string>>(new Set(['a']));
  const columns: Column<Row>[] = [
    { key: 'pick', header: 'Pick', cell: (row) => (
      <Checkbox
        label={`Pick ${row.name}`}
        checked={picked.has(row.id)}
        onChange={(on) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(row.id); else next.delete(row.id); return next; })}
      />
    ) },
    { key: 'name', header: 'Name', cell: (row) => row.name },
  ];
  return <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} engine="grid" />;
};

describe('the library grid keeps its cells when the screen passes new columns', () => {
  it('a clicked checkbox stays the same element, keeps focus and shows the new state', () => {
    render(<Picker />);
    const box = screen.getByRole('checkbox', { name: 'Pick Bill A' });
    box.focus();
    fireEvent.click(box);
    expect(box.isConnected).toBe(true);
    expect(box).toHaveAttribute('aria-checked', 'false');
    expect(document.activeElement).toBe(box);
  });

  it('keeps the sticky header and pinned cells in the table\'s own layer, under a form bar on the page', () => {
    render(<Picker />);
    expect(screen.getByRole('table').closest('[data-slot=data-grid-table-viewport]')).toHaveClass('isolate');
  });
});
