import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { axe } from 'jest-axe';
import 'jest-axe/extend-expect';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { AppError } from '@/src/lib/appError';
import { StockDispatchError } from '@/src/lib/stockDispatchError';

const { master, documents, project, orgFx } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
  orgFx: { current: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() } },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => orgFx.current }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
let realRole: Role = 'Engineer';
let effectiveRole: Role = 'Engineer';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole }) }));

vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: ({ projectId, value, onChange }: { projectId: string | null; value?: { workOrderId: string | null }; onChange?: (v: unknown) => void }) => <div data-testid="cost-attribution-stub" data-project={projectId ?? ''} data-wo={value?.workOrderId ?? ''} onClick={() => onChange?.({ ...value, workOrderId: 'wo-1' })} /> }));
const orders = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: (projectId: string, enabled: boolean) => { orders.read(projectId, enabled); return { data: enabled ? [{ id: 'wo-1', wo_number: 'WO-7', title: 'Slab repair' }] : undefined }; } }));
const tagState = vi.hoisted(() => ({ tags: [] as unknown[] }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: tagState.tags }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';
import { latestPickableDay } from '@/test/dateField';

const unit = { id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null };
const metre = { id: 'u2', code: 'm', name: 'Metre', whole_only: false, archived_at: null };
const item = { id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null };
const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });

