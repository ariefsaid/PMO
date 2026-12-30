import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HydratedPrimitive } from './HydratedPrimitive';
import { registry } from '@/src/lib/viewspec/registry';
import type { CompiledPanel } from '@/src/lib/viewspec/types';
import i18next from 'i18next';
import { BahasaProvider } from '@/test/bahasa';
import viewBuilderEn from '@/public/locales/en/viewBuilder.json';

i18next.addResourceBundle('en', 'viewBuilder', viewBuilderEn, true, true);

const panel = (primitive: string) => ({ id: 'metric', primitive, props: {}, compiledQuery: { entity: 'items', resolvedSelect: ['status', 'value'], resolvedGroupBy: 'status' } }) as unknown as CompiledPanel;

describe('hydrated unknown figures', () => {
  it('uses human column labels for saved view data', () => {
    const tablePanel = { ...panel('DataTable'), compiledQuery: { entity: 'projects', resolvedSelect: ['code', 'name', 'status'] } } as CompiledPanel;
    render(<MemoryRouter><HydratedPrimitive panel={tablePanel} data={[{ code: 'P-1', name: 'Project', status: 'Ongoing' }]} /></MemoryRouter>);
    expect(screen.getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Stage' })).toBeInTheDocument();
  });
  it('F3 omits unknown bars and progress while retaining a known zero', () => {
    const view = render(<MemoryRouter><HydratedPrimitive panel={panel('StatusBarChart')} data={[{ status: 'Unknown', value: null }, { status: 'Known', value: 0 }]} /></MemoryRouter>);
    const table = screen.getByRole('table');
    expect(within(table).queryByText('Unknown')).not.toBeInTheDocument();
    expect(within(table).getByText('Known').closest('tr')).toHaveTextContent('0');
    expect(screen.getByText(/1.*unknown/i)).toBeInTheDocument();
    view.rerender(<MemoryRouter><HydratedPrimitive panel={panel('StatusBarChart')} data={[]} /></MemoryRouter>);
    expect(screen.getByLabelText('Value unknown')).toBeInTheDocument();
    view.rerender(<MemoryRouter><HydratedPrimitive panel={panel('ProgressBar')} data={[{ value: null }]} /></MemoryRouter>);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    view.rerender(<MemoryRouter><HydratedPrimitive panel={panel('ProgressBar')} data={[{ value: 0 }]} /></MemoryRouter>);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });
  it('#2087 the scrolling fallback is a named region the keyboard can reach', () => {
    // Only a registered primitive with no case of its own reaches the fallback; none exists today.
    vi.spyOn(registry, 'get').mockReturnValueOnce(registry.get('Card'));
    render(<MemoryRouter><HydratedPrimitive panel={panel('NotWiredYet')} data={[{ value: 1 }]} /></MemoryRouter>);
    expect(screen.getByRole('region', { name: 'metric' })).toHaveAttribute('tabindex', '0');
  });
});

describe('#2480 a table cut at the row cap says so', () => {
  const tablePanel = { ...panel('DataTable'), compiledQuery: { entity: 'projects', resolvedSelect: ['code', 'name'] } } as CompiledPanel;
  const rows = Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, code: `P-${i}`, name: `Project ${i}` }));
  const cut = Object.assign([...rows], { total: 517 });

  it('names the number shown and the total, on a table panel and on a one-table view', () => {
    const view = render(<MemoryRouter><HydratedPrimitive panel={tablePanel} data={cut} /></MemoryRouter>);
    expect(screen.getByRole('status')).toHaveTextContent(/^Showing 500 of 517$/);
    view.unmount();
    render(<MemoryRouter><HydratedPrimitive panel={tablePanel} data={cut} listFrame={{ title: 'My projects' }} /></MemoryRouter>);
    expect(screen.getByText('Showing 500 of 517')).toHaveAttribute('role', 'status');
  });

  it('says it in Indonesian', () => {
    render(<MemoryRouter><BahasaProvider><HydratedPrimitive panel={tablePanel} data={cut} /></BahasaProvider></MemoryRouter>);
    expect(screen.getByText('Menampilkan 500 dari 517')).toBeInTheDocument();
  });

  it('shows no notice on a whole list', () => {
    render(<MemoryRouter><HydratedPrimitive panel={tablePanel} data={rows} /></MemoryRouter>);
    expect(screen.queryByText(/^Showing 500 of/)).not.toBeInTheDocument();
  });
});
