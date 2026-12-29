import { describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import WorkOrderLinesModal from '../WorkOrderLinesModal';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import type { WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';
import type { ContractLineFacts } from '@/src/lib/progressBilling';
import { applyOrgTerms } from '@/src/lib/i18n/orgTerms';
import tabsEn from '../../../public/locales/en/projectTabs.json';
import tabsId from '../../../public/locales/id/projectTabs.json';

/**
 * #3851 part one: the contract-line window draws one page of results plus the order's own lines, never the whole contract.
 * Synthetic data only.
 */
const counted = vi.hoisted(() => ({ fields: 0 }));
vi.mock('@/src/components/blocks/fields', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/fields')>();
  return { ...actual, NumberField: (props: React.ComponentProps<typeof actual.NumberField>) => { counted.fields += 1; return <actual.NumberField {...props} />; } };
});

const item = (n: number, over: Partial<BoqItemRow> = {}): BoqItemRow => ({
  id: `b${n}`, org_id: 'o', project_id: 'p', earning_basis: 'unit_rate', line_no: null, import_key: null,
  item_code: `L-${String(n).padStart(4, '0')}`, description: `Synthetic work ${n}`, unit: 'm3', quantity: 100, rate: 10, created_at: '',
  catalogue_item_id: null, catalogue_variant_id: null, catalogue_priced_as_of: null, discipline_id: null, ...over,
});
const contract = (count: number, special: (n: number) => Partial<BoqItemRow> = () => ({})) => Array.from({ length: count }, (_, i) => item(i + 1, special(i + 1)));
const factsFor = (items: BoqItemRow[]): ContractLineFacts[] => items.map((row) => ({
  boqItemId: row.id, earningBasis: 'unit_rate', lineNo: null, orderedQuantity: 0, acceptedQuantity: 0, closedFinal: 0,
  earnedQuantity: 0, contractBalance: 50, allocations: [],
}));
const allocation = (n: number, quantity = 6): WorkOrderLineRow => ({ id: `a${n}`, org_id: 'o', work_order_id: 'wo-1', boq_item_id: `b${n}`, quantity, created_at: '' });
const WO = { id: 'wo-1', wo_number: 'WO-1', title: 'Order', status: 'Draft' };

function setup(items: BoqItemRow[], allocations: WorkOrderLineRow[] = [], over: Partial<React.ComponentProps<typeof WorkOrderLinesModal>> = {}) {
  const fns = {
    onCreate: vi.fn().mockResolvedValue(undefined), onUpdate: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined), onError: vi.fn(), onClose: vi.fn(),
  };
  const props = { workOrder: WO, boqItems: items, contractLines: factsFor(items), allocations, canEdit: true, ...fns, ...over };
  const view = render(<WorkOrderLinesModal {...props} />);
  return {
    ...fns, user: userEvent.setup(), items,
    /** The caller's refetch: same window, new allocations. */
    refetch: (next: WorkOrderLineRow[]) => view.rerender(<WorkOrderLinesModal {...props} allocations={next} />),
  };
}
type User = ReturnType<typeof userEvent.setup>;
const openOrder = (user: User) => user.click(screen.getByRole('tab', { name: /On this work order/ }));
const openAdd = (user: User) => user.click(screen.getByRole('tab', { name: /Add from contract/ }));
const search = (user: User, text: string) => user.type(screen.getByRole('searchbox', { name: /Search by item code/ }), text);
const stage = async (user: User, code: string, quantity: string) => {
  await user.type(screen.getByLabelText(new RegExp(`${code} —`)), quantity);
  await user.click(screen.getByRole('button', { name: `Add ${code}` }));
};
const resultRows = () => screen.queryAllByTestId(/^lines-result-/);

