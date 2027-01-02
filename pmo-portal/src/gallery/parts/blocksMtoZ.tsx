import { Marked } from '@/src/components/blocks/Marked';
import { MenuOnDemand } from '@/src/components/blocks/MenuOnDemand';
import { MobileToolbarDisclosure } from '@/src/components/blocks/MobileToolbarDisclosure';
import { overlayBodyClassName, overlayFooterClassName, overlayHeaderClassName } from '@/src/components/blocks/OverlaySurface';
import { OwnerCell } from '@/src/components/blocks/OwnerCell';
import { PanelCard } from '@/src/components/blocks/PanelCard';
import { ProgressCell } from '@/src/components/blocks/ProgressCell';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { ReadState } from '@/src/components/blocks/ReadState';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { RecordActivity } from '@/src/components/blocks/RecordActivity';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { RecordNameCell } from '@/src/components/blocks/RecordNameCell';
import { RecordReference } from '@/src/components/blocks/RecordReference';
import { InsetSection, RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { ReturnedBanner } from '@/src/components/blocks/ReturnedBanner';
import { RowOpenControl } from '@/src/components/blocks/RowOpenControl';
import { SectionHeader } from '@/src/components/blocks/SectionHeader';
import { SelectableTile } from '@/src/components/blocks/SelectableTile';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SlideToConfirm } from '@/src/components/blocks/SlideToConfirm';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Badge, StatusDotProvider, StatusPill } from '@/src/components/blocks/StatusPill';
import { Switch } from '@/src/components/blocks/Switch';
import { SectionNavigation, Tabs } from '@/src/components/blocks/Tabs';
import { TimesheetGrid, type TimesheetDay } from '@/src/components/blocks/TimesheetGrid';
import { TextLink } from '@/src/components/blocks/TextLink';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { TwoLineCell } from '@/src/components/blocks/TwoLineCell';
import { VarianceCell } from '@/src/components/blocks/VarianceCell';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { Button } from '@/src/components/blocks/ActionButton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import type { GalleryPart, Sample } from '../galleryTypes';
import { Hold, Narrow, Row, Stack, TaxFields, ToastButtons } from '../helpers';

const TONES = ['neutral', 'positive', 'warning', 'danger', 'info', 'accent'] as const;
const PILLS = ['open', 'progress', 'won', 'lost', 'warn', 'overdue', 'neutral', 'draft', 'superseded', 'violet'] as const;

const read = (s: Sample, state: { data?: string[]; isPending?: boolean; isError?: boolean }) => (
  <ReadState query={{ data: state.data, isPending: state.isPending ?? false, isError: state.isError ?? false, refetch: s.noop }} isEmpty={(rows) => rows.length === 0} errorTitle={s.w.errorTitle} errorSub={s.w.errorText} empty={<RecordEmptyState title={s.w.emptyTitle} description={s.w.emptyText} />}>
    {(rows) => <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>}
  </ReadState>
);
const days = (s: Sample): TimesheetDay[] => s.w.days.split(' ').map((label, index) => ({ label, dateNum: String(8 + index), weekend: index > 4 }));
const timesheet = (s: Sample, long: boolean) => ({ id: long ? 'b' : 'a', project: long ? s.long : s.w.itemA, code: s.w.code, hours: [8, 7.5, 8, 0, 4, 0, 0] });
const viewOptions = (s: Sample, long: boolean) => [{ value: 'list', label: s.w.list, count: 12 }, { value: 'board', label: long ? s.long : s.w.board }];

