import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OpenChecksWarning } from './OpenChecksWarning';
import { SectionMaterialCheck } from './SectionMaterialCheck';

const h = vi.hoisted(() => ({ error: true, retry: vi.fn(), rows: [] as unknown[], stockReads: [] as boolean[] }));
vi.mock('@/src/hooks/useWorkOrderChecks', () => ({ useWorkOrderChecks: () => ({ isError: h.error, data: h.error ? undefined : [{ name: 'Check site', status: 'Open' }], refetch: h.retry }) }));
vi.mock('@/src/hooks/useWorkOrderSectionMaterials', () => ({ useSectionMaterialCheck: () => ({ isError: h.error, data: h.error ? undefined : h.rows, refetch: h.retry }) }));
vi.mock('@/src/hooks/useStock', () => ({ useStockItems: (_filters: unknown, options?: { enabled?: boolean }) => { h.stockReads.push(options?.enabled !== false); return { data: [] }; } }));

beforeEach(() => { h.error = true; h.rows = []; h.stockReads = []; h.retry.mockReset(); });
describe('work order dependent reads', () => {
  it('retries unavailable issue checks then shows the open check', async () => {
    const view = render(<OpenChecksWarning projectId="p" workOrderId="w" />);
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.retry).toHaveBeenCalled();
    h.error = false;
    view.rerender(<OpenChecksWarning projectId="p" workOrderId="w" />);
    expect(screen.getByText('Still open: Check site')).toBeInTheDocument();
  });
  it('starts the stock item read only when the material check opens', async () => {
    h.error = false;
    h.rows = [{ sectionId: null, itemId: 'i1', planQty: 1, requestedQty: 0, remainingQty: 1, overAllocated: false }];
    render(<SectionMaterialCheck workOrderId="w" sections={[]} />);
    expect(h.stockReads.filter(Boolean)).toHaveLength(0);
    await userEvent.click(screen.getByText('Material check'));
    expect(h.stockReads.filter(Boolean)).toHaveLength(1);
  });
  it('retries an unavailable material check and preserves successful empty output', async () => {
    const view = render(<SectionMaterialCheck workOrderId="w" sections={[]} />);
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.retry).toHaveBeenCalled();
    h.error = false;
    view.rerender(<SectionMaterialCheck workOrderId="w" sections={[]} />);
    expect(view.container).toBeEmptyDOMElement();
  });
});
