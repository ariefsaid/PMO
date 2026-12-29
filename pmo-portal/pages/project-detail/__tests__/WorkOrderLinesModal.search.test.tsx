import { describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import WorkOrderLinesModal from '../WorkOrderLinesModal';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import type { WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';
import type { ContractLineFacts } from '@/src/lib/progressBilling';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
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
    /** The same window with other props (the right to edit changes). */
    rerenderWith: (changed: Partial<React.ComponentProps<typeof WorkOrderLinesModal>>) => view.rerender(<WorkOrderLinesModal {...props} {...changed} />),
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
    await screen.findByText('1 line matches of 60 · showing 1–1');
    await user.clear(screen.getByRole('searchbox'));
    await user.click(await screen.findByRole('button', { name: 'Page 2' }));
    expect(screen.getByText('1 unsaved change.')).toBeInTheDocument();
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
    expect(await screen.findByText('Enter a quantity above 0 with at most 3 decimal places, for example 225.9')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /On this work order/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByLabelText(/L-0002 —/)).toHaveFocus());
  });

  it('a dot typed where the person writes a comma is refused with an example in their own number format', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    try {
      const { user, onCreate } = setup(contract(20));
      await stage(user, 'L-0001', '225.9');
      await user.click(screen.getByRole('button', { name: /^Save 1/ }));
      expect(await screen.findByText(/for example 225,9$/)).toBeInTheDocument();
      expect(onCreate).not.toHaveBeenCalled();
    } finally { resetActiveLocale(); }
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
    expect(await screen.findByText('No unsaved changes.')).toBeInTheDocument();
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
    expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();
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

describe('#3851 fix round one: unsaved work and the server\'s word', () => {
  it('a quantity typed in a result row but not added asks the discard question on Cancel, Done, close and Escape, and is not counted', async () => {
    const { user, onClose } = setup(contract(20));
    await user.type(screen.getByLabelText(/L-0003 —/), '4');
    expect(screen.getByText('A typed quantity is not added yet.')).toBeInTheDocument();
    expect(screen.queryByText(/\d+ unsaved change/)).not.toBeInTheDocument();
    for (const close of [
      () => user.click(screen.getByRole('button', { name: 'Cancel' })),
      () => user.click(screen.getByRole('button', { name: 'Done' })),
      () => user.click(screen.getByRole('button', { name: 'Close' })),
      () => user.keyboard('{Escape}'),
    ]) {
      await close();
      const question = await screen.findByRole('alertdialog', { name: /unsaved line changes/i });
      await user.click(within(question).getByRole('button', { name: /keep editing/i }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/L-0003 —/)).toHaveValue('4');
  });

  it('a line created here and deleted by someone else is not "Saved" and blocked for ever', async () => {
    const { user, refetch } = setup(contract(20));
    await stage(user, 'L-0001', '1');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await screen.findByRole('button', { name: 'Done' });
    refetch([allocation(1, 1)]);
    refetch([]);
    expect(screen.getByRole('tab', { name: /On this work order/ })).toHaveAccessibleName(/\b0$/);
    await openOrder(user);
    expect(screen.queryByTestId('lines-order-b1')).not.toBeInTheDocument();
    await openAdd(user);
    expect(screen.getByLabelText(/L-0001 —/)).toBeEnabled();
  });

  it('after a save the server\'s later quantity wins, a stale list does not undo the save and a newer edit of the person stays', async () => {
    const { user, refetch, onUpdate } = setup(contract(20), [allocation(1, 5)]);
    await openOrder(user);
    const field = () => screen.getByLabelText(/L-0001 —/);
    await user.clear(field());
    await user.type(field(), '10');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('a1', 10));
    // A list that was read before the save arrives after it: it must not undo what is shown.
    refetch([allocation(1, 5)]);
    expect(field()).toHaveValue('10');
    refetch([allocation(1, 10)]);
    expect(field()).toHaveValue('10');
    expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();
    // Another person changes it: the server's value is shown.
    refetch([allocation(1, 7)]);
    expect(field()).toHaveValue('7');
    // A newer edit of this person is not overwritten by a refetch.
    await user.clear(field());
    await user.type(field(), '12');
    refetch([allocation(1, 7)]);
    expect(field()).toHaveValue('12');
    expect(screen.getByText('1 unsaved change.')).toBeInTheDocument();
  });

  it('when the right to edit is lost with lines staged, the read-only view shows only saved lines and closing still asks', async () => {
    const { user, rerenderWith, onClose } = setup(contract(20), [allocation(2, 6)]);
    await stage(user, 'L-0003', '4');
    rerenderWith({ canEdit: false });
    expect(screen.getAllByTestId(/^lines-readonly-/)).toHaveLength(1);
    expect(screen.getByTestId('lines-readonly-b2')).toHaveTextContent('6');
    expect(screen.queryByTestId('lines-order-b3')).not.toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('alertdialog', { name: /unsaved line changes/i });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('#3851 fix round one: words', () => {
  it('one match and one line read as English singulars', async () => {
    const { user } = setup(contract(1));
    expect(screen.getByText('1 line · showing 1–1')).toBeInTheDocument();
    await search(user, 'L-0001');
    expect(await screen.findByText('1 line matches of 1 · showing 1–1')).toBeInTheDocument();
  });

  it('a failure reads with one full stop between the sentences, and the Indonesian text names the unsaved lines', async () => {
    const duplicate = Object.assign(new Error('duplicate key'), { code: '23505' });
    const onCreate = vi.fn(async (id: string) => { if (id === 'b2') throw duplicate; });
    const { user } = setup(contract(20), [], { onCreate });
    await stage(user, 'L-0001', '1');
    await stage(user, 'L-0002', '2');
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('L-0002: That already exists. Another record');
    expect(alert.textContent).not.toMatch(/\.\./);
    const partial = (tabsId as unknown as { contractQuantities: { workOrders: { contractLines: Record<string, string> } } }).contractQuantities.workOrders.contractLines.partial;
    expect(partial).toBe('{{ok}} dari {{all}} baris tersimpan. {{bad}} baris belum tersimpan.');
  });
});

describe('#3851 fix round one: layout', () => {
  it('the tab strip grows with its tabs instead of cutting them, and splits the width on a narrow screen', async () => {
    setup(contract(20));
    const strip = screen.getByRole('tablist');
    expect(strip).toHaveClass('group-data-[orientation=horizontal]/tabs:h-auto');
    expect(strip.className).toMatch(/max-sm:w-full/);
  });

  it('shows no heading above the tabs but keeps a named group', () => {
    setup(contract(20));
    expect(screen.queryByText('Bill of quantities lines')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bill of quantities lines' })).toBeInTheDocument();
  });

  it('puts the count under the search field, above the rows, and the pager below them', async () => {
    setup(contract(60));
    const count = screen.getByText('60 lines · showing 1–8');
    const rows = resultRows();
    const pager = screen.getByRole('navigation', { name: 'Pagination' });
    expect(screen.getByRole('searchbox').compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(count.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows[rows.length - 1].compareDocumentPosition(pager) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(/showing 1–8/)).toHaveLength(1);
  });

  it('keeps a long unit on one line beside the quantity', () => {
    setup(contract(3, (n) => (n === 1 ? { unit: 'Meter.Weld' } : {})));
    const unit = within(screen.getByTestId('lines-result-b1')).getByText('Meter.Weld', { selector: 'span' });
    expect(unit).toHaveClass('whitespace-nowrap');
    expect(unit.closest('[data-slot="field"]')).toBeNull();
  });

  it('puts Remove, Release and Try again on the quantity\'s row, and the footer note in the footer', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('refused'));
    const { user } = setup(contract(20), [allocation(2, 6)], { onCreate });
    await stage(user, 'L-0003', '4');
    await openOrder(user);
    for (const [id, name] of [['b2', 'Remove L-0002'], ['b3', 'Release L-0003']]) {
      const controls = screen.getByTestId(`lines-controls-${id}`);
      expect(within(controls).getByRole('textbox')).toBeInTheDocument();
      expect(within(controls).getByRole('button', { name })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const failed = await screen.findByRole('button', { name: 'Try again: L-0003' });
    expect(within(screen.getByTestId('lines-controls-b3')).getByRole('button', { name: 'Try again: L-0003' })).toBe(failed);
    const footer = screen.getByRole('button', { name: 'Cancel' }).parentElement!;
    expect(within(footer).getByText(/Lines save one by one/)).toBeInTheDocument();
  });

  it('on a narrow screen the footer has one full-width main button and no Cancel, and a page is 6 lines', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    try {
      setup(contract(60));
      expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Done' })).toHaveClass('max-sm:w-full');
      expect(resultRows()).toHaveLength(6);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('#3851 fix round two', () => {
  it('fields, units and buttons stand in fixed columns, whatever the unit', async () => {
    const { user } = setup(contract(3, (n) => (n === 2 ? { unit: 'Meter.Weld' } : {})), [allocation(3, 6)]);
    const one = screen.getByTestId('lines-add-controls-b1');
    const two = screen.getByTestId('lines-add-controls-b2');
    expect(one.className).toMatch(/sm:grid-cols-\[[^\]]+\]/);
    expect(two.className).toBe(one.className);
    await user.type(within(two).getByRole('textbox'), '1234567.891');
    expect(within(two).getByRole('textbox')).toHaveValue('1,234,567.891');
    await openOrder(user);
    const order = screen.getByTestId('lines-controls-b3');
    expect(order.className).toMatch(/sm:grid-cols-\[[^\]]+\]/);
  });

  it('on a narrow screen the footer button row takes the whole width', () => {
    setup(contract(20));
    expect(screen.getByRole('button', { name: 'Done' }).parentElement).toHaveClass('max-sm:w-full');
  });

  it('an accepted line gives its reason once to the eye and in full to the screen reader on the disabled Remove', async () => {
    const accepted: ContractLineFacts = { ...factsFor(contract(20))[0], allocations: [{ workOrderId: 'wo-1', boqItemId: 'b1', quantity: 6, claimedQuantity: 0, acceptedQuantity: 5, final: false }] };
    const items = contract(20);
    const { user } = setup(items, [allocation(1, 6)], { contractLines: [accepted, ...factsFor(items).slice(1)] });
    await openOrder(user);
    expect(screen.getByText(/A confirmed BAST accepted 5 m3: the lower limit/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const remove = screen.getByRole('button', { name: 'Remove L-0001' });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAccessibleDescription(/already accepted 5 m3, so this allocation cannot be removed/);
  });

  it('says a typed quantity is not added yet instead of "no unsaved changes"', async () => {
    const { user } = setup(contract(20));
    await user.type(screen.getByLabelText(/L-0003 —/), '4');
    expect(screen.queryByText('No unsaved changes.')).not.toBeInTheDocument();
    expect(screen.getByText('A typed quantity is not added yet.')).toBeInTheDocument();
    await stage(user, 'L-0004', '2');
    expect(screen.getByText(/^1 unsaved change\./)).toBeInTheDocument();
    expect(screen.getByText('A typed quantity is not added yet.')).toBeInTheDocument();
  });

  it('typed text for an item another person put on the order meanwhile is dropped', async () => {
    const { user, refetch, onClose } = setup(contract(20));
    await user.type(screen.getByLabelText(/L-0003 —/), '4');
    refetch([allocation(3, 5)]);
    expect(screen.queryByText('A typed quantity is not added yet.')).not.toBeInTheDocument();
    expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the tabs, the search and the count at the top of the panel while the list scrolls', async () => {
    const { user } = setup(contract(60));
    const header = screen.getByRole('tablist').closest('.sticky')!;
    expect(header).not.toBeNull();
    // It covers the panel's top inset, so no row shows above the tabs.
    expect(header).toHaveClass('-top-[var(--space-content-inset)]', 'pt-[var(--space-content-inset)]', 'bg-popover');
    expect(within(header as HTMLElement).getByRole('searchbox')).toBeInTheDocument();
    expect(within(header as HTMLElement).getByText('60 lines · showing 1–8')).toBeInTheDocument();
    await openOrder(user);
    expect(screen.getByRole('tablist').closest('.sticky')).not.toBeNull();
    expect(within(screen.getByRole('tablist').closest('.sticky') as HTMLElement).queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('says the page at the left and shows no page-size text, as the picture does', () => {
    setup(contract(60));
    expect(screen.getByText('Page 1 of 8')).toBeInTheDocument();
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument();
    // The words go on a phone, the names stay.
    expect(screen.getByRole('button', { name: 'Next page' }).querySelector('.max-sm\\:hidden')).toHaveTextContent('Next');
  });
});
