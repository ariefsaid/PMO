import { afterEach, describe, expect, it, vi } from 'vitest';
import { within } from '@testing-library/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { DsrContractItem, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import { SiteReportLines, type SiteReportLinesProps } from './SiteReportLines';
import type { FormLine } from './siteReportForm';

/** Second story of the daily sales epic, part (a): the line editor (pictures sr-entry, sr-parts, sr-phone). */
const item: DsrContractItem = { id: 'l1', boq_item_id: 'b1', item_code: 'I-1', description: 'Steel pipe fabrication', unit: 'm', catalogue_item_id: null };
const sent = (over: Partial<FormLine>): FormLine => ({ id: 'a', workOrderLineId: 'l1', subStage: '', quantity: '34', reportedQuantity: '36', reportedUnit: 'm', ...over });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** A phone: the media query for desktop does not match. */
const onPhone = () => vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn() })));

function Harness({ initial, changes = [], extra = {}, onForm }: { initial: FormLine[]; changes?: DsrLineChange[]; extra?: Partial<SiteReportLinesProps>; onForm?: (l: FormLine[]) => void }) {
  const [lines, setLines] = useState(initial);
  return (
    <SiteReportLines
      lines={lines} onChange={(l) => { setLines(l); onForm?.(l); }} errors={{}} errorText={() => undefined}
      itemById={new Map([[item.id, item]])} savedUnit={() => undefined}
      renderItemPicker={(i) => <div data-testid={`picker-${i}`}>picker</div>}
      sections={[]} hasSections={false} amountNode={() => null} lineChanges={changes} viewerIsAuthor {...extra}
    />
  );
}