export const blocksMtoZ: GalleryPart[] = [
  { id: 'blocks/Marked', states: [{ state: 'long', draw: (s) => <Marked parts={[{ text: `${s.w.itemA} `, hit: false }, { text: s.long, hit: true }]} /> }] },
  { id: 'blocks/MenuOnDemand', states: [{ state: 'opens', draw: (s) => <MenuOnDemand data-gallery-opens className="rounded-md border border-border px-3 py-2 text-control" menu={(trigger) => (
    <DropdownMenu><DropdownMenuTrigger ref={trigger} className="rounded-md border border-border px-3 py-2 text-control">{s.w.open}</DropdownMenuTrigger><DropdownMenuContent className="w-auto min-w-40"><DropdownMenuItem>{s.w.edit}</DropdownMenuItem><DropdownMenuItem>{s.long}</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
  )}>{s.w.open}</MenuOnDemand> }] },
  { id: 'blocks/MobileToolbarDisclosure', states: [
    { state: 'opens', draw: (s) => <Row><MobileToolbarDisclosure label={s.w.filters} icon="funnel">{s.long}</MobileToolbarDisclosure><MobileToolbarDisclosure label={s.w.filters} count={2} hideChevron>{s.w.helpText}</MobileToolbarDisclosure></Row> },
  ] },
  { id: 'blocks/OverlaySurface', states: [{ state: 'long', draw: (s) => <div className="overflow-hidden rounded-overlay border border-border bg-popover"><div className={overlayHeaderClassName}>{s.w.item}</div><div className={overlayBodyClassName}>{s.long}</div><div className={overlayFooterClassName}><Button>{s.w.save}</Button></div></div> }] },
  { id: 'blocks/OwnerCell', states: [
    { state: 'basic', draw: (s) => <Row><OwnerCell name={s.w.person} empty={s.w.none} /><OwnerCell name={s.w.person} detail={s.w.waiting} size="md" empty={s.w.none} /></Row> },
    { state: 'empty', draw: (s) => <OwnerCell name={null} empty={s.w.none} /> },
    { state: 'long', draw: (s) => <Narrow><OwnerCell name={s.long} detail={s.money} empty={s.w.none} /></Narrow> },
  ] },
  { id: 'blocks/PanelCard', states: [{ state: 'long', draw: (s) => <PanelCard>{s.long} {s.money}</PanelCard> }] },
  { id: 'blocks/ProgressCell', states: [
    { state: 'variants', draw: (s) => <Stack>{TONES.map((tone, index) => <ProgressCell key={tone} tone={tone} value={index * 20} label={s.w.done}>{index * 20}%</ProgressCell>)}</Stack> },
    { state: 'long', draw: (s) => <Narrow><ProgressCell value={140} tone="danger" label={s.long}>{s.money}</ProgressCell></Narrow> },
  ] },
  { id: 'blocks/ProjectNameLink', states: [
    { state: 'basic', draw: (s) => <Row><ProjectNameLink projectId="sample" name={s.w.itemA} legalName={s.w.company} /><ProjectNameLink projectId={null} name={null} /></Row> },
    { state: 'long', draw: (s) => <Narrow><ProjectNameLink projectId="sample" name={s.long} /></Narrow> },
  ] },
  { id: 'blocks/ReadState', states: [
    { state: 'loading', draw: (s) => read(s, { isPending: true }) },
    { state: 'empty', draw: (s) => read(s, { data: [] }) },
    { state: 'error', draw: (s) => read(s, { isError: true }) },
    { state: 'long', draw: (s) => read(s, { data: [s.w.itemA, s.long] }) },
  ] },
  { id: 'blocks/ReasonLine', states: [{ state: 'long', draw: (s) => <Stack><ReasonLine link={{ label: s.w.open, to: '/' }}>{s.w.helpText}</ReasonLine><ReasonLine onClose={s.noop}>{s.long}</ReasonLine></Stack> }] },
  { id: 'blocks/RecordActivity', states: [{ state: 'long', draw: (s) => <RecordActivity title={s.w.history} description={s.w.helpText} entityType="sample" entityId="sample">{() => <p>{s.long}</p>}</RecordActivity> }] },
  { id: 'blocks/RecordEmptyState', states: [
    { state: 'basic', draw: (s) => <RecordEmptyState title={s.w.emptyTitle} description={s.w.emptyText} action={<Button variant="outline">{s.w.add}</Button>} /> },
    { state: 'compact', draw: (s) => <RecordEmptyState line title={s.w.emptyTitle} description={s.w.emptyText} /> },
    { state: 'long', draw: (s) => <RecordEmptyState title={s.long} description={s.long} icon="doc" /> },
  ] },
  { id: 'blocks/RecordNameCell', states: [
    { state: 'basic', draw: (s) => <Stack><RecordNameCell name={s.w.itemA} code={s.w.code} /><RecordNameCell name={s.w.itemB} strong /></Stack> },
    { state: 'long', draw: (s) => <Narrow><RecordNameCell name={s.long} code={s.w.code} /></Narrow> },
  ] },
  { id: 'blocks/RecordReference', textless: true, states: [{ state: 'basic', draw: () => <RecordReference ids={['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002']} /> }] },
  { id: 'blocks/RecordSection', states: [
    { state: 'basic', draw: (s) => <RecordStack><RecordSection title={s.w.item} badge="3" subline={s.w.helpText} actions={<Button size="sm" variant="outline">{s.w.add}</Button>} footer={s.w.total}>{s.w.itemA}</RecordSection><RecordSection title={s.w.item} flush>{s.w.itemB}</RecordSection></RecordStack> },
    { state: 'variants', draw: (s) => <Stack>{(['default', 'panel', 'record', 'surface', 'plain'] as const).map((variant) => <InsetSection key={variant} variant={variant}>{s.w.itemA}</InsetSection>)}<InsetSection compact tinted>{s.w.itemB}</InsetSection></Stack> },
    { state: 'long', draw: (s) => <Narrow><RecordSection title={s.long}>{s.money}</RecordSection></Narrow> },
  ] },
  { id: 'blocks/ReturnedBanner', states: [
    { state: 'returned', draw: (s) => <ReturnedBanner record="timesheet" person={s.w.person} at="2026-06-10T03:00:00Z" reason={s.w.reason} action={{ label: s.w.edit, onClick: s.noop }} /> },
    { state: 'withdrawn', draw: (s) => <ReturnedBanner record="workOrder" dateOnly person={s.w.person} at="2026-06-10T03:00:00Z" reason={s.w.reason} /> },
    { state: 'empty', draw: () => <ReturnedBanner record="expense" /> },
    { state: 'long', draw: (s) => <ReturnedBanner record="imprest" person={s.w.person} reason={s.long} action={{ label: s.w.edit, onClick: s.noop, disabled: true }} /> },
  ] },
  { id: 'blocks/RowOpenControl', states: [
    { state: 'basic', draw: (s) => <Row><RowOpenControl label={s.w.open} onActivate={s.noop}>{s.w.itemA}</RowOpenControl><RowOpenControl href="/component-gallery" label={s.w.open} onActivate={s.noop}>{s.w.itemB}</RowOpenControl></Row> },
    { state: 'long', draw: (s) => <Narrow><RowOpenControl label={s.w.open} onActivate={s.noop}>{s.long}</RowOpenControl></Narrow> },
  ] },
  { id: 'blocks/SectionHeader', states: [{ state: 'long', draw: (s) => <Stack><SectionHeader title={s.w.item} action={<Button size="sm" variant="outline">{s.w.add}</Button>} /><SectionHeader title={s.long} /></Stack> }] },
  { id: 'blocks/SelectableTile', states: [
    { state: 'selected', draw: (s) => <Hold<string> start="a">{(value, set) => <Row><SelectableTile selected={value === 'a'} onClick={() => set('a')}>{s.w.itemA}</SelectableTile><SelectableTile selected={value === 'b'} onClick={() => set('b')}>{s.w.itemB}</SelectableTile><SelectableTile selected={false} disabled>{s.w.done}</SelectableTile></Row>}</Hold> },
    { state: 'long', draw: (s) => <SelectableTile selected fullWidth>{s.long}</SelectableTile> },
  ] },
  { id: 'blocks/SelectionActionBar', states: [{ state: 'long', draw: (s) => <SelectionActionBar label={s.w.select} summary={s.long}><Button size="sm">{s.w.approve}</Button></SelectionActionBar> }] },
  { id: 'blocks/SettingRow', states: [
    { state: 'basic', draw: (s) => <SettingRow label={s.w.name} help={s.w.helpText} required>{s.w.itemA}</SettingRow> },
    { state: 'long', draw: (s) => <SettingRow label={s.long} help={s.long}>{s.money}</SettingRow> },
  ] },
  { id: 'blocks/SettingsSection', states: [
    { state: 'basic', draw: (s) => <SettingsSection title={s.w.item} description={s.w.helpText} action={<Button>{s.w.save}</Button>}><SettingRow label={s.w.name}>{s.w.itemA}</SettingRow></SettingsSection> },
    { state: 'readOnly', draw: (s) => <SettingsReadOnlyNotice>{s.w.readOnly}</SettingsReadOnlyNotice> },
    { state: 'long', draw: (s) => <SettingsSection title={s.long} notice={<StatusNotice tone="warning">{s.w.late}</StatusNotice>}><SettingRow label={s.w.amount}>{s.money}</SettingRow></SettingsSection> },
  ] },
  { id: 'blocks/SlideToConfirm', states: [
    { state: 'basic', draw: (s) => <SlideToConfirm label={s.w.approve} onConfirm={s.noop} alternativeLabel={s.w.approve} onAlternative={s.noop} /> },
    { state: 'disabled', draw: (s) => <SlideToConfirm label={s.w.approve} onConfirm={s.noop} disabled disabledReason={s.w.waiting} /> },
    { state: 'loading', draw: (s) => <SlideToConfirm label={s.w.approve} onConfirm={s.noop} busy /> },
    { state: 'long', draw: (s) => <SlideToConfirm label={s.long} onConfirm={s.noop} /> },
  ] },
  { id: 'blocks/StatusBadge', states: [
    { state: 'variants', draw: (s) => <Row>{TONES.map((tone) => <StatusBadge key={tone} tone={tone}>{s.w.waiting}</StatusBadge>)}</Row> },
    { state: 'long', draw: (s) => <Narrow><StatusBadge tone="warning">{s.long}</StatusBadge></Narrow> },
  ] },
  { id: 'blocks/StatusNotice', states: [
    { state: 'variants', draw: (s) => <Stack>{(['plain', 'neutral', 'warning', 'error'] as const).map((tone) => <StatusNotice key={tone} tone={tone}>{s.w.waiting}</StatusNotice>)}</Stack> },
    { state: 'sizes', draw: (s) => <Stack>{(['tight', 'compact', 'inset', 'roomy'] as const).map((density) => <StatusNotice key={density} tone="neutral" density={density}>{s.w.waiting}</StatusNotice>)}<StatusNotice tone="warning" subtle layout="row"><span>{s.w.late}</span><span>{s.w.reason}</span></StatusNotice></Stack> },
    { state: 'long', draw: (s) => <StatusNotice tone="error">{s.long}</StatusNotice> },
  ] },
  { id: 'blocks/StatusPill', states: [
    { state: 'variants', draw: (s) => <Row>{PILLS.map((variant) => <StatusPill key={variant} variant={variant}>{s.w.waiting}</StatusPill>)}</Row> },
    { state: 'savedState', draw: () => <Row>{['Draft', 'Submitted', 'Approved', 'Rejected'].map((state) => <StatusPill key={state} record="timesheet" state={state} />)}</Row> },
    { state: 'badge', draw: (s) => <Row><StatusDotProvider><StatusPill variant="won">{s.w.done}</StatusPill></StatusDotProvider><Badge>3</Badge><Badge active>3</Badge><Badge attention>3</Badge></Row> },
    { state: 'long', draw: (s) => <Narrow><StatusPill variant="warn" wrap>{s.long}</StatusPill></Narrow> },
  ] },
  { id: 'blocks/Switch', textless: true, states: [
    { state: 'basic', draw: (s) => <Hold<boolean> start={false}>{(on, set) => <Switch checked={on} onChange={set} label={s.w.select} />}</Hold> },
    { state: 'selected', draw: (s) => <Hold<boolean> start>{(on, set) => <Switch checked={on} onChange={set} label={s.w.select} />}</Hold> },
    { state: 'disabled', draw: (s) => <Row><Switch checked={false} disabled onChange={s.noop} label={s.w.select} /><Switch checked disabled onChange={s.noop} label={s.w.select} /></Row> },
  ] },
  { id: 'blocks/Tabs', states: [
    { state: 'variants', draw: (s) => <Stack>{(['line', 'pill'] as const).map((variant) => <Hold<string> key={variant} start="list">{(value, set) => <Tabs kind="view" controlsPanel={false} variant={variant} ariaLabel={s.w.view} idBase={`gallery-tabs-${variant}`} items={[{ value: 'list', label: s.w.list, count: 12 }, { value: 'board', label: s.w.board, icon: 'cols' }]} value={value} onChange={set} />}</Hold>)}</Stack> },
    { state: 'navigation', draw: (s) => <SectionNavigation ariaLabel={s.w.view} items={[{ to: '/component-gallery', label: s.w.list, active: true, count: 3 }, { to: '/login', label: s.w.board }]} /> },
    { state: 'long', draw: (s) => <Narrow><Hold<string> start="b">{(value, set) => <Tabs kind="view" controlsPanel={false} ariaLabel={s.w.view} idBase="gallery-tabs-long" items={[{ value: 'a', label: s.w.itemA }, { value: 'b', label: s.long, count: 1234 }]} value={value} onChange={set} />}</Hold></Narrow> },
  ] },
  { id: 'blocks/TaxRateFields', states: [
    { state: 'empty', draw: (s) => <TaxFields s={s} rate="" /> },
    { state: 'long', draw: (s) => <TaxFields s={s} rate="11" /> },
  ] },
  { id: 'blocks/TimesheetGrid', states: [
    { state: 'readOnly', draw: (s) => <TimesheetGrid days={days(s)} rows={[timesheet(s, false), timesheet(s, true)]} /> },
    { state: 'editing', draw: (s) => <Hold<Record<string, string[]>> start={{ a: ['8', '7.5', '25', '', '4', '', ''] }}>{(hours, set) => <TimesheetGrid editable days={days(s)} rows={[timesheet(s, false)]} rawHours={hours} invalidCells={new Set(['a:2'])} notes={{ a: s.w.note }}
      onCellChange={(id, day, raw) => set({ ...hours, [id]: hours[id].map((old, index) => (index === day ? raw : old)) })} onNoteChange={s.noop} onDeleteRow={s.noop} onAddRow={s.noop} addRowLabel={s.w.add} />}</Hold> },
    { state: 'empty', draw: (s) => <TimesheetGrid days={days(s)} rows={[]} emptyContent={s.w.emptyTitle} /> },
  ] },
  { id: 'blocks/Toast', states: [{ state: 'opens', draw: (s) => <ToastButtons s={s} /> }] },
  { id: 'blocks/Tooltip', states: [{ state: 'opens', draw: (s) => <Tooltip content={s.long} title={s.w.help}><Button variant="outline" data-gallery-hover>{s.w.hover}</Button></Tooltip> }] },
  { id: 'blocks/TextLink', states: [
    { state: 'variants', draw: (s) => <Stack><span><TextLink to="/">{s.w.open}</TextLink></span><span><TextLink onClick={s.noop}>{s.w.view}</TextLink></span></Stack> },
    { state: 'long', draw: (s) => <Narrow><TextLink to="/">{s.long}</TextLink></Narrow> },
  ] },
  { id: 'blocks/TwoLineCell', states: [
    { state: 'basic', draw: (s) => <TwoLineCell title={s.w.itemA} subtitle={s.w.code} /> },
    { state: 'long', draw: (s) => <Narrow><Stack><TwoLineCell title={s.long} subtitle={s.money} /><TwoLineCell title={s.long} titleLines={2} /></Stack></Narrow> },
  ] },
  { id: 'blocks/VarianceCell', states: [
    { state: 'variants', draw: (s) => <Stack><VarianceCell value={1}>+12</VarianceCell><VarianceCell value={0}>0</VarianceCell><VarianceCell value={-1}>-12</VarianceCell><VarianceCell value={null}>{s.w.none}</VarianceCell></Stack> },
    { state: 'long', draw: (s) => <Narrow><VarianceCell value={-s.amount} title={s.long}>{s.money}</VarianceCell></Narrow> },
  ] },
  { id: 'blocks/ViewToggle', states: [
    { state: 'variants', draw: (s) => <Stack>{(['segmented', 'framed', 'line'] as const).map((variant) => <Hold<string> key={variant} start="list">{(value, set) => <ViewToggle variant={variant} semantics="toggle" ariaLabel={s.w.view} options={viewOptions(s, false)} value={value} onChange={set} />}</Hold>)}</Stack> },
    { state: 'long', draw: (s) => <Narrow><Hold<string> start="board">{(value, set) => <ViewToggle wrap variant="segmented" semantics="toggle" ariaLabel={s.w.view} options={viewOptions(s, true)} value={value} onChange={set} />}</Hold></Narrow> },
  ] },
  { id: 'blocks/WhenNearViewport', states: [{ state: 'long', draw: (s) => <WhenNearViewport minHeight={40}>{s.long}</WhenNearViewport> }] },
];
