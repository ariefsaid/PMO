import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { pickOption } from '@/src/test/pickCombobox';
import { render as rtlRender, screen, within } from '@testing-library/react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
// C11: the follow-up task button mounts with its host page now, so every render here runs
// inside the shared test query client and the button's open-task read is stubbed quiet.
const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientTestProvider>{ui}</QueryClientTestProvider>, options)) as typeof rtlRender;
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: { ...actual.repositories, task: { ...actual.repositories.task, findOpenForRecord: async () => null } } };
});

import userEvent from '@testing-library/user-event';
import { tableCell } from '@/src/test/tableCell';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  req: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  waiting: { data: [] as unknown[] },
  pins: { data: [] as unknown[] },
  dnSettings: { data: { enabled: false, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] } },
  userId: 'u-approver',
  keepers: [{ warehouse_id: 'w1', user_id: 'u-approver' }] as unknown[],
  decide: { mutateAsync: vi.fn(), isPending: false },
  doc: { data: undefined as unknown, isPending: false },
  purchases: { data: [] as unknown[], isPending: false, isError: false },
  desktop: true,
}));

vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: () => h.req,
  useStepPins: () => h.pins,
  useRequestPurchaseLines: () => h.purchases,
  useWaitingForMe: () => h.waiting,
  useDeliveryNoteSettings: () => h.dnSettings,
  useMaterialRequestMutations: () => ({
    decide: h.decide, cancel: { mutateAsync: vi.fn(), isPending: false }, retryTransfer: { mutateAsync: vi.fn(), isPending: false }, setManifestNumber: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockDocument: () => h.doc,
  useStockWarehouses: () => ({ data: [{ id: 'w1', code: 'MAIN', name: 'Main store', kind: 'central', archived_at: null }] }),
  useStockKeepers: () => ({ data: h.keepers }),
  useMyStockLocations: () => ((rows: { user_id: string; warehouse_id: string }[], me: string) => { const ids = new Set(rows.filter((k) => k.user_id === me).map((k) => k.warehouse_id)); return { ids, keeps: (id?: string | null) => !!id && ids.has(id), keepsAny: ids.size > 0, isError: false, isPending: false, refetch: () => undefined }; })(h.keepers as { user_id: string; warehouse_id: string }[], h.userId),
}));
// The record carries its work order and project names; these list reads must not be asked for them.
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: (id?: string) => ({ data: id ? { id: 'w', wo_number: 'WO-WRONG', title: 'list read' } : undefined }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: (on = true) => ({ data: on ? [{ id: 'p', name: 'List read', short_name: null, code: null }] : undefined }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({
  useProfileNames: () => ({ data: [{ id: 'u-author', full_name: 'Eli Engineer' }, { id: 'u-approver', full_name: 'Pia Manager' }, { id: 'u-away', full_name: 'Finn Away' }] }),
}));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: undefined }), useProjectIdentitiesByIds: () => ({ data: undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => h.desktop }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-01' }));

import MaterialRequestDetailPage from './MaterialRequestDetail';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';

const step = (position: number, status: string, extra: Record<string, unknown> = {}) => ({
  id: `s${position}`, round: 1, position, role: 'Project Manager', jobRole: null, label: `Check ${position}`, status, decidedBy: null, actedFor: null, decidedAt: null, reason: null, ...extra,
});
const request = (over: Record<string, unknown> = {}) => ({
  id: 'r1', number: 'MRQ-0001', workOrderId: 'w', projectId: 'p', toWarehouseId: null, neededBy: '2026-11-25', note: null, status: 'pending', round: 1,
  createdBy: 'u-author', createdAt: '2026-11-19T08:00:00Z', submittedAt: '2026-11-19T08:05:00Z', transferDocumentId: null, transferCancelled: false,
  workOrder: { wo_number: 'WO-0042', title: 'Slab pour' }, project: { name: 'Harbour Road', short_name: null },
  lines: [{ id: 'l1', lineNo: 1, itemId: 'i1', itemCode: 'CEM', itemName: 'Cement', quantity: 12, planQty: 10, planSource: null, priorQty: 0, overPlanReason: 'Extra slab' }],
  steps: [step(1, 'approved', { decidedBy: 'u-away', decidedAt: '2026-11-19T09:00:00Z' }), step(2, 'open'), step(3, 'waiting')],
  events: [],
  ...over,
});
const renderPage = () => render(
  <MemoryRouter initialEntries={['/material-requests/r1']}><ToastProvider>
    <Routes><Route path="/material-requests/:requestId" element={<MaterialRequestDetailPage />} /></Routes>
  </ToastProvider></MemoryRouter>);

describe('material request detail', () => {
  beforeEach(() => {
    h.userId = 'u-approver';
    h.keepers = [{ warehouse_id: 'w1', user_id: 'u-approver' }];
    h.pins = { data: [] };
    setOrgRoleNames({});
    h.waiting = { data: [{ requestId: 'r1', stepPosition: 2, role: 'Project Manager', label: 'Check 2', actingFor: null, submittedAt: '2026-11-19T08:05:00Z' }] };
    h.req = { data: request(), isPending: false, isError: false, refetch: vi.fn() };
    h.decide.mutateAsync = vi.fn().mockResolvedValue(undefined);
  });

  it('returns to approvals through the record Back action when opened from that queue', async () => {
    render(<MemoryRouter initialEntries={['/approvals', { pathname: '/material-requests/r1', state: { pmoRowReturn: { idx: null } } }]} initialIndex={1}>
      <ToastProvider><Routes>
        <Route path="/approvals" element={<h1>Approval queue</h1>} />
        <Route path="/material-requests/:requestId" element={<MaterialRequestDetailPage />} />
      </Routes></ToastProvider>
    </MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Back to Approvals' }));
    expect(screen.getByRole('heading', { name: 'Approval queue' })).toBeVisible();
  });

  it('keeps the queue destination when the opened request is unavailable', async () => {
    h.req = { data: null, isPending: false, isError: false, refetch: vi.fn() };
    render(<MemoryRouter initialEntries={['/approvals', { pathname: '/material-requests/r1', state: { pmoRowReturn: { idx: null } } }]} initialIndex={1}>
      <ToastProvider><Routes>
        <Route path="/approvals" element={<h1>Approval queue</h1>} />
        <Route path="/material-requests/:requestId" element={<MaterialRequestDetailPage />} />
      </Routes></ToastProvider>
    </MemoryRouter>);
    await userEvent.click(screen.getByRole('link', { name: 'Back to approvals' }));
    expect(screen.getByRole('heading', { name: 'Approval queue' })).toBeVisible();
  });

  it('AC-MRQ recovery offers retry and a list destination when the read of a request fails', async () => {
    h.req = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('This request could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Request not found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.req.refetch).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Back to material requests' })).toBeInTheDocument();
  });

  // #3546: a request that does not exist is not a connection problem, so it blames none and offers no retry.
  it('AC-MRQ recovery says a request does not exist, with a list destination and no connection cause', () => {
    h.req = { data: null, isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('Request not found')).toBeInTheDocument();
    expect(screen.queryByText(/connection/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to material requests' })).toBeInTheDocument();
  });

  it('#3546 a request still being read is never shown as missing', () => {
    h.req = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Request not found')).not.toBeInTheDocument();
  });

  it.each([
    ['standard', 'From usage standards'], ['adjusted', 'Adjusted by the planner'], ['allowance', 'From material allowance'], ['none', 'No plan'],
  ])('AC-CUS-008 the approver sees the source of the snapshotted plan figure: %s', (source, label) => {
    h.req = { data: request({ lines: [{ id: 'l1', lineNo: 1, itemId: 'i1', itemCode: 'CEM', itemName: 'Cement', quantity: 12, planQty: 10, planSource: source, priorQty: 0, overPlanReason: null }] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByTestId('mrq-detail-plan-source')).toHaveTextContent(label);
  });
  it('FR-CUS-012 a request submitted before plan sources existed shows no label', () => {
    renderPage();
    expect(screen.queryByTestId('mrq-detail-plan-source')).not.toBeInTheDocument();
  });

  it('T3 the request renders inside the record shell', () => {
    renderPage();
    expect(screen.getByTestId('record-shell')).toContainElement(screen.getByTestId('mrq-chain'));
  });

  it('shows the chain with who acted and the line against plan', () => {
    renderPage();
    expect(screen.getByTestId('mrq-chain')).toHaveTextContent('Finn Away');
    expect(screen.getByText(/Over plan: Extra slab/)).toBeInTheDocument();
    expect(tableCell('Items', 'Cement', 'Plan')).toHaveTextContent(/^10\b/);
    expect(tableCell('Items', 'Cement', 'Requested before')).toHaveTextContent(/^0\b/);
    expect(tableCell('Items', 'Cement', 'New total')).toHaveTextContent(/^12\b/);
  });

  it('JOB-WAIT-3 the request says which step it waits at and for whom (never a bare "waiting")', () => {
    renderPage();
    expect(screen.getByTestId('mrq-waiting-for')).toHaveTextContent(/^Waiting for .*\(step 2 of 3\)$/);
  });

  describe('AC-TR-009 the open step names its real role', () => {
    it('shows the organisation\'s renamed built-in job role on an unpinned step', () => {
      setOrgRoleNames({ en: { storekeeper: 'Warehouse lead' } });
      h.req = {
        data: request({ steps: [step(1, 'approved'), step(2, 'open', { role: 'Engineer', jobRole: 'storekeeper' }), step(3, 'waiting')] }),
        isPending: false, isError: false, refetch: vi.fn(),
      };
      renderPage();
      const line = screen.getByTestId('mrq-waiting-for');
      expect(line).toHaveTextContent('Waiting for Check 2 · Warehouse lead (step 2 of 3)');
      expect(line).not.toHaveTextContent('Engineer');
    });

    it('keeps the localised access level when the step names no job role', () => {
      setOrgRoleNames({ en: { storekeeper: 'Warehouse lead' } });
      h.req = {
        data: request({ steps: [step(1, 'approved'), step(2, 'open', { role: 'Project Manager', jobRole: null }), step(3, 'waiting')] }),
        isPending: false, isError: false, refetch: vi.fn(),
      };
      renderPage();
      const line = screen.getByTestId('mrq-waiting-for');
      expect(line).toHaveTextContent('Waiting for Check 2 · Project Manager (step 2 of 3)');
      expect(line).not.toHaveTextContent('Warehouse lead');
    });

    it('keeps the named person on a pinned step rather than inventing a role for them', () => {
      setOrgRoleNames({ en: { storekeeper: 'Warehouse lead' } });
      h.pins = { data: [{ position: 2, role: 'Engineer', jobRole: 'storekeeper', approverId: 'u-approver' }] };
      h.req = {
        data: request({ steps: [step(1, 'approved'), step(2, 'open', { role: 'Engineer', jobRole: 'storekeeper' }), step(3, 'waiting')] }),
        isPending: false, isError: false, refetch: vi.fn(),
      };
      renderPage();
      const line = screen.getByTestId('mrq-waiting-for');
      expect(line).toHaveTextContent('Waiting for Pia Manager, Check 2 (step 2 of 3)');
      expect(line).not.toHaveTextContent('Warehouse lead');
    });
  });

  it('#2609 header names the work order (linked) and its project', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'WO-0042 · Slab pour' })).toHaveAttribute('href', '/work-orders/w');
    expect(screen.getByText(/Harbour Road/)).toBeInTheDocument();
  });

  it('docks approval on the phone and keeps the decision menu in the header', async () => {
    h.desktop = false;
    try {
      renderPage();
      expect(within(screen.getByTestId('record-mobile-primary')).getByRole('button', { name: 'Approve' })).toBeVisible();
      const header = within(screen.getByTestId('record-header'));
      expect(header.getByText('Needed by')).toBeVisible();
      await userEvent.click(header.getByRole('button', { name: 'More actions' }));
      expect(await screen.findByRole('menuitem', { name: 'Send back' })).toBeVisible();
      expect(screen.getByRole('menuitem', { name: 'Reject' })).toBeVisible();
    } finally { h.desktop = true; }
  });

  it('links the request project as well as its work order', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Harbour Road' })).toHaveAttribute('href', '/projects/p');
    expect(screen.getByRole('link', { name: 'WO-0042 · Slab pour' })).toHaveAttribute('href', '/work-orders/w');
  });

  it('AC-MRQ-013 offers Approve only for the step in my queue', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('AC-MRQ-003 never offers Approve to the author, even with the step in their queue', () => {
    h.userId = 'u-author';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('offers no decision when the step is not in my queue', () => {
    h.waiting = { data: [] };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('a middle step approves without asking for a warehouse', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    expect(h.decide.mutateAsync).toHaveBeenCalledWith({ id: 'r1', position: 2, decision: 'approve', reason: undefined, sourceWarehouseId: null });
  });

  const finalStep = () => {
    h.req = { data: request({ steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'open')] }), isPending: false, isError: false, refetch: vi.fn() };
    h.waiting = { data: [{ requestId: 'r1', stepPosition: 3, role: 'Project Manager', label: 'Check 3', actingFor: null, submittedAt: '2026-11-19T08:05:00Z' }] };
  };

  it('AC-MRQ-033 the final approver who keeps a warehouse may name it, or leave it to the keeper (FR-MRQ-011)', async () => {
    finalStep();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const confirm = screen.getAllByRole('button', { name: 'Approve' }).at(-1)!;
    expect(confirm).toBeEnabled();
    await pickOption(screen.getByLabelText(/Warehouse the material leaves from/), /Main/);
    await userEvent.click(confirm);
    expect(h.decide.mutateAsync).toHaveBeenCalledWith({ id: 'r1', position: 3, decision: 'approve', reason: undefined, sourceWarehouseId: 'w1' });
  });

  it('#3559 the request destination is never offered as the source warehouse', async () => {
    finalStep();
    h.req = { ...h.req, data: request({ toWarehouseId: 'w1', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'open')] }) };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.queryByLabelText(/Warehouse the material leaves from/)).not.toBeInTheDocument();
  });

  it('AC-MRQ-030 the final approver who keeps a warehouse can approve without choosing one', async () => {
    finalStep();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    expect(h.decide.mutateAsync).toHaveBeenCalledWith({ id: 'r1', position: 3, decision: 'approve', reason: undefined, sourceWarehouseId: null });
  });

  it('AC-MRQ-030 a final approver who keeps no warehouse is asked for none and told the keeper sends the stock', async () => {
    h.keepers = [];
    finalStep();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.queryByLabelText(/Warehouse the material leaves from/)).not.toBeInTheDocument();
    expect(screen.getByText('Approving records your decision. The stock keeper chooses the warehouse and sends the stock.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    expect(h.decide.mutateAsync).toHaveBeenCalledWith({ id: 'r1', position: 3, decision: 'approve', reason: undefined, sourceWarehouseId: null });
  });

  it('AC-MRQ-031 an approved request with no transfer yet shows the keeper "choose warehouse and send"', () => {
    h.userId = 'u-keeper';
    h.keepers = [{ warehouse_id: 'w1', user_id: 'u-keeper' }];
    h.req = { data: request({ status: 'approved', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('Approved. Choose the warehouse and send the stock.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose warehouse and send' })).toBeInTheDocument();
  });

  it.each([['u-author', 'the requester'], ['u-approver', 'an approver who keeps nothing']])('AC-MRQ-031 %s sees who acts next, and no send control (%s)', (uid) => {
    h.userId = uid;
    h.keepers = [];
    h.req = { data: request({ status: 'approved', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('Approved. The stock keeper chooses the warehouse and sends the stock next.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Choose warehouse and send' })).not.toBeInTheDocument();
  });

  it('a database refusal is shown as one plain sentence in the dialog', async () => {
    h.decide.mutateAsync = vi.fn().mockRejectedValue(new Error('MRQ_OUT_OF_ORDER: step 1 first'));
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    expect(await screen.findByText('An earlier step has not been approved yet.')).toBeInTheDocument();
  });

  it('AC-MRQ-007 links an approved request to its transfer draft', () => {
    h.req = { data: request({ status: 'approved', transferDocumentId: 'doc-9', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByRole('link', { name: 'Open the delivery document' })).toHaveAttribute('href', '/stock/documents/doc-9');
  });

  it('says so when no one holds the open step', () => {
    h.req = { data: request({ steps: [step(1, 'approved'), step(2, 'waiting'), step(3, 'waiting')] }), isPending: false, isError: false, refetch: vi.fn() };
    h.waiting = { data: [] };
    renderPage();
    expect(screen.getByText(/No approver is available/)).toBeInTheDocument();
  });

  it('#2607 shows transfer retry to a source-warehouse keeper after cancellation', () => {
    const approved = { status: 'approved', transferDocumentId: 'doc-9', transferCancelled: true, steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] };
    h.req = { data: request(approved), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.getByRole('button', { name: 'Create the transfer again' })).toBeInTheDocument();
  });

  it('#2614 hides transfer retry from a non-keeper', () => {
    h.userId = 'u-away';
    h.req = { data: request({ status: 'approved', transferDocumentId: 'doc-9', transferCancelled: true, steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Create the transfer again' })).not.toBeInTheDocument();
  });

  it('#2607 hides the transfer retry from the author', () => {
    h.userId = 'u-author';
    h.req = { data: request({ status: 'approved', transferDocumentId: 'doc-9', transferCancelled: true, steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Create the transfer again' })).not.toBeInTheDocument();
  });

  describe('#2687 printable delivery note action', () => {
    it('AC-DNP-001 shows print action when delivery notes are enabled and request is approved', () => {
      h.dnSettings = { data: { enabled: true, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] } };
      h.req = {
        data: request({ status: 'approved', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }),
        isPending: false,
        isError: false,
        refetch: vi.fn(),
      };
      renderPage();
      expect(screen.getByRole('button', { name: 'Print delivery note' })).toBeInTheDocument();
    });

    it('AC-DNP-002 hides print action when delivery notes are disabled', () => {
      h.dnSettings = { data: { enabled: false, signatureBlocks: [] } };
      h.req = {
        data: request({ status: 'approved', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }),
        isPending: false,
        isError: false,
        refetch: vi.fn(),
      };
      renderPage();
      expect(screen.queryByRole('button', { name: 'Print delivery note' })).not.toBeInTheDocument();
    });

    it('AC-DNP-003 hides print action when request is pending even if enabled', () => {
      h.dnSettings = { data: { enabled: true, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] } };
      h.req = {
        data: request({ status: 'pending', steps: [step(1, 'approved'), step(2, 'open'), step(3, 'waiting')] }),
        isPending: false,
        isError: false,
        refetch: vi.fn(),
      };
      renderPage();
      expect(screen.queryByRole('button', { name: 'Print delivery note' })).not.toBeInTheDocument();
    });
  });

  describe('#3589 the requester\'s next step on a draft', () => {
    afterEach(() => { h.desktop = true; });
    const draft = () => { h.userId = 'u-author'; h.waiting = { data: [] }; h.req = { ...h.req, data: request({ status: 'draft', steps: [] }) }; };

    it('shows Edit and send on a phone without opening the ⋯ menu', () => {
      draft(); h.desktop = false;
      renderPage();
      expect(screen.getByRole('button', { name: 'Edit and send' })).toBeVisible();
    });

    it('keeps Edit and send as the header action on a desk', () => {
      draft();
      renderPage();
      expect(screen.getByRole('button', { name: 'Edit and send' })).toBeVisible();
    });
  });

  describe('#3589 where it stands', () => {
    const posted = (qty: string) => ({ data: { status: 'Posted', posted_at: '2026-11-28T03:00:00Z', lines: [{ item_id: 'i1', quantity: qty }] }, isPending: false });
    beforeEach(() => { h.doc = { data: undefined, isPending: false }; h.purchases = { data: [], isPending: false, isError: false }; });

    it('names who holds a pending request, since when, and how late it is in words', () => {
      h.req = { ...h.req, data: request({ events: [{ id: 'e1', action: 'approved', fromStatus: null, toStatus: null, stepPosition: 1, actorId: 'u-away', actedFor: null, reason: null, createdAt: '2026-11-19T09:00:00Z' }] }) };
      renderPage();
      expect(screen.getByTestId('mrq-trace-holder')).toHaveTextContent(/Check 2/);
      expect(screen.getByTestId('mrq-trace-since')).toHaveTextContent('12 days');
      expect(screen.getByTestId('mrq-trace-late')).toHaveTextContent('Late by 6 days: needed by');
    });

    it('shows a short delivery per line with what is still outstanding, and is no longer late', () => {
      h.req = { ...h.req, data: request({ status: 'fulfilled', transferDocumentId: 'd1', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }) };
      h.doc = posted('8');
      renderPage();
      expect(screen.getByTestId('mrq-trace-holder')).toHaveTextContent('Delivered on');
      expect(screen.getByTestId('mrq-trace-short')).toHaveTextContent('1 item arrived short');
      expect(screen.queryByTestId('mrq-trace-late')).toBeNull();
      expect(screen.getByRole('columnheader', { name: 'Delivered' })).toBeInTheDocument();
      expect(screen.getByTestId('mrq-line-outstanding')).toHaveTextContent('Short by 4');
    });

    it('shows a draft transfer as still to send, with no outstanding column yet', () => {
      h.req = { ...h.req, data: request({ status: 'approved', transferDocumentId: 'd1', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }) };
      h.doc = { data: { status: 'Draft', posted_at: null, lines: [{ item_id: 'i1', quantity: '12' }] }, isPending: false };
      renderPage();
      expect(screen.getByTestId('mrq-trace-holder')).toHaveTextContent('With the stock keeper to post the delivery');
      expect(screen.getByRole('columnheader', { name: 'To send' })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: 'Outstanding' })).toBeNull();
    });

    it('lists purchases ordering the item on the project with a link, marks this work order, and shows no price', () => {
      h.purchases = { data: [{ procurementId: 'pc1', number: 'PO-0007', status: 'Ordered', neededBy: null, stockItemId: 'i1', quantity: 20, sameWorkOrder: true }], isPending: false, isError: false };
      renderPage();
      const box = screen.getByTestId('mrq-trace-purchases');
      expect(screen.getByRole('link', { name: 'PO-0007' })).toHaveAttribute('href', '/procurement/pc1');
      expect(box).toHaveTextContent('This work order');
      expect(box).toHaveTextContent('orders 20');
      expect(box).toHaveTextContent('What has arrived against a purchase shows on the purchase itself.');
      expect(box.textContent).not.toMatch(/\bRp\b|\bIDR\b|\$|\bprice\b|\btotal\b/i);
    });

    it('names no holder until the delivery document has loaded', () => {
      h.req = { ...h.req, data: request({ status: 'approved', transferDocumentId: 'd1', steps: [step(1, 'approved'), step(2, 'approved'), step(3, 'approved')] }) };
      h.doc = { data: undefined, isPending: true };
      renderPage();
      expect(screen.queryByTestId('mrq-trace-holder')).toBeNull();
    });

    it('says plainly when no purchase is visible, and when the read fails', () => {
      const { unmount } = renderPage();
      expect(screen.getByTestId('mrq-trace-purchases')).toHaveTextContent('No purchase you can see orders these items on this project.');
      unmount();
      h.purchases = { data: [], isPending: false, isError: true };
      renderPage();
      expect(screen.getByTestId('mrq-trace-purchases')).toHaveTextContent('Purchases could not be read just now.');
    });
  });

  describe('record header: held line, key facts, hidden figures', () => {
    const header = () => within(screen.getByTestId('record-header'));
    it('names the open step as the holder and shows the key facts', () => {
      renderPage();
      expect(header().getByTestId('mrq-holder')).toHaveTextContent('Held by Check 2 · Project Manager. Next: decide step 2 of 3.');
      expect(header().getByText('Raised by')).toBeVisible();
      expect(header().getByText('Needed by')).toBeVisible();
      expect(header().getByText('Work order')).toBeVisible();
    });
    it('says who can act when the viewer cannot decide', () => {
      h.waiting = { data: [] };
      renderPage();
      expect(header().getByTestId('mrq-holder')).toHaveTextContent('Only Check 2 · Project Manager can do this.');
    });
    it('holds an approved request with the stock keeper and a finished one with no one', () => {
      h.req = { data: request({ status: 'approved' }), isPending: false, isError: false, refetch: vi.fn() };
      const { unmount } = renderPage();
      expect(header().getByTestId('mrq-holder')).toHaveTextContent('Held by the stock keeper. Next: choose the warehouse and send the stock.');
      unmount();
      h.req = { data: request({ status: 'fulfilled' }), isPending: false, isError: false, refetch: vi.fn() };
      renderPage();
      expect(header().getByTestId('mrq-holder')).toHaveTextContent('Held by no one. No next step.');
    });
    it('shows no price, so no hidden-figure line appears', () => {
      renderPage();
      expect(screen.queryByTestId('record-header-hidden-line')).toBeNull();
    });
  });
});

describe('#2058 — the approval chain and the note popover', () => {
  beforeEach(() => {
    h.userId = 'u-approver';
    h.desktop = true;
    h.decide.mutateAsync = vi.fn().mockResolvedValue(undefined);
    h.pins = { data: [{ position: 3, approverId: 'u-approver' }] };
    h.req = { data: request(), isPending: false, isError: false, refetch: vi.fn() };
    h.waiting = { data: [{ requestId: 'r1', stepPosition: 2, role: 'Project Manager', label: 'Check 2', actingFor: null, submittedAt: '2026-11-19T08:05:00Z' }] };
  });

  it('shows who approved, the role that waits and the person chosen for a later step', () => {
    renderPage();
    const steps = within(screen.getByRole('region', { name: 'Approval chain' })).getAllByRole('listitem');
    expect(steps.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Finn Away.*Check 1.*Approved 19 Nov/), expect.stringMatching(/Project Manager.*Check 2.*Waiting \d+ days?/), expect.stringMatching(/Pia Manager.*Check 3.*Not started/),
    ]);
  });

  it('shows no chain on a request that was never sent', () => {
    h.req = { data: request({ status: 'draft', steps: [] }), isPending: false, isError: false, refetch: vi.fn() };
    renderPage();
    expect(screen.queryByRole('region', { name: 'Approval chain' })).toBeNull();
  });

  it('sends an approval note, and says who reads it', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve MRQ-0001?' });
    expect(dialog).toHaveTextContent('Shown to Eli Engineer and in the history.');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'Within the plan.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(h.decide.mutateAsync).toHaveBeenCalledWith({ id: 'r1', position: 2, decision: 'approve', reason: 'Within the plan.', sourceWarehouseId: null });
  });

  it.each([['Send back', 'return', 'Return MRQ-0001', 'Return'], ['Reject', 'reject', 'Reject MRQ-0001', 'Reject']])('%s asks for the reason beside the menu that opened it', async (item, decision, title, confirm) => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: item }));
    const dialog = await screen.findByRole('dialog', { name: title });
    await userEvent.type(within(dialog).getByRole('textbox'), 'Split the lines.');
    await userEvent.click(within(dialog).getByRole('button', { name: confirm }));
    expect(h.decide.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ decision, reason: 'Split the lines.' }));
  });
});
