import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { DsrContractItem } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import { SiteReportLines } from './SiteReportLines';
import type { FormLine } from './siteReportForm';

/** #3952 (REQ-10, REQ-11): the fields of the line editor (pictures sr-entry and sr-phone) and the summary of a line. */
const item: DsrContractItem = { id: 'l1', boq_item_id: 'b1', item_code: 'I-1', description: 'Steel pipe fabrication', unit: 'm', catalogue_item_id: null };
const col = (id: string, label: string, kind: LineColumn['kind'], extra: Partial<LineColumn> = {}): LineColumn =>
  ({ id, label, kind, options: kind === 'choice' ? ['Butt', 'Socket'] : null, sort_order: 0, archived_at: null, ...extra });
const columns = [col('c1', 'Weld diameter (inch)', 'number'), col('c2', 'Joint type', 'choice'), col('c3', 'Heat number', 'text'),
  col('c4', 'Old column', 'text', { archived_at: '2026-03-01T00:00:00Z' })];
const line = (over: Partial<FormLine> = {}): FormLine => ({ id: 'a', workOrderLineId: 'l1', subStage: 'Welding 60%', quantity: '36', ...over });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const onPhone = () => vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn() })));

function Harness({ initial, onForm, errors = {} }: { initial: FormLine[]; onForm?: (l: FormLine[]) => void; errors?: Record<string, string> }) {
  const [lines, setLines] = useState(initial);
  return (
    <SiteReportLines
      lines={lines} onChange={(l) => { setLines(l); onForm?.(l); }} errors={Object.fromEntries(Object.entries(errors).map(([k]) => [k, 'x']))} errorText={(k) => errors[k]}
      itemById={new Map([[item.id, item]])} savedUnit={() => undefined} renderItemPicker={() => <div>picker</div>}
      sections={[]} hasSections={false} amountNode={() => null} lineChanges={[]} viewerIsAuthor columns={columns}
    />
  );
}

describe('line fields in the editor', () => {
  it('REQ-10 REQ-11 the editor offers the sub area, the scope of work, the live columns and the line note, and no archived column', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[line()]} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const editor = screen.getByTestId('dsr-line-editor-0');
    for (const name of ['Sub area', 'Scope of work', 'Weld diameter (inch)', 'Heat number', 'Line note']) expect(within(editor).getByRole('textbox', { name: new RegExp(name.replace(/[()]/g, '.')) })).toBeInTheDocument();
    expect(within(editor).getByRole('combobox', { name: /Joint type/ })).toBeInTheDocument();
    expect(within(editor).queryByText('Old column')).toBeNull();
    expect(within(editor).getByPlaceholderText('Optional')).toBe(within(editor).getByRole('textbox', { name: /Line note/ }));
  });

  it('a value typed in each kind of field reaches the line, as text keyed by the column', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[line()]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.type(screen.getByRole('textbox', { name: /Sub area/ }), 'Workshop B');
    await user.type(screen.getByRole('textbox', { name: /Scope of work/ }), 'Fitting');
    await user.type(screen.getByRole('textbox', { name: /Weld diameter/ }), '6');
    await user.selectOptions(screen.getByRole('combobox', { name: /Joint type/ }), 'Socket');
    await user.type(screen.getByRole('textbox', { name: /Line note/ }), 'Rain');
    expect(seen.at(-1)?.[0]).toMatchObject({ subArea: 'Workshop B', scopeOfWork: 'Fitting', remark: 'Rain', extra: { c1: '6', c2: 'Socket' } });
  });

  it('opening the line changes nothing: an old value stays, and a value of an archived column is kept', async () => {
    const user = userEvent.setup();
    const seen: FormLine[][] = [];
    render(<Harness initial={[line({ extra: { c4: 'kept', c2: 'Flange' } })]} onForm={(l) => seen.push(l)} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(seen).toHaveLength(0);
    // a choice that is no longer in the list stays choosable
    expect(within(screen.getByRole('combobox', { name: /Joint type/ })).getByRole('option', { name: 'Flange' })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: /Heat number/ }), 'H-1');
    expect(seen.at(-1)?.[0].extra).toEqual({ c4: 'kept', c2: 'Flange', c3: 'H-1' });
  });

  it('REQ-11 a wrong value shows its message under its own field', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[line({ extra: { c1: 'abc' } })]} errors={{ 'progress.0.extra.c1': 'Enter a number, for example 6 or 6.5' }} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('textbox', { name: /Weld diameter/ })).toHaveAccessibleDescription('Enter a number, for example 6 or 6.5');
  });

  it('the row summary reads stage, sub area and the column values, as in the picture', () => {
    render(<Harness initial={[line({ subArea: 'Workshop B', extra: { c1: '6', c4: 'kept' } })]} />);
    expect(screen.getByText('Welding 60% · Workshop B · Weld diameter 6 inch · Old column kept')).toBeInTheDocument();
  });

  it('the row summary names the scope of work too', () => {
    render(<Harness initial={[line({ subArea: 'Workshop B', scopeOfWork: 'Fitting' })]} />);
    expect(screen.getByText('Welding 60% · Workshop B · Fitting')).toBeInTheDocument();
  });

  it('on a phone the same fields sit in the bottom sheet', async () => {
    onPhone();
    const user = userEvent.setup();
    render(<Harness initial={[line()]} />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const sheet = screen.getByTestId('dsr-line-sheet-0');
    for (const name of ['Sub area', 'Scope of work', 'Weld diameter (inch)', 'Line note']) expect(within(sheet).getByRole('textbox', { name: new RegExp(name.replace(/[()]/g, '.')) })).toBeInTheDocument();
  });
});
