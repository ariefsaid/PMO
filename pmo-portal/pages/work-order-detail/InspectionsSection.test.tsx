vi.mock("@/src/hooks/useOrderJobRoles", () => ({ useMayOrderPurchases: () => h.mayOrder }));
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { InspectionsSection } from './InspectionsSection';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

/** #2580 — the work-order page's inspections panel: the money fence is the server's, the screen shows what it was given (FR-TPI-008, FR-TPI-017). */
const h = vi.hoisted(() => ({
  role: 'Project Manager' as string,
  mayOrder: false,
  costsError: false, filesError: false, retry: vi.fn(),
  list: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  costs: { data: [] as unknown[] },
  files: { data: [] as unknown[] },
  fileReads: vi.fn(),
  org: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() },
  mutations: {} as Record<string, { mutate: ReturnType<typeof vi.fn>; mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => h.org }));
const render = (ui: React.ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
const mut = () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false });
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role }) }));
vi.mock('@/src/hooks/useThirdPartyInspections', () => ({
  useWorkOrderInspections: () => h.list,
  useInspectionCosts: () => ({ ...h.costs, isError: h.costsError, refetch: h.retry }),
  useInspectionFilesBatch: (ids: string[]) => { h.fileReads(ids); return { ...h.files, isError: h.filesError, refetch: h.retry }; },
  useInspectionMutations: () => h.mutations,
}));

const insp = (extra: Record<string, unknown>) => ({
  id: 'i1', org_id: 'org-1', work_order_id: 'wo', title: 'Weld test', test_kind: null, planned_date: '2026-12-01', note: null,
  required_for: ['billing'], status: 'requested', result: 'pending', procurement_id: null, waived_at: null, waiver_reason: null,
  cancel_reason: null, created_by: 'someone', ...extra,
});

beforeEach(() => {
  h.org = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
  h.mayOrder = false;
  h.role = 'Project Manager';
  h.list = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.costs = { data: [] };
  h.files = { data: [] };
  h.fileReads.mockClear();
  h.mutations = Object.fromEntries(['create', 'raisePurchase', 'invite', 'execute', 'report', 'waive', 'cancel', 'addFile'].map((k) => [k, mut()]));
});

