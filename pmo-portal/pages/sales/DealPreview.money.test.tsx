import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import { DealPreview } from './SalesParts';
import type { SalesModel } from './useSalesModel';

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));

const m = { t: (_key: string, fallback?: string) => fallback ?? _key, openRecord: vi.fn() } as unknown as SalesModel;
const deal = {
  id: 'p1', name: 'Small deal', status: 'Leads', client_name: 'Acme', currency: 'USD', contract_value: 0.5,
  go_probability: 0.5, get_probability: 1, win_probability: 0.5, tax_treatment: null,
} as unknown as PipelineProject;

describe('deal preview amounts (#2199)', () => {
  it('shows a value and a weighted value under one unit exactly, never as zero', () => {
    render(<MemoryRouter><DealPreview m={m} deal={deal} onClose={vi.fn()} /></MemoryRouter>);
    const figure = (name: string) => within(screen.getByText(name).parentElement as HTMLElement);
    expect(figure('Value').getByText('$0.50')).toBeInTheDocument();
    expect(figure('Weighted').getByText('$0.25')).toBeInTheDocument();
  });
});