describe('SiteReportLines', () => {
  it('REQ-12 a changed line shows what was reported and what stands now, with who changed it', () => {
    const change: DsrLineChange = { id: 'c1', line_id: 'a', field: 'quantity', party: 'author', round: 1, old_value: 36, new_value: 34, changed_by: 'u1', changed_at: '2026-03-10T09:00:00Z' };
    render(<Harness initial={[sent({})]} changes={[change]} />);
    expect(screen.getByText('Steel pipe fabrication')).toBeInTheDocument();
    // A report sent before shows Reported and Checked as two columns; the checked quantity is bold when it differs.
    expect(screen.getByTestId('dsr-line-reported-0')).toHaveTextContent('36');
    expect(screen.getByText('34')).toHaveClass('font-semibold');
    expect(screen.getByTestId('dsr-line-label-0')).toHaveTextContent('Changed by author');
  });

  it('REQ-07 writing work without an item opens a text field, shows no quantity field, and says it earns no revenue', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Write work without an item' }));
    await user.type(screen.getByRole('textbox', { name: /Work/ }), 'Help unload material');
    expect(seen.at(-1)).toEqual([{ workOrderLineId: '', subStage: '', quantity: '', description: 'Help unload material' }]);
    expect(screen.queryByRole('textbox', { name: /Quantity/ })).toBeNull();
    expect(screen.getByText('Without a quantity, this line is recorded as an activity and earns no revenue.')).toBeInTheDocument();
    expect(screen.getByText('No quantity')).toBeInTheDocument();
  });

  it('REQ-08 the quantity field of a written line appears only when the check step allows it', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[]} extra={{ quantityWithoutItem: true }} />);
    await user.click(screen.getByRole('button', { name: 'Write work without an item' }));
    expect(screen.getByRole('textbox', { name: /Quantity done \(optional\)/ })).toBeInTheDocument();
  });

  it('REQ-12 deleting a line that was sent keeps it, struck through, with Restore', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[sent({})]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Delete line' }));
    expect(seen.at(-1)?.[0]).toMatchObject({ id: 'a', removed: true, quantity: '0', reportedQuantity: '36' });
    expect(screen.getByText('Steel pipe fabrication')).toHaveClass('line-through');
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('L6 Restore waits for the line history: with the history not loaded there is no Restore on a removed line', () => {
    render(<Harness initial={[sent({ removed: true, quantity: '0' })]} extra={{ changesReady: false }} />);
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });

  it('L6 with the history loaded and no checker removal, the author may restore', () => {
    render(<Harness initial={[sent({ removed: true, quantity: '0' })]} extra={{ changesReady: true }} />);
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('L7 the author deleting a line the checker added keeps it, struck through, and does not drop it as never sent', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[sent({ origin: 'checker', reportedQuantity: undefined, reportedUnit: undefined, quantity: '5' })]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Delete line' }));
    expect(seen.at(-1)).toHaveLength(1);
    expect(seen.at(-1)?.[0]).toMatchObject({ id: 'a', removed: true });
    expect(screen.getByText('Steel pipe fabrication')).toHaveClass('line-through');
  });

  it('REQ-12 deleting a line that was never sent removes it', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[{ workOrderLineId: 'l1', subStage: '', quantity: '5' }]} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Delete line' }));
    expect(screen.queryByTestId('dsr-line-0')).toBeNull();
  });

  it('REQ-13 a line the checker removed offers no action to the author', () => {
    const change: DsrLineChange = { id: 'c1', line_id: 'a', field: 'removed', party: 'checker', round: 1, old_value: {}, new_value: {}, changed_by: 'u2', changed_at: '2026-03-10T09:00:00Z' };
    render(<Harness initial={[sent({ removed: true, quantity: '0' })]} changes={[change]} />);
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(screen.getByTestId('dsr-line-locked-0')).toHaveTextContent('Removed by the checker');
    expect(screen.getByTestId('dsr-line-label-0')).toHaveTextContent('Removed by checker');
  });

  it('REQ-12 the author restores a line they removed: it comes back open with an empty quantity', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[sent({ removed: true, quantity: '0' })]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    expect(seen.at(-1)?.[0]).toMatchObject({ id: 'a', removed: false, quantity: '' });
    expect(screen.getByTestId('dsr-line-editor-0')).toBeInTheDocument();
  });

  it('with no contract items on the work order, only the written line is offered', () => {
    render(<Harness initial={[]} extra={{ noItems: true }} />);
    expect(screen.queryByRole('button', { name: 'Add progress' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Write work without an item' })).toBeInTheDocument();
  });

  it('adds a line for a contract item with the picker open', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    await user.click(screen.getByRole('button', { name: 'Add progress' }));
    expect(screen.getByTestId('picker-0')).toBeInTheDocument();
  });

  it('picture sr-phone: on a phone a tap on a line opens the sheet "Progress line" with Delete line and Done, and no inline editor', async () => {
    onPhone();
    const user = userEvent.setup();
    render(<Harness initial={[sent({})]} />);
    // The whole card opens the sheet, and a chevron says so: there is no separate Change button on a phone.
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Open Steel pipe fabrication/ }));
    const sheet = screen.getByTestId('dsr-line-sheet-0');
    expect(screen.queryByTestId('dsr-line-editor-0')).toBeNull();
    expect(within(sheet).getByText('Progress line')).toBeInTheDocument();
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual(['Delete line', 'Done']);
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('dsr-line-sheet-0')).toBeNull();
  });

  it('picture sr-phone: Delete line in the sheet keeps a sent line, struck through', async () => {
    onPhone();
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[sent({})]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: /Open Steel pipe fabrication/ }));
    await user.click(within(screen.getByTestId('dsr-line-sheet-0')).getByRole('button', { name: 'Delete line' }));
    expect(seen.at(-1)?.[0]).toMatchObject({ id: 'a', removed: true });
    expect(screen.queryByTestId('dsr-line-sheet-0')).toBeNull();
  });

  it('the sheet of a line sent before shows the reported quantity read-only beside the current one, and the stage stays, disabled, when there is none', async () => {
    onPhone();
    const user = userEvent.setup();
    render(<Harness initial={[sent({})]} extra={{ quantityWithoutItem: true }} />);
    await user.click(screen.getByRole('button', { name: /Open Steel pipe fabrication/ }));
    const sheet = within(screen.getByTestId('dsr-line-sheet-0'));
    const reported = sheet.getByLabelText('Reported (m)');
    expect(reported).toBeDisabled();
    expect(reported).toHaveValue('36');
    expect(sheet.getByLabelText('Checked quantity (m)')).toHaveValue('34');
    expect(sheet.getByLabelText('Stage')).toBeDisabled();
    expect(sheet.getByLabelText('Stage')).toHaveAttribute('placeholder', 'No stage');
  });

  it('"Change" is a link in the normal link colour on a desktop', () => {
    render(<Harness initial={[sent({})]} />);
    expect(screen.getByRole('button', { name: 'Change' })).toHaveClass('text-primary-text');
  });

  it('a line without an item that carries a quantity asks for its unit while the check step is on', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[{ workOrderLineId: '', subStage: '', quantity: '', description: 'Help unload' }]} extra={{ quantityWithoutItem: true }} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.type(screen.getByLabelText('Quantity done (optional)'), '4');
    await user.type(screen.getByLabelText('Unit'), 'titik');
    expect(seen.at(-1)?.[0]).toMatchObject({ quantity: '4', unit: 'titik' });
  });

  it('picture sr-entry: on a desktop the open editor ends with Delete line at the left and Done at the right', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[sent({})]} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const editor = screen.getByTestId('dsr-line-editor-0');
    expect(screen.queryByTestId('dsr-line-sheet-0')).toBeNull();
    expect(within(editor).getAllByRole('button').map((b) => b.textContent)).toEqual(['Delete line', 'Done']);
  });

  it('a line whose quantity stands at its reported quantity shows both quantities and no bold', () => {
    render(<Harness initial={[sent({ quantity: '36' })]} />);
    expect(screen.getByTestId('dsr-line-reported-0')).toHaveTextContent('36');
    expect(screen.getAllByText('36')[1]).not.toHaveClass('font-semibold');
  });
});