describe('#3851 only the visible lines are drawn', () => {
  it('2,400 contract lines draw one page of 8 results, then only the order\'s own line on the second tab', async () => {
    const { user } = setup(contract(2400), [allocation(500)]);
    expect(resultRows()).toHaveLength(8);
    expect(screen.getAllByRole('textbox')).toHaveLength(8);
    expect(screen.getByText('2,400 lines · showing 1–8')).toBeInTheDocument();
    await openOrder(user);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.getByLabelText(/L-0500 —/)).toHaveValue('6');
    expect(resultRows()).toHaveLength(0);
  });

  it('a search draws a page of matches only, code matches first, with the count and a highlight', async () => {
    const lines = contract(2400, (n) => (n % 65 === 0 ? { description: `Zebra crossing ${n}` } : {}));
    const { user } = setup(lines);
    await search(user, 'zebra');
    // 2,400 / 65 = 36 lines whose description has the word.
    expect(await screen.findByText('36 lines match of 2,400 · showing 1–8')).toBeInTheDocument();
    expect(resultRows()).toHaveLength(8);
    expect(screen.getAllByRole('textbox')).toHaveLength(8);
    expect(document.querySelectorAll('mark').length).toBeGreaterThan(0);
    expect(document.querySelector('mark')).toHaveTextContent(/zebra/i);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Page 5' }));
    expect(resultRows()).toHaveLength(4);
    expect(screen.getByText('36 lines match of 2,400 · showing 33–36')).toBeInTheDocument();
  });

  it('a part of the code matches and ranks before a description match', async () => {
    const lines = contract(300, (n) => (n === 250 ? { description: 'See L-0007 for detail' } : {}));
    const { user } = setup(lines);
    await search(user, 'l-0007');
    await screen.findByText('2 lines match of 300 · showing 1–2');
    const rows = resultRows();
    expect(rows[0]).toHaveTextContent('L-0007');
    expect(rows[1]).toHaveTextContent('L-0250');
  });

  it('a keystroke draws the same number of fields with 50 lines as with 2,400', async () => {
    const draw = async (count: number) => {
      const { user } = setup(contract(count));
      const field = screen.getAllByRole('textbox')[0];
      counted.fields = 0;
      await user.type(field, '7');
      const drawn = counted.fields;
      cleanup();
      return drawn;
    };
    const small = await draw(50);
    const large = await draw(2400);
    expect(small).toBeGreaterThan(0);
    expect(large).toBe(small);
    expect(large).toBeLessThanOrEqual(16);
  });

  it.each([['read-only', { canEdit: false }], ['frozen', { workOrder: { ...WO, status: 'Closed' } }]])(
    'a %s window draws only the order\'s lines out of 2,400',
    (_name, over) => {
      setup(contract(2400), [allocation(7), allocation(900)], over as never);
      expect(screen.queryAllByTestId(/^lines-readonly-/)).toHaveLength(2);
      expect(screen.queryAllByRole('textbox')).toHaveLength(0);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(resultRows()).toHaveLength(0);
    },
  );

  it('nothing found says so, keeps the typed text and clears on request', async () => {
    const { user } = setup(contract(40));
    await search(user, 'qqqq');
    expect(await screen.findByText('No contract line for “qqqq”')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('qqqq');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(resultRows()).toHaveLength(8);
  });
});

