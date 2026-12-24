/** #3630: a section whose read fails names what failed and offers Retry. The message stays while Retry reads again. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AuthContext } from '@/src/auth/AuthContext';

const h = vi.hoisted(() => ({ query: {} as Record<string, unknown>, refetch: vi.fn() }));
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQuery: () => h.query }));
vi.mock('@/src/hooks/useBillingSteps', () => ({ useBoardWorkOrderSteps: () => h.query }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ usePriorRequests: () => h.query }));
vi.mock('@/src/hooks/useSubcontract', () => ({ usePoPosition: () => h.query }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => h.query }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (role: string) => role }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderListEntries: () => ({ data: [{ id: 'a1', name: 'North', archived_at: null }] }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useSavedRentalChecks: () => h.query, useRentalInvoiceChoices: () => h.query, useRefreshRentalChecks: () => vi.fn(),
}));
vi.mock('@/src/hooks/useTaskProofs', () => ({ useTaskProofs: () => h.query, useTaskProofMutations: () => ({ add: {}, remove: {} }) }));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({
  useExpenseReceipts: () => ({ list: h.query, upload: {}, archive: {}, download: vi.fn(), progress: null, uploadError: null, clearUploadError: vi.fn() }),
}));

import BillingBoardWorkOrderSteps from '@/pages/BillingBoardWorkOrderSteps';
import { PriorRequestsList } from '@/pages/materialRequests/PriorRequests';
import { SubcontractBillLines } from '@/pages/procurement/SubcontractBillLines';
import { StockTagsPanel } from '@/pages/stock/StockTagsPanel';
import { StockDocumentAttachments } from '@/pages/stock/StockDocumentAttachments';
import RentalCheckHistory from '@/pages/equipment/RentalCheckHistory';
import BoqAreaRates from '@/pages/project-detail/BoqAreaRates';
import { ExpenseReceiptsCard } from '@/pages/expenses/ExpenseReceiptsCard';
import { TaskProofPanel } from '@/src/components/tasks/TaskProofPanel';
import { WorkOrderOpenTasks } from '@/src/components/tasks/WorkOrderOpenTasks';

const failed = () => ({ data: undefined, isPending: false, isLoading: false, isError: true, isFetching: false, refetch: h.refetch });
const rereading = () => ({ ...failed(), isPending: true, isLoading: true, isError: false, isFetching: true });
const signedIn = { currentUser: { id: 'u1', org_id: 'o1' } } as unknown as React.ContextType<typeof AuthContext>;
const page = (node: React.ReactElement) => (
  <QueryClientTestProvider><MemoryRouter><AuthContext.Provider value={signedIn}><ToastProvider>{node}</ToastProvider></AuthContext.Provider></MemoryRouter></QueryClientTestProvider>
);

const SECTIONS: Array<[string, RegExp, () => React.ReactElement]> = [
  ['billing board work order steps', /billing steps could not be loaded|boardError/i, () => <BillingBoardWorkOrderSteps projectId="p1" />],
  ['earlier material requests', /earlier requests could not be loaded/i, () => <PriorRequestsList workOrderId="w" itemId="i" prior={3} open />],
  ['subcontract bill lines', /subcontract position could not be loaded/i, () => <SubcontractBillLines poId="po" currency="IDR" onChange={vi.fn()} error={null} />],
  ['stock tags', /tags.*(could not be loaded|loadError)/i, () => <StockTagsPanel />],
  ['stock document files', /(attachments could not be loaded|files\.loadError)/i, () => <StockDocumentAttachments orgId="o1" documentId="d" canWrite={false} status="Draft" />],
  ['saved rental checks', /saved rental checks could not be loaded/i, () => <RentalCheckHistory assetId="a" />],
  ['area rates', /area rates could not be loaded/i, () => <BoqAreaRates boqItemId="b" catalogueItemId={null} />],
  ['expense receipts', /receipts could not be loaded/i, () => <ExpenseReceiptsCard claimId="c" canWrite={false} />],
  ['task proof', /proof.*(could not be loaded|loadFailed)/i, () => <TaskProofPanel taskId="t" status="In Progress" proofRequired canAttach={false} canSetStatus={false} onMarkDone={vi.fn()} />],
  ['open tasks of a work order', /(tasks could not be loaded|workOrderTasks\.loadFailed)/i, () => <WorkOrderOpenTasks projectId="p" workOrderId="w" />],
];

beforeEach(() => { h.refetch.mockReset(); h.query = failed(); });

describe('#3630 failed sections', () => {
  it.each(SECTIONS)('%s: names the failure, retries its read, and keeps the message during the retry', async (_name, message, node) => {
    const view = render(page(node()));
    expect(screen.getByText(message)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalledTimes(1);

    h.query = rereading();
    view.rerender(page(node()));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Trying again/ })).toBeInTheDocument();
  });
});
