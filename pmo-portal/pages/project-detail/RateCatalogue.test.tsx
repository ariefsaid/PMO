import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ listPage: vi.fn(), listItems: vi.fn(), listRates: vi.fn(), listVariants: vi.fn(), addVariants: vi.fn(), setDefaultVariant: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { rateCatalogue: api } }));
vi.mock('@/src/lib/import', () => ({ makeRateCatalogueImportDescriptor: () => ({ create: async () => ({ id: 'saved' }) }) }));
vi.mock('@/src/components/import', () => ({ ImportWizard: ({ descriptor, onImportComplete }: {
  descriptor: { create: (row: object) => Promise<unknown> }; onImportComplete?: () => void;
}) => <div>Import wizard<button onClick={() => void descriptor.create({})}>Save first row</button>
  <button onClick={onImportComplete}>Finish all rows</button></div> }));
import { analyticsClient } from '@/src/lib/analytics/client';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback, i18n: { language: 'en' } }) }));
import RateCatalogue from './RateCatalogue';
describe('Rate catalogue', () => {
  beforeEach(() => { vi.clearAllMocks(); api.listPage.mockResolvedValue({ items: [], rates: [], hasMoreItems: false, hasMoreRates: false }); api.listItems.mockResolvedValue([]); api.listRates.mockResolvedValue([]); api.listVariants.mockResolvedValue([]); });
  it('shows an import action on the empty catalogue for a writer', async () => {
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    expect(await screen.findByText('No catalogue items')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Import wizard')).toBeInTheDocument();
  });
  it('shows rates without a write action for a reader', async () => {
    api.listPage.mockResolvedValue({ items: [{ id: 'i', item_code: 'A', description: 'Weld', unit: 'm', category: '', class: '' }], rates: [{ item_id: 'i', variant_id: 'v', rate: 120, effective_from: '2026-01-01' }], hasMoreItems: false, hasMoreRates: false });
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    api.listRates.mockResolvedValue([{ item_id: 'i', variant_id: 'v', rate: 120, effective_from: '2026-01-01' }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText(/Weld/)).toBeInTheDocument();
    expect(screen.getByText(/120/)).toBeInTheDocument();
    expect(screen.getByText('1 Jan 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });
  it('requests subsequent item and rate pages on demand', async () => {
    api.listPage.mockImplementation(async (_project, itemPage, ratePage) => ({
      items: [{ id: 'i', item_code: 'A', description: 'Weld', unit: 'm' }],
      rates: [{ item_id: 'i', variant_id: 'v', rate: ratePage ? 200 : 100, effective_from: '2026-01-01' }],
      hasMoreItems: itemPage === 0, hasMoreRates: ratePage === 0,
    }));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText(/100/)).toBeInTheDocument();
    expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0);
    await userEvent.click(screen.getByRole('button', { name: 'Next rate history' }));
    expect(await screen.findByText(/200/)).toBeInTheDocument();
    expect(api.listPage).toHaveBeenCalledWith('p1', 0, 1);
    await userEvent.click(screen.getByRole('button', { name: 'Next items' }));
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 1, 0));
    expect(api.listRates).not.toHaveBeenCalled();
    expect(api.listItems).not.toHaveBeenCalled();
  });

  it('lets a writer retry an unsuccessful read', async () => {
    api.listPage.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ items: [], rates: [], hasMoreItems: false, hasMoreRates: false });
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('No locations yet. Add a location.')).toBeInTheDocument());
  });
});

it('reports a completed catalogue import only after the whole file succeeds', async () => {
  const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
  try {
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await userEvent.click(screen.getByText('Save first row'));
    expect(capture).not.toHaveBeenCalledWith('user_job_done', expect.anything());
    await userEvent.click(screen.getByText('Finish all rows'));
    expect(capture).toHaveBeenCalledWith('user_job_done', { job_id: 'CF-FIN-1', duration_ms: expect.any(Number) });
  } finally { capture.mockRestore(); }
});
