import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { DataTable, type Column } from '@/src/components/ui';

type Row = { id: string; name: string; group: string };
const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: (row) => row.name }];
const table = (rows: Row[]) => <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} groupBy={(row) => row.group} engine="grid" />;

describe('the library grid keeps its groups open when the rows change', () => {
  it('a group nobody closed still shows its rows after new rows arrive', async () => {
    const first: Row[] = [{ id: 'a', name: 'Report A', group: 'Pipe rack' }, { id: 'b', name: 'Report B', group: 'Quay wall' }];
    const { rerender } = render(table(first));
    expect(screen.getByText('Report A')).toBeInTheDocument();
    rerender(table([...first, { id: 'c', name: 'Report C', group: 'Quay wall' }]));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.getByText('Report A')).toBeInTheDocument();
    expect(screen.getByText('Report C')).toBeInTheDocument();
  });
});
