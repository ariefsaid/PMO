import { useMemo, useState, type ReactNode } from 'react';
import { useTable, type ColumnDef } from '@tanstack/react-table';
import { Button } from '@/src/components/blocks/ActionButton';
import { DecisionBar, DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { DecisionOutcomeBanner } from '@/src/components/blocks/DecisionOutcomeBanner';
import { DecisionOutcomeCtx, useDecisionSuccess, type DecisionOutcome } from '@/src/components/blocks/decisionOutcomeContext';
import { TaxRateFields } from '@/src/components/blocks/TaxRateFields';
import { useToast } from '@/src/components/blocks/Toast';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { DataGridTable } from '@/src/components/reui/data-grid/data-grid-table';
import { SheetFigure, SheetLine, SheetLines } from '@/src/components/templates/FormLines';
import { useSheetLayout } from '@/src/components/templates/sheetLayout';
import { useStandaloneTaxFields } from '@/src/hooks/useStandaloneTaxFields';
import type { Sample } from './galleryTypes';

/** Holds one value, so a control on the page really changes. */
export function Hold<T>({ start, children }: { start: T; children: (value: T, set: (next: T) => void) => ReactNode }) {
  const [value, setValue] = useState<T>(start);
  return <>{children(value, (next) => setValue(() => next))}</>;
}

/** A button that opens an overlay, so a dialog or a drawer never covers the page by itself. */
export function Opens({ s, children }: { s: Sample; children: (open: boolean, close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" data-gallery-opens onClick={() => setOpen(true)}>{s.w.open}</Button>
    {children(open, () => setOpen(false))}
  </>;
}

/** The same for a box that sits on the button that opened it. */
export function OpensOn({ s, children }: { s: Sample; children: (anchor: HTMLElement | null, close: () => void) => ReactNode }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return <>
    <Button variant="outline" data-gallery-opens onClick={(event) => setAnchor(event.currentTarget)}>{s.w.open}</Button>
    {children(anchor, () => setAnchor(null))}
  </>;
}

export const Row = ({ children }: { children: ReactNode }) => <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>;
export const Stack = ({ children }: { children: ReactNode }) => <div className="flex min-w-0 flex-col gap-3">{children}</div>;
/** Half a phone wide: the place where long words and amounts break a layout. */
export const Narrow = ({ children }: { children: ReactNode }) => <div className="w-40 min-w-0">{children}</div>;
/** A bar that is fixed to the window is fixed to this box instead: a transformed box holds its fixed children. */
export const Window = ({ children }: { children: ReactNode }) => (
  <div className="relative min-h-40 min-w-0 overflow-hidden rounded-md border border-border" style={{ transform: 'translateZ(0)' }}>{children}</div>
);

export function ToastButtons({ s }: { s: Sample }) {
  const { toast } = useToast();
  return <Row>
    <Button variant="outline" data-gallery-opens onClick={() => toast(s.w.saved, s.long, 'success')}>{s.w.saved}</Button>
    <Button variant="outline" onClick={() => toast(s.w.note, s.money, 'info')}>{s.w.note}</Button>
    <Button variant="outline" onClick={() => toast(s.w.late, s.long, 'warning')}>{s.w.late}</Button>
    <Button variant="outline" onClick={() => toast(s.w.errorTitle, s.w.errorText, 'error')}>{s.w.errorTitle}</Button>
  </Row>;
}

function DecisionButton({ s }: { s: Sample }) {
  const report = useDecisionSuccess();
  return <Button variant="outline" data-gallery-opens onClick={() => report(s.w.saved, s.long)}>{s.w.approve}</Button>;
}

/** In a queue the outcome is a line on the page; outside a queue the same call is a toast. */
export function DecisionOutcomes({ s, queue }: { s: Sample; queue: boolean }) {
  const [outcome, setOutcome] = useState<DecisionOutcome | null>(null);
  if (!queue) return <DecisionButton s={s} />;
  return <DecisionOutcomeCtx.Provider value={(next) => setOutcome({ ...next, id: 1 })}>
    <DecisionOutcomeBanner outcome={outcome} onDismiss={() => setOutcome(null)} />
    <DecisionButton s={s} />
  </DecisionOutcomeCtx.Provider>;
}

export function SharedDecisionBar({ s, blocked }: { s: Sample; blocked: boolean }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  return <Stack>
    <DecisionBarProvider target={target} blocked={blocked}>
      <p className="text-control">{s.long}</p>
      <DecisionBar><Row><Button variant="outline">{s.w.sendBack}</Button><Button>{s.w.approve}</Button></Row></DecisionBar>
    </DecisionBarProvider>
    <div ref={setTarget} className="flex rounded-md border border-border p-3" />
  </Stack>;
}

export function TaxFields({ s, rate }: { s: Sample; rate: string }) {
  const [tax, setTax] = useState('');
  const fields = useStandaloneTaxFields(String(s.amount), 'exclusive', tax, setTax, rate);
  return <TaxRateFields fields={fields} fromProject={rate ? s.long : undefined} />;
}

const SHEET_COLUMNS = 'minmax(0,1fr) 5rem 12rem';
export function SheetLinesSample({ s }: { s: Sample }) {
  const layout = useSheetLayout(SHEET_COLUMNS);
  return <SheetLines layout={layout} columns={SHEET_COLUMNS} cardColumns="minmax(0,1fr)"
    heads={[{ label: s.w.item }, { label: s.w.quantity, numeric: true }, { label: s.w.amount, numeric: true }]}>
    <SheetLine><span className="min-w-0">{s.long}</span><SheetFigure label={s.w.quantity}>12</SheetFigure><SheetFigure label={s.w.amount}>{s.money}</SheetFigure></SheetLine>
    <SheetLine><span className="min-w-0">{s.w.itemB}</span><SheetFigure label={s.w.quantity}>3</SheetFigure><SheetFigure label={s.w.amount}>{s.money}</SheetFigure></SheetLine>
  </SheetLines>;
}

interface GridLine { id: string; name: string; money: string }
export function GridSample({ s, state }: { s: Sample; state?: 'loading' | 'empty' }) {
  const data = useMemo<GridLine[]>(() => (state ? [] : [{ id: 'a', name: s.long, money: s.money }, { id: 'b', name: s.w.itemB, money: s.money }]), [s, state]);
  const columns = useMemo<ColumnDef<DataGridFeatures, GridLine>[]>(() => [
    { id: 'name', accessorKey: 'name', size: 320, header: ({ column }) => <DataGridColumnHeader column={column} title={s.w.item} /> },
    { id: 'money', accessorKey: 'money', size: 200, header: ({ column }) => <DataGridColumnHeader column={column} title={s.w.amount} /> },
  ], [s]);
  const table = useTable<DataGridFeatures, GridLine>({ features: dataGridFeatures, data, columns, getRowId: (line) => line.id });
  return <DataGrid table={table} recordCount={data.length} isLoading={state === 'loading'} loadingMessage={s.w.loading} emptyMessage={s.w.emptyTitle} tableLayout={{ width: 'fixed', headerBackground: true, rowBorder: true }}>
    <div className="w-full overflow-auto"><DataGridTable /></div>
  </DataGrid>;
}