describe('InspectionsSection', () => {
  it.each(['costsError', 'filesError'] as const)('offers retry for %s without implying an empty read', async (key) => {
    h[key] = true;
    try {
      h.list.data = [insp({ status: 'executed', procurement_id: 'purchase' })];
      const view = render(<InspectionsSection workOrderId="wo" />);
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
      expect(h.retry).toHaveBeenCalled();
      if (key === 'costsError') expect(screen.queryByText('Purchase raised, no cost yet')).not.toBeInTheDocument();
      h[key] = false;
      view.rerender(<MemoryRouter><InspectionsSection workOrderId="wo" /></MemoryRouter>);
      expect(screen.queryByRole('button', { name: /retry|try again/i })).not.toBeInTheDocument();
      expect(screen.getByText('Purchase raised, no cost yet')).toBeInTheDocument();
    } finally { h[key] = false; }
  });
  it('reads files once for 30 executed inspections, excluding other states', () => {
    h.list.data = Array.from({ length: 30 }, (_, n) => insp({ id: `i${n}`, status: 'executed' }));
    h.list.data.push(insp({ id: 'draft', status: 'requested' }));
    h.files.data = [{ id: 'f0', inspection_id: 'i0', title: 'First report' }, { id: 'f1', inspection_id: 'i1', title: 'Second report' }];
    render(<InspectionsSection workOrderId="wo" />);
    expect(h.fileReads).toHaveBeenCalledTimes(1);
    expect(h.fileReads).toHaveBeenCalledWith(Array.from({ length: 30 }, (_, n) => `i${n}`));
    expect(within(screen.getByTestId('inspection-i0')).getByRole('button', { name: 'First report' })).toBeInTheDocument();
    expect(within(screen.getByTestId('inspection-i0')).queryByRole('button', { name: 'Second report' })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('inspection-i1')).getByRole('button', { name: 'Second report' })).toBeInTheDocument();
  });
  it('#1126 an inspection planned for the organisation\'s yesterday is overdue, whatever the browser\'s day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      h.list = { data: [insp({ planned_date: '2026-11-25' })], isPending: false, isError: false, refetch: vi.fn() };
      render(<InspectionsSection workOrderId="wo" />);
      expect(screen.getByText('Overdue')).toBeInTheDocument();
    } finally { resetActiveLocale(); vi.useRealTimers(); }
  });

  it('shows the empty state and the request action to a role that may create', () => {
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByText('No third-party inspections on this work order yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request inspection' })).toBeTruthy();
  });

  it('FR-TPI-019 an Executive reads but is offered no request action', () => {
    h.role = 'Executive';
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.queryByRole('button', { name: 'Request inspection' })).toBeNull();
  });

  it('AC-TPI-001 shows committed and billed from the server read, and no amounts when the server sent none (an Engineer)', () => {
    h.list.data = [insp({ id: 'i1', status: 'purchase_raised', procurement_id: 'p1' })];
    h.costs.data = [{ inspection_id: 'i1', currency: 'USD', committed: 2500, billed: 2400, estimate: null, estimate_currency: null }];
    const { unmount } = render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByTestId('inspection-cost').textContent).toMatch(/2,500.*committed.*2,400.*billed/);
    unmount();
    h.role = 'Engineer';
    h.costs.data = [{ inspection_id: 'i1', currency: null, committed: null, billed: null, estimate: null, estimate_currency: null }];
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByTestId('inspection-cost').textContent).toBe('Purchase raised, no cost yet');
  });

  it('FR-TPI-008 labels the estimate as a planning figure, apart from the cost', () => {
    h.list.data = [insp({ id: 'i3' })];
    h.costs.data = [{ inspection_id: 'i3', currency: null, committed: null, billed: null, estimate: 500, estimate_currency: 'EUR' }];
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByText(/a planning figure, not a cost/)).toBeTruthy();
    expect(screen.getByText('No purchase')).toBeTruthy();
  });

  it('FR-TPI-017 shows billing as waiting while a required inspection is incomplete', () => {
    h.list.data = [insp({ id: 'b', status: 'executed' }), insp({ id: 'a', title: 'A', status: 'reported', result: 'pass' })];
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByTestId('inspections-billing-open').textContent).toContain('1 required inspection');
  });

  it('FR-TPI-006 a manager raises the purchase of a requested inspection; an Engineer is not offered it', async () => {
    h.list.data = [insp({ id: 'i1' })];
    render(<InspectionsSection workOrderId="wo" />);
    await userEvent.click(screen.getByRole('button', { name: 'Raise purchase' }));
    // BQ9: raising creates a purchase, so it is confirmed first; nothing is raised until then.
    expect(h.mutations.raisePurchase.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Raise purchase' }));
    expect(h.mutations.raisePurchase.mutateAsync).toHaveBeenCalledWith({ id: 'i1' });
  });
  it('BQ9 the raised purchase opens from the inspection', () => {
    h.list.data = [insp({ id: 'i1', status: 'purchase_raised', procurement_id: 'p1' })];
    render(<InspectionsSection workOrderId="wo" />);
    expect(within(screen.getByTestId('inspection-cost')).getByRole('link').getAttribute('href')).toBe('/procurement/p1');
  });
  it('#3854 the inspector who raised the purchase opens it from the inspection; another engineer does not', () => {
    h.role = 'Engineer';
    h.list.data = [
      insp({ id: 'mine', status: 'purchase_raised', procurement_id: 'p1', purchase_raised_by: 'me' }),
      insp({ id: 'theirs', status: 'purchase_raised', procurement_id: 'p2', purchase_raised_by: 'other' }),
    ];
    render(<InspectionsSection workOrderId="wo" />);
    expect(within(screen.getByTestId('inspection-mine')).getByRole('link')).toHaveAttribute('href', '/procurement/p1');
    expect(within(screen.getByTestId('inspection-theirs')).queryByRole('link')).toBeNull();
  });
  const invited = (extra: Record<string, unknown> = {}) => insp({ status: 'invited', procurement_id: 'p1', invited_on: '2026-12-03', invited_who: 'Test Lab', invited_how: 'Email', ...extra });
  it('#3854 a recorded invitation shows its date, who and how, also after the test was executed', () => {
    h.list.data = [invited(), invited({ id: 'i2', status: 'executed', invited_who: null, invited_how: null })];
    render(<InspectionsSection workOrderId="wo" />);
    expect(within(screen.getByTestId('inspection-i1')).getByTestId('inspection-invitation')).toHaveTextContent(/^Invited Dec 3, 2026 · Test Lab · Email$/);
    expect(within(screen.getByTestId('inspection-i2')).getByTestId('inspection-invitation')).toHaveTextContent(/^Invited Dec 3, 2026$/);
    expect(within(screen.getByTestId('inspection-i2')).queryByRole('button', { name: 'Correct invitation' })).toBeNull();
  });
  it('#3854 who was invited and how can be corrected; the recorded date is sent back unchanged', async () => {
    h.list.data = [invited()];
    render(<InspectionsSection workOrderId="wo" />);
    await userEvent.click(screen.getByRole('button', { name: 'Correct invitation' }));
    const form = screen.getByRole('form', { name: 'Correct invitation' });
    expect(within(form).getByLabelText('How')).toHaveValue('Email');
    await userEvent.clear(within(form).getByLabelText('Who was invited'));
    await userEvent.type(within(form).getByLabelText('Who was invited'), 'Second Lab');
    await userEvent.click(within(form).getByRole('button', { name: 'Save correction' }));
    expect(h.mutations.invite.mutateAsync).toHaveBeenCalledWith({ id: 'i1', on: '2026-12-03', who: 'Second Lab', how: 'Email' });
    expect(screen.queryByRole('form', { name: 'Correct invitation' })).toBeNull();
  });
  it('#3854 a refused correction keeps what was typed and says why', async () => {
    h.mutations.invite.mutateAsync.mockRejectedValue(new Error('refused'));
    h.list.data = [invited()];
    render(<InspectionsSection workOrderId="wo" />);
    await userEvent.click(screen.getByRole('button', { name: 'Correct invitation' }));
    await userEvent.type(screen.getByLabelText('How'), ' and phone');
    await userEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('How')).toHaveValue('Email and phone');
  });
  it('#3854 a reader who may not record the steps is not offered the correction', () => {
    h.role = 'Executive';
    h.list.data = [invited()];
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByTestId('inspection-invitation')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Correct invitation' })).toBeNull();
  });
  it('FR-TPI-006 an Engineer is not offered Raise purchase or Waive', () => {
    h.role = 'Engineer';
    h.list.data = [insp({ id: 'i1' })];
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.queryByRole('button', { name: 'Raise purchase' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Waive' })).toBeNull();
  });

  it('AC-TPI-005 Mark reported stays disabled without a report file and a result', () => {
    h.list.data = [insp({ id: 'i1', status: 'executed' })];
    render(<InspectionsSection workOrderId="wo" />);
    expect((screen.getByRole('button', { name: 'Mark reported' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('OD-TPI-8 offers no Cancel on a required inspection, and Cancel on a tracked-only one', () => {
    h.list.data = [insp({ id: 'req' }), insp({ id: 'trk', title: 'Tracked', required_for: [] })];
    render(<InspectionsSection workOrderId="wo" />);
    const req = screen.getByTestId('inspection-req');
    const trk = screen.getByTestId('inspection-trk');
    expect(within(req).queryByRole('button', { name: 'Cancel inspection' })).toBeNull();
    expect(within(trk).getByRole('button', { name: 'Cancel inspection' })).toBeTruthy();
  });

  it('shows the error state with a retry', () => {
    h.list = { data: [], isPending: false, isError: true, refetch: vi.fn() };
    render(<InspectionsSection workOrderId="wo" />);
    expect(screen.getByText('The inspections could not be loaded.')).toBeTruthy();
  });
});

it("JOB-BQ9 Buyer opens the linked quality purchase", () => {
 h.role = "Engineer"; h.mayOrder = true;
 h.list.data = [insp({ id: "buyer-inspection", status: "purchase_raised", procurement_id: "purchase" })];
 render(<InspectionsSection workOrderId="wo" />);
 expect(screen.getByRole("link", { name: "Purchase raised, no cost yet" })).toHaveAttribute("href", "/procurement/purchase");
});

describe('#3562 the estimate is entered in the governing currency, never typed', () => {
  const openForm = async (order?: string | null) => {
    h.mayOrder = true;
    render(<InspectionsSection workOrderId="wo" currency={order} />);
    await userEvent.click(screen.getByRole('button', { name: 'Request inspection' }));
    await userEvent.type(screen.getByLabelText(/What is being tested/), 'Weld test');
  };
  const request = () => userEvent.click(screen.getByRole('button', { name: 'Request' }));
  it('an IDR task: a formatted amount, no currency box, saved in the organisation currency', async () => {
    await openForm();
    expect(screen.queryByRole('textbox', { name: 'Currency' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /Estimate/ }), '1500000');
    expect(screen.getByRole('textbox', { name: /Estimate/ })).toHaveValue('1,500,000');
    await request();
    expect(h.mutations.create.mutate).toHaveBeenCalledWith(expect.objectContaining({ estimate: 1500000, estimateCurrency: 'IDR' }), expect.anything());
  });
  it('a foreign work order governs: the estimate takes its currency', async () => {
    await openForm('USD');
    await userEvent.type(screen.getByRole('textbox', { name: /Estimate/ }), '2500.5');
    await request();
    expect(h.mutations.create.mutate).toHaveBeenCalledWith(expect.objectContaining({ estimate: 2500.5, estimateCurrency: 'USD' }), expect.anything());
  });
  it('blank is no estimate, and zero is an estimate of zero', async () => {
    await openForm();
    await request();
    expect(h.mutations.create.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ estimate: null, estimateCurrency: null }), expect.anything());
    await userEvent.type(screen.getByRole('textbox', { name: /Estimate/ }), '0');
    await request();
    expect(h.mutations.create.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ estimate: 0, estimateCurrency: 'IDR' }), expect.anything());
  });
  it('missing settings: an estimate waits, nothing is written, and a blank estimate still saves', async () => {
    h.org = { ...h.org, data: undefined };
    await openForm();
    await userEvent.type(screen.getByRole('textbox', { name: /Estimate/ }), '500');
    expect(screen.getByRole('button', { name: 'Request' })).toBeDisabled();
    await userEvent.clear(screen.getByRole('textbox', { name: /Estimate/ }));
    await request();
    expect(h.mutations.create.mutate).toHaveBeenCalledWith(expect.objectContaining({ estimate: null, estimateCurrency: null }), expect.anything());
  });
  it('an unsupported value is refused and nothing is sent', async () => {
    await openForm();
    await userEvent.type(screen.getByRole('textbox', { name: /Estimate/ }), '12.345');
    await request();
    expect(await screen.findByRole('alert')).toHaveTextContent(/at most 2 decimals/);
    expect(h.mutations.create.mutate).not.toHaveBeenCalled();
  });
});

it('#2084 the hidden report file input is no Tab stop: the visible button does the job', () => {
  h.list.data = [insp({ status: 'executed' })];
  render(<InspectionsSection workOrderId="wo" />);
  expect(screen.getByTestId('inspection-file-input')).toHaveAttribute('tabindex', '-1');
});