describe('#3851 staged lines and one Save', () => {
  it('a staged line survives a new search and a page change, and a line already on the order cannot be added twice', async () => {
    const { user } = setup(contract(60));
    await stage(user, 'L-0003', '4');
    await search(user, 'L-0040');
    await screen.findByText('1 lines match of 60 · showing 1–1');
    await user.clear(screen.getByRole('searchbox'));
    await user.click(await screen.findByRole('button', { name: 'Page 2' }));
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Page 1' }));
    // The staged line shows in the results as already on the order, with a link, and has no second field.
    const row = screen.getByTestId('lines-result-b3');
    expect(row).toHaveTextContent('Already on this work order · 4 m3');
    expect(within(row).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /View L-0003/ }));
    expect(screen.getByLabelText(/L-0003 —/)).toHaveValue('4');
    expect(screen.getByText('New, not saved')).toBeInTheDocument();
  });

  it('one wrong quantity saves nothing, opens the second tab on that line and says why', async () => {
    const { user, onCreate } = setup(contract(20));
    await stage(user, 'L-0001', '4');
    await stage(user, 'L-0002', '0');
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    expect(onCreate).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter a quantity above 0 with at most 3 decimal places')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /On this work order/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByLabelText(/L-0002 —/)).toHaveFocus());
  });

  it('a partial failure keeps the saved lines saved, lists the failed line first and "save again" sends only it', async () => {
    const onCreate = vi.fn(async (id: string) => { if (id === 'b2' && onCreate.mock.calls.filter(([x]) => x === 'b2').length === 1) throw new Error('this work order is closed'); });
    const { user } = setup(contract(20), [], { onCreate });
    await stage(user, 'L-0001', '1');
    await stage(user, 'L-0002', '2');
    await stage(user, 'L-0003', '3');
    await user.click(screen.getByRole('button', { name: 'Save 3 changes' }));
    expect(await screen.findByText('2 of 3 lines saved. 1 not saved.')).toBeInTheDocument();
    expect(onCreate).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('alert')).toHaveTextContent('L-0002');
    const items = screen.getAllByTestId(/^lines-order-/);
    expect(items[0]).toHaveTextContent('Failed to save');
    expect(within(items[0]).getByRole('button', { name: /Try again: L-0002/ })).toBeInTheDocument();
    expect(screen.getAllByText('Saved')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Save 1 line again' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(4));
    expect(onCreate.mock.calls.map(([id]) => id)).toEqual(['b1', 'b2', 'b3', 'b2']);
    expect(await screen.findByText('No unsaved changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('after the caller\'s refetch a staged line stays staged, a saved line is not created again and a new edit updates it', async () => {
    const { user, onCreate, onUpdate, refetch } = setup(contract(20));
    await stage(user, 'L-0001', '1');
    await stage(user, 'L-0002', '2');
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    await openOrder(user);
    // Saved, but the list has not refreshed yet: the field waits, so nothing can be created a second time.
    expect(screen.getByLabelText(/L-0001 —/)).toBeDisabled();
    await openAdd(user);
    await stage(user, 'L-0005', '5');
    refetch([allocation(1, 1), allocation(2, 2)]);
    await openOrder(user);
    expect(screen.getByLabelText(/L-0005 —/)).toHaveValue('5');
    expect(screen.getByText('New, not saved')).toBeInTheDocument();
    const first = screen.getByLabelText(/L-0001 —/);
    expect(first).toBeEnabled();
    await user.clear(first);
    await user.type(first, '9');
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('a1', 9));
    expect(onCreate).toHaveBeenCalledTimes(3);
    expect(onCreate).toHaveBeenLastCalledWith('b5', 5);
  });

  it('releasing a staged line asks nothing and drops it; the footer note says lines save one by one', async () => {
    const { user } = setup(contract(20));
    expect(screen.getByText('Lines save one by one.')).toBeInTheDocument();
    await stage(user, 'L-0001', '1');
    await openOrder(user);
    await user.click(screen.getByRole('button', { name: 'Release L-0001' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('lines-order-b1')).not.toBeInTheDocument();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });
});

describe('#3851 the renameable work-order term', () => {
  const contractLines = (catalogue: unknown) => ((catalogue as { contractQuantities: { workOrders: { contractLines: Record<string, string> } } }).contractQuantities.workOrders.contractLines);
  const NEW_KEYS = ['tabOrder', 'alreadyOn', 'viewRow', 'orderEmpty', 'orderTabEmpty'] as const;

  it.each(NEW_KEYS)('English %s follows an organisation\'s own word for a work order', (key) => {
    const text = contractLines(tabsEn)[key];
    expect(text).toMatch(/work order/);
    const renamed = applyOrgTerms(text, 'en', { en: { workOrder: { singular: 'SPK', plural: 'SPKs' } } });
    expect(renamed).toContain('SPK');
    expect(renamed).not.toMatch(/work order/);
  });

  it.each(NEW_KEYS)('Indonesian %s names the term by the shared reference, never by its own spelling', (key) => {
    const text = contractLines(tabsId)[key];
    expect(text).toContain('$t(common:terms.clientWorkOrder)');
    expect(text.replace(/\$t\([^)]*\)/g, '')).not.toMatch(/perintah kerja|\bPK\b|work order/i);
  });
});