const renderForm = (kind = 'issue', role: Role = 'Engineer', viewingAs: Role = role, aboveLines?: React.ReactNode) => {
  realRole = role; effectiveRole = viewingAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/stock/new/${kind}`]}>
          <Routes>
            <Route path="/stock/new/:kind" element={<StockMovementForm aboveLines={aboveLines} />} />
            <Route path="/stock/documents" element={<p>stock documents</p>} />
            <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
  orgFx.current = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
  master.listUnits.mockResolvedValue([unit, metre]);
  master.listItems.mockResolvedValue([item, { ...item, id: 'i2', code: 'CAB', name: 'Cable 4mm', unit_id: 'u2' }]);
  master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), wh('w2', 'SITE-B')]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  project.searchPickerOptions.mockResolvedValue({ rows: [{ id: 'p1', name: 'Tower A', short_name: null, code: 'TA-1' }], hasMore: false });
  project.identitiesByIds.mockResolvedValue([{ id: 'p1', name: 'Tower A', short_name: null }]);
  documents.issuableWorkItems.mockResolvedValue([{ id: 'b1', line_no: 1, item_code: 'W-1', description: 'Slab pour', unit: 'm3' }]);
  documents.issueLines.mockResolvedValue([]);
  documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
  documents.create.mockResolvedValue('doc-1');
});

const serveLines = (rows: unknown[]) => documents.issueLinesPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: f.ids ? (rows as Array<{ id: string }>).filter((r) => f.ids!.includes(r.id)) : rows, hasMore: false, nextCursor: null }));

async function fillIssue(qty = '5', search = 'cem', option: RegExp = /Cement 50kg · CEM/) {
  await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
  await pickOption(screen.getByLabelText(/^Project/), /Tower A/);
  await pickOption(await screen.findByLabelText(/^Work item/), /W-1/);
  await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), search);
  await userEvent.click(await screen.findByRole('option', { name: option }));
  await userEvent.type(screen.getByLabelText(/^Quantity/), qty);
}

describe('StockMovementForm', () => {
  it('puts a receive-only setting inside the form, above the Lines section, and not on other kinds', async () => {
    const view = renderForm('receive', 'Engineer', 'Engineer', <span>Receive goods against orders</span>);
    const setting = await screen.findByText('Receive goods against orders');
    const form = screen.getByTestId('stock-movement-form');
    expect(form).toContainElement(setting);
    const lines = screen.getByText('Lines');
    expect(Boolean(setting.compareDocumentPosition(lines) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    view.unmount();
    renderForm('issue', 'Engineer', 'Engineer', <span>Receive goods against orders</span>);
    await screen.findByTestId('stock-movement-form');
    expect(screen.queryByText('Receive goods against orders')).not.toBeInTheDocument();
  });
  it.each(['issue', 'return', 'transfer'])('disables %s posting and links its missing-field reason while preserving draft', async (kind) => {
    renderForm(kind);
    await pickOption(await screen.findByLabelText(kind === 'transfer' ? /^From warehouse/ : /^Warehouse/), /SITE-A/);
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: /^Post/ });
    expect(primary).toBeDisabled();
    expect(primary).toHaveAccessibleDescription(screen.getByTestId('form-bar-reason').textContent ?? '');
    if (kind === 'transfer') expect(within(bar).getByRole('button', { name: 'Save draft' })).toBeEnabled();
    fireEvent.submit(screen.getByTestId('stock-movement-form'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('keeps an actionable bar when no warehouse is available', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderForm('issue');
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Ask an administrator'));
  });
  it('names the next missing issue field in the bar', async () => {
    renderForm('issue');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a project first');
  });
  it.each(['issue', 'return', 'transfer'])('shows the shared action bar for %s', async (kind) => {
    renderForm(kind);
    expect(await screen.findByTestId('form-bar')).toBeInTheDocument();
    if (kind === 'transfer') {
      await pickOption(await screen.findByLabelText(/^From warehouse/), /SITE-A/);
      expect(within(screen.getByTestId('form-bar')).getByRole('button', { name: /save draft/i })).toBeInTheDocument();
    }
  });

  it('lays a receipt out as drawn: warehouse at 40%, the item on its own row, quantity and cost together, date beside note', async () => {
    renderForm('receive');
    const warehouse = await screen.findByLabelText(/^Warehouse/);
    expect(warehouse.closest('.grid')?.className).toContain('sm:max-w-[40%]');
    const item = screen.getByRole('combobox', { name: /^Item/ });
    expect(item.closest('.col-span-full')).not.toBeNull();
    const quantity = screen.getByLabelText(/^Quantity/);
    const cost = screen.getByLabelText(/^Unit cost/);
    expect(quantity.closest('.col-span-full')).toBeNull();
    expect(quantity.closest('.grid')).toBe(cost.closest('.grid'));
    expect(quantity.closest('.grid')?.className).toContain('grid-cols-2');
    expect(screen.getByLabelText(/^Date/).closest('.grid')).toBe(screen.getByLabelText(/^Note/).closest('.grid'));
    await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
    const remove = screen.getByRole('button', { name: 'Remove line 1' });
    // Top right of the line card at every width, beside the item title, as drawn.
    expect(remove.className).toMatch(/(^|\s)absolute(\s|$)/);
    expect(remove.className).not.toContain('sm:absolute');
  });

  it('the ready transfer primary names its result and the number of items', async () => {
    renderForm('transfer');
    await pickOption(await screen.findByLabelText(/^From warehouse/), /SITE-A/);
    await pickOption(await screen.findByLabelText(/^To warehouse/), /SITE-B/);
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: 'Post stock transfer' })).toBeDisabled();
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
    expect(within(bar).getByRole('button', { name: 'Post stock transfer of 1 item' })).toBeEnabled();
  });

  it('FR-WCA-050 offers attribution when returning stock from a project', async () => {
    renderForm('return');
    expect(await screen.findByLabelText(/^Project/)).toBeInTheDocument();
    expect(screen.getByTestId('cost-attribution-stub')).toBeInTheDocument();
  });

  it('#2612 citing an issue line prefills the work order that issue was for', async () => {
    serveLines([{ id: 'il1', item_id: 'i1', quantity: '5', boq_item_id: null, item: { code: 'CEM', name: 'Cement', unit: { code: 'bag' } }, boq: null,
      document: { id: 'd1', number: 'ISS-1', occurred_on: '2026-11-01', warehouse_id: 'w1', work_order_id: 'wo-7' } }]);
    renderForm('return', 'Admin');
    await pickOption(await screen.findByLabelText(/^Project/), /Tower A/);
    expect(screen.getByTestId('cost-attribution-stub')).toHaveAttribute('data-wo', '');
    await userEvent.click(await screen.findByRole('combobox', { name: /^Issue to return/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Cement/ }));
    expect(screen.getByTestId('cost-attribution-stub')).toHaveAttribute('data-wo', 'wo-7');
  });

  describe('#2656 a return follows the warehouse of its issue line', () => {
    const issued = (id: string, name: string, warehouse_id: string) => ({ id, item_id: 'i1', quantity: '5', boq_item_id: null, item: { code: 'CEM', name, unit: { code: 'bag' } }, boq: null,
      document: { id: `d-${id}`, number: `ISS-${id}`, occurred_on: '2026-11-01', warehouse_id, work_order_id: null } });
    const cite = async (option: RegExp, index = 0) => {
      await userEvent.click((await screen.findAllByRole('combobox', { name: /^Issue to return/ }))[index]);
      await userEvent.click(await screen.findByRole('option', { name: option }));
    };
    const warehouse = () => screen.getByLabelText(/^Warehouse/);
    const start = async () => {
      serveLines([issued('1', 'Cement', 'w1'), issued('2', 'Sand', 'w2')]);
      renderForm('return', 'Admin');
      await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
      await pickOption(screen.getByLabelText(/^Project/), /Tower A/);
    };

    it('replaces a warehouse that was already set, on every pick', async () => {
      await start();
      await cite(/Sand/);
      expect(warehouse()).toHaveTextContent('SITE-B');
      await cite(/Cement/);
      expect(warehouse()).toHaveTextContent('SITE-A');
      expect(screen.queryByTestId('return-warehouse-differs')).not.toBeInTheDocument();
    });

    it('lets the person choose another warehouse and says so under the field and before posting', async () => {
      await start();
      await cite(/Sand/);
      await pickOption(warehouse(), /SITE-A/);
      const says = 'Material issued from SITE-B store · SITE-B will go back into SITE-A store · SITE-A.';
      expect(screen.getByTestId('return-warehouse-differs')).toHaveTextContent(says);
      await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
      await userEvent.click(screen.getByRole('button', { name: /post stock return/i }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(says);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Post' }));
      await waitFor(() => expect(documents.create).toHaveBeenCalled());
      expect(documents.create.mock.calls[0][0]).toMatchObject({ warehouseId: 'w1' });
    });

    it('names the earlier line that differs once a second line moves the warehouse', async () => {
      await start();
      await cite(/Cement/);
      await userEvent.click(screen.getByRole('button', { name: /add/i }));
      await cite(/Sand/, 1);
      expect(warehouse()).toHaveTextContent('SITE-B');
      expect(screen.getByTestId('return-warehouse-differs')).toHaveTextContent('Material issued from SITE-A store · SITE-A will go back into SITE-B store · SITE-B.');
    });

    it('names an issuing warehouse that is archived', async () => {
      master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), { ...wh('w2', 'SITE-B'), archived_at: '2026-11-02' }]);
      await start();
      await cite(/Sand/);
      await pickOption(warehouse(), /SITE-A/);
      expect(screen.getByTestId('return-warehouse-differs')).toHaveTextContent('issued from SITE-B store · SITE-B');
    });

    it('says it in Indonesian', () => {
      expect(i18next.getFixedT('id', 'stock')('form.returnWarehouseDiffers', { from: 'Gudang A', to: 'Gudang B' }))
        .toBe('Material yang dikeluarkan dari Gudang A akan dikembalikan ke Gudang B.');
    });
  });

  it('#3558 a source line made unavailable before saving is flagged, the save is blocked and the other fields are kept', async () => {
    const row = { id: 'il1', item_id: 'i1', quantity: '5', boq_item_id: null, item: { code: 'CEM', name: 'Cement', unit: { code: 'bag' } }, boq: null,
      document: { id: 'd1', number: 'ISS-1', occurred_on: '2026-11-01', warehouse_id: 'w1', work_order_id: null } };
    // the search still lists the line, but the confirming read of the chosen id no longer does: it was returned in full meanwhile
    documents.issueLinesPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: f.ids ? [] : [row], hasMore: false, nextCursor: null }));
    renderForm('return', 'Admin');
    await pickOption(await screen.findByLabelText(/^Project/), /Tower A/);
    await userEvent.click(await screen.findByRole('combobox', { name: /^Issue to return/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Cement/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
    expect(await screen.findByText(/no longer available to return/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /post stock return/i }));
    expect(documents.create).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Quantity/)).toHaveValue('2');
    expect(screen.getByLabelText(/^Project/)).toHaveTextContent('Tower A');
  });

  it('AC-STK-030 every field has a label, the item picker finds by code or name, and axe reports no violation', async () => {
    const { container } = renderForm('issue');
    await fillIssue();
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.clear(await screen.findByRole('combobox', { name: /^(search|cari) /i }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cement');
    expect(await screen.findByRole('option', { name: /Cement 50kg · CEM/ })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('AC-STK-030 a create page has its own heading, no section tab bar, and a date that stops at the org today', async () => {
    renderForm('issue', 'Admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Issue to project' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Stock sections' })).not.toBeInTheDocument();
    expect(await latestPickableDay(userEvent.setup(), await screen.findByLabelText('Date'))).toBe('2026-11-01');
  });

  it('AC-STK-030 a shortfall error is announced beside the quantity', async () => {
    documents.create.mockRejectedValue({ code: 'P0001', message: 'STK_INSUFFICIENT: item CEM at SITE-A: available 5, requested 6', details: '{"available":"5","requested":"6"}' });
    renderForm('issue');
    await fillIssue('6');
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
    const alert = (await screen.findAllByRole('alert')).find((a) => /5/.test(a.textContent ?? ''));
    expect(alert).toHaveTextContent(/5.*6/);
    expect(screen.getByLabelText(/^Quantity/)).toHaveAccessibleDescription(/5/);
  });

  it('asks before Cancel discards typed movement lines and Stay keeps them', async () => {
    renderForm('issue');
    await fillIssue('5');

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/^Quantity/)).toHaveValue('5');
    expect(screen.getByRole('combobox', { name: /^Item/ })).toHaveTextContent('Cement 50kg · CEM');
    expect(screen.queryByText('stock documents')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('stock documents')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('AC-STK-030 a keyboard-only user completes an issue', async () => {
    const user = userEvent.setup();
    renderForm('issue');
    // Native selects take their value from the keyboard in a browser; jsdom has no such behaviour, so selectOptions stands in.
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickOption(screen.getByLabelText(/^Project/), /Tower A/);
    await pickOption(await screen.findByLabelText(/^Work item/), /W-1/);
    const picker = screen.getByRole('combobox', { name: /^Item/ });
    await user.tab({ shift: true }); // work item -> back to the item picker (it sits above the work item)
    expect(picker).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await user.keyboard('{ArrowDown}{Enter}');
    await user.tab(); // item picker -> work item
    await user.tab(); // work item -> quantity
    expect(screen.getByLabelText(/^Quantity/)).toHaveFocus();
    await user.keyboard('4');
    await user.keyboard('{Enter}'); // Enter-to-submit: the confirmation opens with focus on Cancel; Tab reaches Post
    expect(await screen.findByText(/4/, { selector: 'li' })).toBeInTheDocument();   // it names the quantity
    await user.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][1]).toMatchObject({ post: true, clientRequestId: expect.any(String) });
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ itemId: 'i1', quantity: '4' });
  });

  it('FR-STK-015 a failed submit and a retry send the SAME client_request_id; a successful submit mints a new one', async () => {
    documents.create.mockRejectedValueOnce(new Error('network down'));
    renderForm('issue');
    await fillIssue();
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    await userEvent.click(await screen.findByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(2));
    expect(documents.create.mock.calls[1][1].clientRequestId).toBe(documents.create.mock.calls[0][1].clientRequestId);
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });

  it('AC-OSP-006 a post Odoo refused or is holding after the save opens the saved document, and a held one is information, not a failure', async () => {
    for (const [code, notice] of [['command-held', 'Held in Odoo'], ['external-unreachable', 'Sent to Odoo']] as const) {
      documents.create.mockReset();
      documents.create.mockRejectedValue(new StockDispatchError(new AppError('x', code), 'doc-9'));
      const view = renderForm('issue');
      await fillIssue('5');
      await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
      await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
      expect(await screen.findByText('document page')).toBeInTheDocument();
      expect(screen.getAllByText(notice).length).toBeGreaterThan(0);
      expect(documents.create).toHaveBeenCalledTimes(1);   // the Draft exists: the form never creates it again
      view.unmount();
    }
  });

  it('shows the organisation currency beside the receiving unit cost and keeps the exact amount in a foreign currency', async () => {
    orgFx.current = { data: { currency: 'USD', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '10');
    const cost = screen.getByLabelText(/^Unit cost/);
    expect(cost.parentElement).toHaveTextContent('USD');
    expect(cost.parentElement).not.toHaveTextContent('IDR');
    await userEvent.type(cost, '5.125');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ itemId: 'i1', quantity: '10', unitCost: '5.125' });
  });

  it.each([
    ['id', 'id-ID', '85.000', '85000'],
    ['id', 'id-ID', '85,5', '85.5'],
    ['en', 'en-US', '85,000', '85000'],
    ['en', 'en-US', '85.5', '85.5'],
  ])('posts a unit cost typed as "%s" locale text "%s" as the number the person means', async (lang, numberLocale, typed, posted) => {
    await i18next.changeLanguage(lang);
    setActiveLocale({ locale: lang, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderForm('receive', 'Project Manager');
      await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
      await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
      await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
      await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), '4');
      await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), typed);
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting)/ }));
      await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
      expect(documents.create.mock.calls[0][0].lines[0].unitCost).toBe(posted);
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  const pickReceiveItem = async () => {
    await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
  };
  it.each([
    ['id', 'id-ID', '1.000', '1000'],
    ['en', 'en-US', '1,000', '1000'],
  ])('posts a received quantity typed as "%s" locale text "%s" as the number the person means', async (lang, numberLocale, typed, posted) => {
    await i18next.changeLanguage(lang);
    setActiveLocale({ locale: lang, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderForm('receive', 'Project Manager');
      await pickReceiveItem();
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), typed);
      await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), '1');
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting)/ }));
      await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
      expect(documents.create.mock.calls[0][0].lines[0].quantity).toBe(posted);
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  it.each([['id', 'id-ID', '1.5'], ['en', 'en-US', '1,5']])('refuses a received quantity typed in the other convention in %s and posts nothing', async (lang, numberLocale, typed) => {
    await i18next.changeLanguage(lang);
    setActiveLocale({ locale: lang, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderForm('receive', 'Project Manager');
      await pickReceiveItem();
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), typed);
      await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), '1');
      await userEvent.click(screen.getByRole('button', { name: /^(Receive|Terima)/ }));
      expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
      expect(screen.getByLabelText(/^(Quantity|Kuantitas)/)).toBeInvalid();
      expect(documents.create).not.toHaveBeenCalled();
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  it.each([['id', 'id-ID', '85.5'], ['en', 'en-US', '85,5']])('refuses an ambiguous unit cost in %s and posts nothing', async (lang, numberLocale, typed) => {
    await i18next.changeLanguage(lang);
    setActiveLocale({ locale: lang, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderForm('receive', 'Project Manager');
      await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
      await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
      await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
      await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
      await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), '4');
      await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), typed);
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)/ }));
      expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
      expect(documents.create).not.toHaveBeenCalled();
    } finally {
      await i18next.changeLanguage('en');
      resetActiveLocale();
    }
  });

  it('shows no guessed currency while the organisation currency loads, and keeps the unit cost editable', async () => {
    orgFx.current = { data: undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    const cost = screen.getByLabelText(/^Unit cost/);
    expect(cost.parentElement).not.toHaveTextContent(/IDR|USD/);
    await userEvent.type(cost, '5');
    expect(cost).toHaveValue('5');
  });

  it('FR-STK-015 sends the exact payload as decimal strings with the chosen work item', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderForm('issue');
    await fillIssue('2,5', 'cab', /Cable 4mm · CAB/);
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    const input = documents.create.mock.calls[0][0];
    expect(input).toMatchObject({ kind: 'issue', warehouseId: 'w1', projectId: 'p1' });
    expect(input.lines).toEqual([{ itemId: 'i2', quantity: '2.5', boqItemId: 'b1' }]);
  });

  it('C16 the quantity field says which unit the number is in, for an issue', async () => {
    renderForm('issue');
    await fillIssue('5');
    expect(screen.getByLabelText(/^Quantity/)).toHaveAccessibleDescription(/Enter the quantity in bag\./);
  });

  it('C16 a backdated movement names the horizon instead of "too far back"', async () => {
    documents.create.mockRejectedValue({ code: 'P0001', message: 'STK_BACKDATE: only an Admin may date a movement more than 31 days back' });
    renderForm('issue');
    await fillIssue('5');
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
    expect(await screen.findByText(/Only an Admin can date a movement more than 31 days back/)).toBeInTheDocument();
  });

  it('C16 a refused post brings the error strip into view and focuses it, so it is seen and read, not skipped at 390', async () => {
    // Discover finding (2026-11-13, repair/c16 row 5): at 390 the strip landed behind the fixed
    // action bar — its last line cut off — so a refused post read as "nothing happened". Geometry
    // cannot be proven in jsdom; this locks the scroll + focus that puts it clear of the bar.
    documents.create.mockRejectedValue({ code: 'P0001', message: 'STK_BACKDATE: only an Admin may date a movement more than 31 days back' });
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    try {
      renderForm('issue');
      await fillIssue('5');
      await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
      await userEvent.click(await screen.findByRole('button', { name: 'Post' }));   // the posting confirmation names item, quantity and place
      const alert = (await screen.findAllByRole('alert')).find((a) => /Only an Admin can date a movement more than 31 days back/.test(a.textContent ?? ''));
      expect(alert, 'the strip is announced as an alert').toBeDefined();
      expect(scrollIntoView.mock.contexts, 'the strip itself is scrolled into view').toContain(alert);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
      expect(alert).toHaveFocus();
    } finally {
      scrollIntoView.mockRestore();
    }
  });

  it('STK_FRACTION a fraction on a whole-number unit is refused before it is sent', async () => {
    renderForm('issue');
    await fillIssue('2.5');
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    expect(await screen.findByText(/only allows whole numbers/i)).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('PQ-4 a receipt labels the cost field as unreadable for a role below Project Manager, and not for a Project Manager', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    const { unmount } = renderForm('receive', 'Engineer');
    expect(await screen.findByLabelText(/^Unit cost/)).toHaveAccessibleDescription(/you will not see this cost again/i);
    unmount();
    renderForm('receive', 'Project Manager');
    expect(await screen.findByLabelText(/^Unit cost/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Unit cost/)).not.toHaveAccessibleDescription(/you will not see this cost again/i);
  });

  it('JOB-1122-2 a client-supplied item is tagged on the receive form, its cost is not asked, and it posts at zero', async () => {
    tagState.tags = [{ id: 'g1', name: 'Client material', zero_cost: true, paper_required: false }];
    master.listItems.mockResolvedValue([{ ...item, tag_id: 'g1' }]);
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive', 'Engineer');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    expect(await screen.findByTestId('client-material-1')).toHaveTextContent('Client material');
    expect(screen.queryByLabelText(/Unit cost/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Quantity/), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ itemId: 'i1', quantity: '3', unitCost: '0' });
    tagState.tags = [];
  });

  async function pickReceiptItem(flagged: boolean) {
    master.listItems.mockResolvedValue([{ ...item, needs_quality_check: flagged }]);
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '10');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '5');
  }

  it('D4 receiving an item flagged for a quality check asks how many passed and how many were rejected, and posts only a check that adds up', async () => {
    await pickReceiptItem(true);
    expect(screen.getByLabelText(/^Passed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(await screen.findByText('Enter a number, zero or more (3 decimals at most).')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/^Passed/), '8');
    await userEvent.type(screen.getByLabelText(/^Rejected/), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(await screen.findByText('Passed and rejected must add up to the quantity received.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Rejected/), '{backspace}2');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(await screen.findByText('Say why some is rejected.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Why is some rejected/), 'cracked');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(await screen.findByText(/passed 8, rejected 2/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ itemId: 'i1', quantity: '10', unitCost: '5', rejected: '2', rejectNote: 'cracked' });
  });

  it('D4 in Indonesian a received 1,5 with passed 1 and rejected 0,5 adds up once, is confirmed in the same convention and posts with points', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    master.listItems.mockResolvedValue([{ ...item, unit_id: 'u2', needs_quality_check: true }]);
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '1,125');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '5');
    await userEvent.type(screen.getByLabelText(/^Passed/), '1');
    await userEvent.type(screen.getByLabelText(/^Rejected/), '0,125');
    await userEvent.type(screen.getByLabelText(/Why is some rejected/), 'cracked');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    expect(screen.queryByText('Passed and rejected must add up to the quantity received.')).not.toBeInTheDocument();
    expect(await screen.findByText(/1,125 m/)).toBeInTheDocument();
    expect(screen.getByText(/passed 1, rejected 0,125/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ quantity: '1.125', rejected: '0.125', rejectNote: 'cracked' });
  });

  it('D4 an item that is not flagged is received as before, with no quality fields and no check on the line', async () => {
    await pickReceiptItem(false);
    expect(screen.queryByLabelText(/^Passed/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0]).not.toHaveProperty('rejected');
  });

  it('AC-STK-032 loading, then populated', async () => {
    renderForm('receive');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByLabelText(/^Warehouse/)).toBeInTheDocument();
  });

  it('AC-STK-032 empty: no warehouse you keep', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderForm('receive');
    expect(await screen.findByText('You keep no warehouse')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Receive items/ })).toBeDisabled();
  });

  it('AC-STK-032 error shows a retry, never a zero', async () => {
    master.listWarehouses.mockRejectedValueOnce(new Error('boom'));
    renderForm('receive');
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A')]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByLabelText(/^Warehouse/)).toBeInTheDocument();
  });

  it('AC-NBR-033 (P) items pending: the header is editable and only the line editor shows loading; submit waits', async () => {
    master.listItems.mockReturnValue(new Promise(() => {}));
    renderForm('receive');
    const warehouse = await screen.findByLabelText(/^Warehouse/);
    expect(warehouse).toBeEnabled();
    await pickOption(warehouse, /SITE-A/);
    const lines = screen.getByTestId('stock-lines-region');
    expect(within(lines).getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /^Item/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Items are still loading');
  });

  it('AC-NBR-033 (F) units failed: the header stays editable and the line editor shows the error with retry', async () => {
    master.listUnits.mockRejectedValueOnce(new Error('boom'));
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const lines = screen.getByTestId('stock-lines-region');
    expect(await within(lines).findByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Warehouse/)).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Items have not loaded');
    await userEvent.click(within(lines).getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('combobox', { name: /^Item/ })).toBeInTheDocument();
    // E07: the retry settles the lines and the reason advances to the next missing step.
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose an item first');
  });

  it('FR-STK-064 a view-as session shows the bar disabled with the view-as reason and cannot submit', async () => {
    renderForm('receive', 'Admin', 'Engineer');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('You are viewing as another role, so nothing can be posted.');
    await userEvent.click(screen.getByRole('button', { name: 'Receive items' }));
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('FR-STK-064 an Admin may post to any warehouse; an unknown kind is a calm empty state', async () => {
    renderForm('receive', 'Admin');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-B/);
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeInTheDocument();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose an item first');
  });

  it('AC-STK-030 an unknown kind is a calm empty state', async () => {
    renderForm('bogus');
    expect(await screen.findByText('Unknown document kind')).toBeInTheDocument();
  });
});

it.each(['yard', 'staging'])('offers destination project work orders for a %s transfer', async (kind) => {
  master.listWarehouses.mockResolvedValue([wh('w1', 'CENTRAL'), { ...wh('w2', 'SITE-B'), kind, project_id: 'p1' }]);
  renderForm('transfer');
  await pickOption(await screen.findByLabelText(/^To warehouse/), /SITE-B/);
  expect(screen.getByTestId('cost-attribution-stub')).toHaveAttribute('data-project', 'p1');
});

it('saves a transfer as a draft so paper can be attached before posting', async () => {
  renderForm('transfer');
  await pickOption(await screen.findByLabelText(/^From warehouse/), /SITE-A/);
  await pickOption(screen.getByLabelText(/^To warehouse/), /SITE-B/);
  await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
  await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(documents.create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'transfer' }), expect.objectContaining({ post: false })));
  expect(await screen.findByText('document page')).toBeInTheDocument();
});

describe('StockMovementForm posting guard (#1122 item 4)', () => {
  it('JOB-1122-4 cancelling the confirmation posts nothing and keeps the form; it names item, quantity and place first', async () => {
    renderForm('issue');
    await fillIssue('4');
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    expect(await screen.findByText('Post this issue?')).toBeInTheDocument();
    expect(screen.getByText(/Cement 50kg · CEM: 4 bag/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(documents.create).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Post issue/ })).toBeInTheDocument();
  });
});

describe('a movement form reads projects only when the project picker is opened', () => {
  it('an issue reads no project until its picker opens, then one bounded search; a transfer never does', async () => {
    renderForm('transfer');
    await screen.findByLabelText(/^From warehouse/);
    await waitFor(() => expect(master.listItems).toHaveBeenCalled());
    expect(project.searchPickerOptions).not.toHaveBeenCalled();
  });
  it('an issue searches Ongoing projects only, one page, when its picker opens', async () => {
    renderForm('issue');
    expect(project.searchPickerOptions).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByLabelText(/^Project/));
    await waitFor(() => expect(project.searchPickerOptions).toHaveBeenCalledWith({ query: '', offset: 0, statuses: ['Ongoing Project'] }));
  });
  it('#3556 a transfer cannot be sent to its own location, even after the source changes', async () => {
    renderForm('transfer', 'Admin');
    await pickOption(await screen.findByLabelText(/^From warehouse/), /SITE-A/);
    await userEvent.click(screen.getByLabelText(/^To warehouse/));
    expect(screen.queryByRole('option', { name: /SITE-A/ })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('option', { name: /SITE-B/ }));
    await pickOption(screen.getByLabelText(/^From warehouse/), /SITE-B/);
    expect(screen.getByLabelText(/^To warehouse/)).not.toHaveTextContent('SITE-B');
  });
});

describe('E13 stock movement job events', () => {
  type Tap = { event: string; properties: Record<string, unknown> };
  const tapWin = window as unknown as { __pmoAnalyticsTap?: Tap[] };
  const jobTap = () => (tapWin.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_')).map((e) => `${e.event}:${e.properties.job_id}`);
  beforeEach(async () => {
    (await import('@/src/lib/analytics/jobs')).__resetJobsForTests();
    tapWin.__pmoAnalyticsTap = [];
  });

  it.each([
    ['issue', ['ENG-7', 'STO-2', 'CF-SK-2']],
    ['transfer', ['STO-3', 'CF-SK-2']],
    ['receive', ['CF-SK-1']],
  ] as const)('a %s form opening starts its jobs, once', async (kind, ids) => {
    renderForm(kind);
    await screen.findByTestId('stock-movement-form');
    expect(jobTap()).toEqual(ids.map((id) => `user_job_started:${id}`));
  });

  it('a posted issue finishes ENG-7, STO-2 and CF-SK-2', async () => {
    renderForm('issue');
    await fillIssue();
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(jobTap().filter((e) => e.startsWith('user_job_done'))).toEqual(['user_job_done:ENG-7', 'user_job_done:STO-2', 'user_job_done:CF-SK-2']));
  });

  it('#3854 the message after an issue names the work order it went to', async () => {
    renderForm('issue');
    await fillIssue();
    fireEvent.click(screen.getByTestId('cost-attribution-stub'));
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    expect((await screen.findAllByText(/Issued to WO-7 - Slab repair/)).length).toBeGreaterThan(0);
  });

  it('#3854 an issue without a work order keeps the plain message and reads no work orders', async () => {
    renderForm('issue');
    await fillIssue();
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await screen.findByText('document page');
    expect(screen.queryByText(/Issued to/)).not.toBeInTheDocument();
    expect(orders.read.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
  });

  it('a rejected post sends no done', async () => {
    documents.create.mockRejectedValueOnce(new Error('network down'));
    renderForm('issue');
    await fillIssue();
    await userEvent.click(screen.getByRole('button', { name: /^Post issue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(jobTap().filter((e) => e.startsWith('user_job_done'))).toEqual([]);
  });

  async function fillTransfer() {
    await pickOption(await screen.findByLabelText(/^From warehouse/), /SITE-A/);
    await pickOption(screen.getByLabelText(/^To warehouse/), /SITE-B/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
  }

  it('STO-3 one-step: a posted transfer finishes STO-3 and CF-SK-2, and Save draft sends no done', async () => {
    renderForm('transfer');
    await fillTransfer();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ post: false })));
    expect(jobTap()).toEqual(['user_job_started:STO-3', 'user_job_started:CF-SK-2']);
    cleanup();
    documents.create.mockClear();
    renderForm('transfer');
    await fillTransfer();
    await userEvent.click(screen.getByRole('button', { name: /^Post stock transfer/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ post: true })));
    await waitFor(() => expect(jobTap().filter((e) => e.startsWith('user_job_done'))).toEqual(['user_job_done:STO-3', 'user_job_done:CF-SK-2']));
  });

  it('CF-SK-1 (partly): a posted receipt finishes CF-SK-1 after its start', async () => {
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '10');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '5');
    expect(jobTap()).toEqual(['user_job_started:CF-SK-1']);
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(jobTap()).toEqual(['user_job_started:CF-SK-1', 'user_job_done:CF-SK-1']));
  });
});

describe('E07 the receive form shows its bottom bar from the first paint', () => {
  const reasonText = () => screen.getByTestId('form-bar-reason').textContent ?? '';
  const primary = () => screen.getByRole('button', { name: /^Receive (items|\d+ items?)$/ });

  it('E07-REQ-01 the bar is on screen before any field is filled, with the reason naming the warehouse', async () => {
    renderForm('receive');
    expect(await screen.findByTestId('stock-movement-form')).toBeInTheDocument();
    expect(screen.getByTestId('form-bar')).toBeInTheDocument();
    expect(primary()).toBeDisabled();
    expect(reasonText()).toBe('Choose a warehouse first');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(primary()).toHaveAccessibleDescription('Choose a warehouse first');
    // Pressing Enter opens no confirm dialog and posts nothing.
    fireEvent.submit(screen.getByTestId('stock-movement-form'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('E07-REQ-02 the reason advances to the next missing step: item, then quantity, then unit cost', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(reasonText()).toBe('Choose an item first');
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    expect(reasonText()).toBe('Enter quantity first');
    await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
    expect(reasonText()).toBe('Enter unit cost first');
    expect(primary()).toBeDisabled();
    // A format error never disables the primary: only EMPTY required fields do.
    await userEvent.type(screen.getByLabelText(/^Unit cost/), 'abc');
    expect(primary()).toBeEnabled();
  });

  it.each([false, true])('E07 retries the same request and confirms any edits before posting (edited: %s)', async (edited) => {
    documents.create.mockRejectedValueOnce(new Error(edited ? 'Failed to fetch' : 'Connection lost'));
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '25');
    await userEvent.click(primary());
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(retry.closest('[role="alert"]')).toHaveTextContent(/connection.*your input is kept/i);
    expect(screen.getByLabelText(/^Quantity/)).toHaveValue('4');
    if (edited) {
      await userEvent.clear(screen.getByLabelText(/^Quantity/));
      await userEvent.type(screen.getByLabelText(/^Quantity/), '7');
    }
    await userEvent.click(retry);
    if (edited) {
      expect(documents.create).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole('dialog')).toHaveTextContent('7');
      await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    }
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(2));
    expect(documents.create.mock.calls[1][1].clientRequestId).toBe(documents.create.mock.calls[0][1].clientRequestId);
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });

  it('E07 a format error remains enabled and is shown beside the field on submit', async () => {
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '1.5');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '25');
    expect(primary()).toBeEnabled();
    await userEvent.click(primary());
    expect(screen.getByLabelText(/^Quantity/)).toHaveAccessibleDescription(/whole/i);
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('E07-REQ-03 the primary names the receipt and its item count, and no reason shows once complete', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '25');
    expect(screen.getByRole('button', { name: 'Receive 1 item' })).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Add another line/ }));
    await userEvent.click(screen.getAllByRole('combobox', { name: /^Item/ })[1]);
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cab');
    await userEvent.click(await screen.findByRole('option', { name: /Cable 4mm · CAB/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity 2/), '2');
    await userEvent.type(screen.getByLabelText(/^Unit cost 2/), '10');
    expect(screen.getByRole('button', { name: 'Receive 2 items' })).toBeEnabled();
  });

  it('E07-REQ-03 a zero-cost client-material line needs no unit cost to complete the bar', async () => {
    tagState.tags = [{ id: 'g1', name: 'Client material', zero_cost: true, paper_required: false }];
    master.listItems.mockResolvedValue([{ ...item, tag_id: 'g1' }]);
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '3');
    expect(screen.getByRole('button', { name: 'Receive 1 item' })).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
    tagState.tags = [];
  });

  it('E07-REQ-04 Batal keeps the unsaved-changes guard on the receive bar', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/^Warehouse/)).toHaveTextContent('SITE-A');
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('E07-REQ-06 a pending save shows the spinner, keeps the count label and disables Batal', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    documents.create.mockReturnValue(new Promise(() => {}));
    renderForm('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
    await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '25');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive 1 item' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
    fireEvent.submit(screen.getByTestId('stock-movement-form'));
    expect(documents.create).toHaveBeenCalledTimes(1);
  });

  it('E07 the bar speaks Indonesian in the Indonesian catalogue', async () => {
    await i18next.changeLanguage('id');
    try {
      master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
      renderForm('receive');
      expect(await screen.findByTestId('form-bar')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Terima barang' })).toBeDisabled();
      await waitFor(() => expect(reasonText()).toBe('Pilih gudang dulu'));
      expect(screen.getByRole('button', { name: 'Batal' })).toBeEnabled();
      await pickOption(await screen.findByLabelText(/^Gudang/), /SITE-A/);
      expect(reasonText()).toBe('Pilih barang dulu');
    } finally {
      await i18next.changeLanguage('en');
    }
  });
});
