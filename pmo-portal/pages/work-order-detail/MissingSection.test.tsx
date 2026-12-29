import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MissingStep } from '@/src/lib/workOrderMissing';

const h = vi.hoisted(() => ({
  recon: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  exportTable: vi.fn(),
  reconciliation: vi.fn(),
  closeout: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  inspections: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  pages: null as null | Array<{ data: unknown[]; hasMore: boolean; isLoading: boolean; isError: boolean; refetch: () => void }>,
}));
vi.mock('@/src/hooks/useBillingStages', () => ({ useBillingReconciliation: (_project: string, _order: string, page: number) => h.pages?.[page] ?? h.recon }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { billingStages: { reconciliation: h.reconciliation } } }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportTable: h.exportTable, busy: false }) }));
vi.mock('@/src/hooks/useCloseoutChecklist', () => ({ useWorkOrderCloseoutItems: () => h.closeout }));
vi.mock('@/src/hooks/useThirdPartyInspections', () => ({ useWorkOrderInspections: () => h.inspections }));
import { MissingSection } from './MissingSection';

const step: MissingStep = { id: 's1', position: 1, name: 'Step one', ownerRole: 'Finance', done: false, attachments: [{ id: 'a1', name: 'Doc a', required: true, attached: false }] };
const line = { id: 'l1', boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', accepted: 6 };
const props = { workOrderId: 'w1', projectId: 'p1', status: 'Issued', scopeLines: [], canBilling: true };

beforeEach(() => {
  h.recon = { data: [], isLoading: false, isError: false, refetch: vi.fn() };
  h.exportTable.mockReset();
  h.reconciliation.mockReset();
  h.pages = null;
  h.closeout = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.inspections = { data: [], isPending: false, isError: false, refetch: vi.fn() };
});

describe('MissingSection', () => {
  describe('#3852 the open required items', () => {
    const item = (id: string, over = {}) => ({ id, position: 1, name: `Paper ${id}`, required: true, doneOn: null, ownerJobRole: null, dependsOnId: null, ...over });
    const inspection = (id: string, over = {}) => ({ id, title: `Inspection ${id}`, status: 'requested', result: 'pending', waived_at: null, required_for: ['billing'], ...over });
    it('counts and lists four open required items and one open inspection, with who completes each', () => {
      h.closeout.data = [item('1', { ownerJobRole: 'quality_inspector' }), item('2'), item('3'), item('4'), item('5', { required: false }), item('6', { doneOn: '2026-01-01' })];
      h.inspections.data = [inspection('a'), inspection('b', { status: 'reported', result: 'pass' }), inspection('c', { required_for: [] })];
      render(<MissingSection {...props} />);
      expect(screen.getByTestId('missing-required-count')).toHaveTextContent('Open required items: 5 (close-out 4, inspections 1).');
      expect(screen.getAllByTestId('missing-closeout')).toHaveLength(4);
      expect(screen.getAllByTestId('missing-closeout')[0]).toHaveTextContent('Who adds it: Quality Inspector');
      expect(screen.getAllByTestId('missing-closeout')[1]).toHaveTextContent('Who adds it: Finance, Project Manager or Admin');
      expect(screen.getByTestId('missing-inspection')).toHaveTextContent('Inspection a');
      expect(screen.queryByTestId('missing-empty')).toBeNull();
    });
    it('says nothing is missing, and shows no count, when every required item is done', () => {
      h.closeout.data = [item('6', { doneOn: '2026-01-01' })];
      h.inspections.data = [inspection('b', { status: 'reported', result: 'pass' })];
      h.recon.data = [{ boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', progressQty: 6, billedQty: 6 }];
      render(<MissingSection {...props} scopeLines={[line]} />);
      expect(screen.getByTestId('missing-empty')).toHaveTextContent('Nothing is missing: no open required items or steps');
      expect(screen.queryByTestId('missing-required-count')).toBeNull();
    });
    it('never says nothing is missing while either read is pending or failed', async () => {
      h.closeout = { ...h.closeout, data: undefined, isPending: true };
      const view = render(<MissingSection {...props} />);
      expect(screen.queryByTestId('missing-empty')).toBeNull();
      h.closeout = { ...h.closeout, data: [], isPending: false };
      h.inspections = { ...h.inspections, data: undefined, isError: true };
      view.rerender(<MissingSection {...props} />);
      expect(screen.queryByTestId('missing-empty')).toBeNull();
      await userEvent.setup().click(screen.getByRole('button', { name: /retry/i }));
      expect(h.inspections.refetch).toHaveBeenCalled();
    });
  });
  it('does not claim close-out readiness before any work is reported', () => {
    render(<MissingSection {...props} />);
    expect(screen.getByTestId('missing-empty')).toHaveTextContent('No work quantities have been reported yet.');
    expect(screen.queryByText(/Nothing is missing/)).toBeNull();
  });
  it('AC-WML-006 lists steps passed through the seam, their missing attachments and who adds them', () => {
    render(<MissingSection {...props} steps={[step]} />);
    expect(screen.getByTestId('missing-step')).toHaveTextContent('Step one');
    expect(screen.getByTestId('missing-step')).toHaveTextContent('Who adds it: Finance');
    expect(screen.getByTestId('missing-step-attachment')).toHaveTextContent('Doc a');
    expect(screen.getByTestId('missing-step-attachment')).toHaveTextContent('Nothing is attached yet for step "Step one"');
  });

  it('AC-WML-006 lists quantity reported not accepted and accepted not claimed from the existing reads', () => {
    h.recon.data = [{ boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', progressQty: 10, billedQty: 2 }];
    render(<MissingSection {...props} scopeLines={[line]} />);
    expect(screen.getByTestId('missing-quantity-accept')).toHaveTextContent('4');
    expect(screen.getByTestId('missing-quantity-claim')).toHaveTextContent('4');
    expect(screen.getByTestId('missing-quantity-claim')).toHaveTextContent('Finance or an Admin');
  });

  it('AC-WML-006 with no step source passed, only quantity rows show and nothing breaks', () => {
    h.recon.data = [{ boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', progressQty: 10, billedQty: 6 }];
    render(<MissingSection {...props} scopeLines={[line]} />);
    expect(screen.queryByTestId('missing-step')).toBeNull();
    expect(screen.getByTestId('missing-quantity-accept')).toBeInTheDocument();
  });

  it('AC-WML-006 Export sends the rows to the shared CSV export', async () => {
    render(<MissingSection {...props} steps={[step]} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(h.exportTable).toHaveBeenCalledTimes(1);
    const [table, , format] = h.exportTable.mock.calls[0];
    expect(format).toBe('csv');
    expect(table.body.map((r: string[]) => r[0])).toEqual(['Step one', 'Doc a']);
  });

  it('loads one reconciliation page at a time and exports all rows only on request', async () => {
    const first = { boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', progressQty: 10, billedQty: 2 };
    const second = { boqItemId: 'b2', itemCode: 'A2', description: 'Cable', unit: 'm', progressQty: 8, billedQty: 1 };
    h.pages = [ { ...h.recon, data: [first], hasMore: true }, { ...h.recon, data: [second], hasMore: false } ];
    h.reconciliation.mockResolvedValue([first, second]);
    render(<MissingSection {...props} scopeLines={[line, { ...line, id: 'l2', boqItemId: 'b2', itemCode: 'A2', description: 'Cable' }]} />);
    expect(screen.getByTestId('missing-list')).toHaveTextContent('Pipe');
    expect(screen.getByTestId('missing-list')).not.toHaveTextContent('Cable');
    expect(h.reconciliation).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('missing-list')).toHaveTextContent('Cable');
    expect(screen.getByTestId('missing-list')).not.toHaveTextContent('Pipe');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(h.exportTable).toHaveBeenCalledTimes(1));
    expect(h.reconciliation).toHaveBeenCalledWith('p1', 'w1');
    expect(h.exportTable.mock.calls[0][0].body.map((r: string[]) => r[0])).toEqual(['A1 · Pipe', 'A2 · Cable', 'A1 · Pipe', 'A2 · Cable']);
  });

  it('AC-WML-006 empty says nothing is missing and offers no export', () => {
    render(<MissingSection {...props} />);
    expect(screen.getByTestId('missing-empty')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
  });

  it('AC-WML-006 a failed source shows its own error with retry, not a partial list', async () => {
    const retry = vi.fn();
    render(<MissingSection {...props} steps={[step]} stepsError onRetrySteps={retry} />);
    expect(screen.queryByText('Step one')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(retry).toHaveBeenCalled();
    expect(h.recon.refetch).toHaveBeenCalled();
  });

  it('AC-WML-006 loading shows a loading state, not the empty message', () => {
    render(<MissingSection {...props} stepsLoading />);
    expect(screen.queryByTestId('missing-empty')).toBeNull();
    expect(screen.queryByTestId('missing-list')).toBeNull();
  });

  it('AC-WML-006 a closed work order says so and lists nothing', () => {
    render(<MissingSection {...props} status="Closed" steps={[step]} />);
    expect(screen.getByTestId('missing-closed')).toBeInTheDocument();
    expect(screen.queryByTestId('missing-step')).toBeNull();
  });

  it('AC-WML-006 a caller who may not see billing gets step rows but no quantity-to-claim rows', () => {
    h.recon.data = [{ boqItemId: 'b1', itemCode: 'A1', description: 'Pipe', unit: 'm', progressQty: 10, billedQty: 0 }];
    render(<MissingSection {...props} canBilling={false} scopeLines={[line]} steps={[step]} />);
    expect(screen.getByTestId('missing-step')).toBeInTheDocument();
    expect(screen.queryByTestId('missing-quantity-claim')).toBeNull();
  });
});
