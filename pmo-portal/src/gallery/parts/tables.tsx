import { Button } from '@/src/components/blocks/ActionButton';
import { TextField } from '@/src/components/blocks/fields/TextField';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { ColumnChooser } from '@/src/components/templates/table/ColumnChooser';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { MenuReason } from '@/src/components/templates/table/MenuReason';
import { PaginationFooter, WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { SettingsRecordList } from '@/src/components/templates/table/SettingsRecordList';
import { SettledText } from '@/src/components/templates/table/SettledText';
import { SearchMini, Toolbar } from '@/src/components/templates/table/TableControls';
import { StickyRowHeader, StickyTableHeader, TableFrame } from '@/src/components/templates/table/TableFrame';
import type { GalleryPart, Sample } from '../galleryTypes';
import { Hold, Row, Stack } from '../helpers';

interface Line { id: string; name: string; group: string; amount: number }
const lines = (s: Sample): Line[] => [{ id: 'a', name: s.w.itemA, group: s.w.waiting, amount: s.amount }, { id: 'b', name: s.long, group: s.w.waiting, amount: s.amount }, { id: 'c', name: s.w.itemB, group: s.w.done, amount: 0 }];
const columns = (s: Sample): Column<Line>[] => [
  { key: 'name', header: s.w.item, kind: 'primary', cell: (line) => line.name, sortValue: (line) => line.name },
  { key: 'status', header: s.w.status, kind: 'status', cell: (line) => <StatusPill variant="warn">{line.group}</StatusPill> },
  { key: 'amount', header: s.w.amount, kind: 'money', cell: () => s.money, sortValue: (line) => line.amount },
];
const rowKey = (line: Line) => line.id;
const rowMenu = (s: Sample) => [{ label: s.w.edit, onClick: s.noop }, { label: s.long, onClick: s.noop }, { label: s.w.send, onClick: s.noop, disabled: true }, { label: s.w.remove, onClick: s.noop, danger: true }];

export const tableParts: GalleryPart[] = [
  { id: 'templates/table/AutoPagedDataTable', states: [
    { state: 'long', draw: (s) => <AutoPagedDataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} pageKey="gallery-page" hasMore onLoadMore={s.noop} accessibleName={s.w.item} /> },
    { state: 'error', draw: (s) => <AutoPagedDataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} pageKey="gallery-page-error" hasMore onLoadMore={s.noop} loadMoreError={{ title: s.w.errorTitle, sub: s.w.errorText }} accessibleName={s.w.item} /> },
  ] },
  { id: 'templates/table/ColumnChooser', states: [
    { state: 'opens', draw: (s) => <Hold<ReadonlySet<string>> start={new Set(['b'])}>{(hidden, set) => <ColumnChooser listId="component-gallery" columns={[{ key: 'a', label: s.w.item }, { key: 'b', label: s.long }]} hiddenKeys={hidden} onChange={set} onReset={() => set(new Set())} />}</Hold> },
    { state: 'loading', draw: (s) => <ColumnChooser listId="component-gallery" columns={[]} hiddenKeys={new Set()} onChange={s.noop} pending compact /> },
  ] },
  { id: 'templates/table/DataTable', states: [
    { state: 'long', draw: (s) => <DataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} onActivate={s.noop} rowMenu={() => rowMenu(s)} defaultSort={{ key: 'name', dir: 'asc' }} accessibleName={s.w.item} totals={[{ key: 'total', label: s.w.total, values: { amount: s.money } }]} /> },
    { state: 'selected', draw: (s) => <Hold<ReadonlySet<string>> start={new Set(['a'])}>{(selectedIds, onChange) => <DataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} selection={{ selectedIds, onChange }} selectedKey="b" accessibleName={s.w.item} />}</Hold> },
    { state: 'group', draw: (s) => <DataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} groupBy={(line) => line.group} compactRows accessibleName={s.w.item} /> },
    { state: 'loading', draw: (s) => <DataTable rows={[]} columns={columns(s)} rowKey={rowKey} state="loading" accessibleName={s.w.item} /> },
    { state: 'empty', draw: (s) => <DataTable rows={[]} columns={columns(s)} rowKey={rowKey} state="empty" emptyTitle={s.w.emptyTitle} emptySub={s.w.emptyText} accessibleName={s.w.item} /> },
    { state: 'error', draw: (s) => <DataTable rows={[]} columns={columns(s)} rowKey={rowKey} state="error" errorTitle={s.w.errorTitle} errorSub={s.w.errorText} onRetry={s.noop} accessibleName={s.w.item} /> },
  ] },
  { id: 'templates/table/MenuReason', states: [{ state: 'long', draw: (s) => <Stack><MenuReason>{s.w.helpText}</MenuReason><MenuReason>{s.long}</MenuReason></Stack> }] },
  { id: 'templates/table/PaginationFooter', states: [
    { state: 'basic', draw: (s) => <Hold<number> start={2}>{(page, onPageChange) => <PaginationFooter pagination={{ page, pageSize: 25, onPageChange, onPageSizeChange: s.noop }} total={12345} shown={25} />}</Hold> },
    { state: 'disabled', draw: (s) => <PaginationFooter pagination={{ page: 1, pageSize: 25, onPageChange: s.noop, disabled: true }} total={12345} shown={25} /> },
    { state: 'long', draw: (s) => <Stack><PaginationFooter pagination={{ page: 1, pageSize: 25, onPageChange: s.noop }} total={12345} shown={25} note={s.long} /><WindowPaginationFooter page={1} pageSize={25} shown={25} hasMore onPageChange={s.noop} /></Stack> },
  ] },
  { id: 'templates/table/RowMenu', states: [{ state: 'opens', draw: (s) => <Row><RowMenu items={rowMenu(s)} ariaLabel={s.w.open} /><RowMenu items={rowMenu(s)} label={s.w.open} /></Row> }] },
  { id: 'templates/table/SettingsRecordList', states: [{ state: 'long', draw: (s) => <SettingsRecordList label={s.w.item} entries={lines(s).map((line) => ({ key: line.id, label: line.name, help: s.w.helpText, details: s.money }))} table={<DataTable rows={lines(s)} columns={columns(s)} rowKey={rowKey} accessibleName={s.w.item} />} /> }] },
  { id: 'templates/table/SettledText', states: [{ state: 'long', draw: (s) => <Hold<string> start={s.long}>{(value, onSettled) => <SettledText value={value} onSettled={onSettled}>{(typed, setTyped) => <TextField label={s.w.search} value={typed} onChange={setTyped} helper={value} />}</SettledText>}</Hold> }] },
  { id: 'templates/table/TableControls', states: [
    { state: 'basic', draw: (s) => <Stack><Toolbar><SearchMini aria-label={s.w.search} placeholder={s.w.search} /><Button variant="outline">{s.w.filters}</Button></Toolbar><Toolbar standalone flat>{s.w.itemA}</Toolbar></Stack> },
    { state: 'long', draw: (s) => <Toolbar><SearchMini aria-label={s.w.search} defaultValue={s.long} /></Toolbar> },
  ] },
  { id: 'templates/table/TableFrame', states: [{ state: 'long', draw: (s) => <Stack>
    <TableFrame clip><Table><StickyTableHeader surface="muted"><tr><th scope="col" className="px-3 py-2 text-left">{s.w.item}</th><th scope="col" className="px-3 py-2 text-right">{s.w.amount}</th></tr></StickyTableHeader>
      <TableBody>{lines(s).map((line) => <TableRow key={line.id}><StickyRowHeader>{line.name}</StickyRowHeader><TableCell className="text-right">{s.money}</TableCell></TableRow>)}</TableBody></Table></TableFrame>
    <TableFrame framed={false} inset topSeam>{s.w.itemA}</TableFrame>
  </Stack> }] },
];
