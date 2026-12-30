import { Button } from '@/src/components/blocks/ActionButton';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { FigureHiddenLine } from '@/src/components/blocks/figures/FigureScope';
import { KPITile } from '@/src/components/blocks/figures/KPITile';
import { Icon } from '@/src/components/blocks/Icon';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { DashboardPage, DashboardPair } from '@/src/components/templates/DashboardPage';
import { Drawer, DrawerSection, DrawerTotals } from '@/src/components/templates/Drawer';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FigureDetailsGrid } from '@/src/components/templates/FigureDetailsGrid';
import { FormLine, FormLineFigure, FormLines } from '@/src/components/templates/FormLines';
import { CardGrid, ListBody } from '@/src/components/templates/ListBody';
import { FigureBandPanel, ListFigureBand, ListFigureBandComposition } from '@/src/components/templates/ListFigureBand';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListPageSummary } from '@/src/components/templates/ListPageSummary';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { MobileActionStrip } from '@/src/components/templates/MobileActionStrip';
import { MobileDecisionBar } from '@/src/components/templates/MobileDecisionBar';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { RecordActionZone } from '@/src/components/templates/RecordActionZone';
import { RecordHeader, RecordHeaderIcon } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import { RecordPageState } from '@/src/components/templates/RecordPageState';
import { RecordSectionPicker } from '@/src/components/templates/RecordSectionPicker';
import { RecordShell, RecordShellSkeleton } from '@/src/components/templates/RecordShell';
import { SettingsContentFrame } from '@/src/components/templates/SettingsContentFrame';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { ToolbarPanel, ToolbarRow } from '@/src/components/templates/ToolbarRow';
import type { GalleryPart, Sample } from '../galleryTypes';
import { Hold, Opens, Row, SheetLinesSample, Stack, Window } from '../helpers';

const tabItems = (s: Sample) => [{ value: 'a', label: s.w.itemA, count: 3 }, { value: 'b', label: s.w.itemB }, { value: 'c', label: s.long }];
const menuItems = (s: Sample) => [{ key: 'edit', label: s.w.edit, onSelect: s.noop }, { key: 'long', label: s.long, onSelect: s.noop }, { key: 'send', label: s.w.send, onSelect: s.noop, disabled: true }, { key: 'remove', label: s.w.remove, onSelect: s.noop, danger: true }];
const header = (s: Sample, variant: 'page' | 'drawer' = 'page') => (
  <RecordHeader variant={variant} headingLevel={2} name={s.w.itemA} recordNumber={s.w.code} status={<StatusPill variant="warn">{s.w.waiting}</StatusPill>} meta={s.w.company}
    icon={<RecordHeaderIcon><Icon name="folder" /></RecordHeaderIcon>} primaryAction={<Button>{s.w.approve}</Button>} menuItems={menuItems(s)} menuLabel={s.w.open} stats={[{ label: s.w.plan, value: s.money, figure: true }, { label: s.w.actual, value: s.money, figure: true, caption: s.w.late }]} />
);
const formModal = (s: Sample, more: { loading?: boolean; dirty?: boolean; disabledReason?: string; submitDisabled?: boolean; submitError?: { headline: string; detail?: string }; errorSummary?: { fieldId: string; message: string }[] } = {}) => (
  <Opens s={s}>{(open, close) => <EntityFormModal open={open} title={s.w.item} subtitle={s.long} submitLabel={s.w.save} onClose={close} onSubmit={(event) => { event.preventDefault(); close(); }} {...more}><p>{s.money}</p></EntityFormModal>}</Opens>
);
const decisions = (s: Sample) => [{ key: 'back', label: s.w.sendBack, onSelect: s.noop, variant: 'outline' as const }, { key: 'approve', label: s.w.approve, onSelect: s.noop }];

export const templateParts: GalleryPart[] = [
  { id: 'templates/CreateShell', states: [{ state: 'long', draw: (s) => <CreateShell backLabel={s.w.item} onBack={s.noop}><Card><CardPad>{s.long}</CardPad></Card></CreateShell> }] },
  { id: 'templates/DashboardPage', states: [{ state: 'long', draw: (s) => (
    <DashboardPage header={<PageHeader headingLevel={2} title={s.w.item} />} figuresLabel={s.w.total} main={<Card><CardPad>{s.long}</CardPad></Card>} aside={<Card><CardPad>{s.w.note}</CardPad></Card>}
      tiles={[<KPITile key="a" tone="blue" label={s.w.plan} value={s.money} />, <KPITile key="b" tone="green" label={s.w.actual} value={s.money} />, <KPITile key="c" tone="red" label={s.w.late} value="3" />]}>
      <DashboardPair><Card><CardPad>{s.w.itemA}</CardPad></Card><Card><CardPad>{s.w.itemB}</CardPad></Card></DashboardPair>
    </DashboardPage>
  ) }] },
  { id: 'templates/Drawer', states: [
    { state: 'opens', draw: (s) => <Opens s={s}>{(open, close) => <Drawer open={open} title={s.w.itemA} subtitle={s.w.code} status={<StatusPill variant="warn">{s.w.waiting}</StatusPill>} onClose={close} footer={<Button onClick={close}>{s.w.save}</Button>}><DrawerSection title={s.w.item}>{s.long}</DrawerSection><DrawerTotals rows={[{ label: s.w.plan, value: s.money }, { label: s.w.total, value: s.money, strong: true }]} /></Drawer>}</Opens> },
    { state: 'large', draw: (s) => <Opens s={s}>{(open, close) => <Drawer open={open} width="lg" sheetOnPhone title={s.long} onClose={close}>{s.money}</Drawer>}</Opens> },
  ] },
  { id: 'templates/EntityFormModal', states: [
    { state: 'opens', draw: (s) => formModal(s, { dirty: true }) },
    { state: 'loading', draw: (s) => formModal(s, { loading: true }) },
    { state: 'disabled', draw: (s) => formModal(s, { submitDisabled: true, disabledReason: s.w.reason }) },
    { state: 'error', draw: (s) => formModal(s, { submitError: { headline: s.w.errorTitle, detail: s.w.errorText }, errorSummary: [{ fieldId: 'gallery-none', message: s.w.errorText }] }) },
  ] },
  { id: 'templates/FigureDetailsGrid', states: [{ state: 'long', draw: (s) => <Stack>{(['receipt', 'cascade'] as const).map((variant) => <FigureDetailsGrid key={variant} variant={variant}><div><dt>{s.w.total}</dt><dd>{s.money}</dd></div><div><dt>{s.w.note}</dt><dd>{s.long}</dd></div></FigureDetailsGrid>)}</Stack> }] },
  { id: 'templates/FormLines', states: [
    { state: 'long', draw: (s) => <FormLines columns="minmax(0,1fr) 12rem" heads={[{ label: s.w.item }, { label: s.w.amount, numeric: true }]}><FormLine><span className="min-w-0">{s.long}</span><FormLineFigure label={s.w.amount}>{s.money}</FormLineFigure></FormLine></FormLines> },
    { state: 'sheet', draw: (s) => <SheetLinesSample s={s} /> },
  ] },
  { id: 'templates/ListBody', states: [{ state: 'long', draw: (s) => <ListBody notes={s.w.note} footnote={s.w.helpText}><CardGrid><Card><CardPad>{s.long}</CardPad></Card><Card><CardPad>{s.money}</CardPad></Card></CardGrid></ListBody> }] },
  { id: 'templates/ListFigureBand', states: [
    { state: 'selected', draw: (s) => <Hold<string> start="a">{(value, set) => <FigureBandPanel><ListFigureBand items={[{ key: 'a', label: s.w.waiting, value: '12', active: value === 'a', onClick: () => set('a') }, { key: 'b', label: s.w.late, value: '3', active: value === 'b', onClick: () => set('b') }]} /></FigureBandPanel>}</Hold> },
    { state: 'error', draw: (s) => <ListFigureBand framed items={[{ key: 'a', label: s.w.total, value: null, error: true, onRetry: s.noop }, { key: 'b', label: s.w.actual, value: null, loading: true }]} /> },
    { state: 'long', draw: (s) => <ListFigureBandComposition><ListFigureBand framed phoneRows items={[{ key: 'a', label: s.long, value: s.money, sub: s.long }, { key: 'b', label: s.w.plan, value: s.money }]} /></ListFigureBandComposition> },
  ] },
  { id: 'templates/ListPage', states: [
    { state: 'long', draw: (s) => <Hold<string> start="list">{(view, setView) => <Hold<string> start="">{(query, setQuery) => (
      <ListPage headingLevel={2} title={s.w.item} description={s.long} count={2} primaryAction={<Button>{s.w.add}</Button>} searchConfig={{ value: query, onChange: setQuery, ariaLabel: s.w.search, placeholder: s.w.search }}
        layouts={{ options: [{ value: 'list', label: s.w.list }, { value: 'board', label: s.w.board }], value: view, onChange: setView, ariaLabel: s.w.view }} showing={{ shown: 2, total: 9 }}>
        <p className="p-4">{s.long} {s.money}</p>
      </ListPage>
    )}</Hold>}</Hold> },
    { state: 'compact', draw: (s) => <ListPage embedded headingLevel={2} title={s.w.item}><p className="p-4">{s.w.emptyTitle}</p></ListPage> },
  ] },
  { id: 'templates/ListPageSummary', states: [
    { state: 'long', draw: (s) => <ListPageSummary summary={{ exceptions: [{ key: 'late', label: s.w.late, value: s.money, tone: 'destructive', onClick: s.noop }, { key: 'waiting', label: s.w.waiting, value: '3', tone: 'warning', active: true, onClick: s.noop }] }} /> },
    { state: 'variants', draw: (s) => <Stack><ListPageSummary summary={{ tiles: [{ label: s.w.plan, value: s.money }, { label: s.w.actual, value: s.money }], tilesLabel: s.w.total }} /><ListPageSummary summary={{ figures: [{ label: s.w.plan, value: s.money }, { label: s.w.done, value: '45%' }] }} /></Stack> },
    { state: 'loading', draw: (s) => <ListPageSummary summary={{ pending: true, figures: [{ label: s.w.plan, value: null }] }} /> },
  ] },
  { id: 'templates/MobileActionBar', states: [{ state: 'phoneOnly', draw: (s) => <Stack><Window><MobileActionBar dock="phone"><Button>{s.long}</Button></MobileActionBar></Window><MobileActionBar dock="card"><Button>{s.w.save}</Button></MobileActionBar></Stack> }] },
  { id: 'templates/MobileActionStrip', states: [
    { state: 'phoneOnly', draw: (s) => <Window><MobileActionStrip total={37.5} canSave canSubmit submitLabel={s.w.send} statusText={s.w.saved} onSave={s.noop} onSubmit={s.noop} /></Window> },
    { state: 'long', draw: (s) => <Window><MobileActionStrip total={0} canSave={false} canSubmit={false} showSubmitHint reason={s.long} saveFailed onSave={s.noop} onSubmit={s.noop} /></Window> },
  ] },
  { id: 'templates/MobileDecisionBar', textless: true, states: [{ state: 'phoneOnly', draw: (s) => <Window><MobileDecisionBar label={s.w.approve} context={s.money} actions={decisions(s)} /></Window> }] },
  { id: 'templates/PageHeader', states: [
    { state: 'basic', draw: (s) => <PageHeader headingLevel={2} title={s.w.item} count={12} help={s.w.helpText} helpSubject={s.w.item} action={<Button>{s.w.add}</Button>} subtitleLine={s.w.company} framed /> },
    { state: 'long', draw: (s) => <PageHeader headingLevel={2} title={s.long} countAsLine count={12} action={<Button>{s.w.add}</Button>} /> },
  ] },
  { id: 'templates/RecordActionZone', states: [{ state: 'long', draw: (s) => <RecordActionZone sticky={false} aria-label={s.w.approve}><p>{s.long}</p><Button>{s.w.approve}</Button></RecordActionZone> }] },
  { id: 'templates/RecordHeader', states: [
    { state: 'basic', draw: (s) => header(s) },
    { state: 'compact', draw: (s) => header(s, 'drawer') },
    { state: 'loading', draw: (s) => <RecordHeader headingLevel={2} name={s.w.itemA} status={null} showAllStats hiddenFix={<FigureHiddenLine />} stats={[{ label: s.w.plan, value: null, state: 'loading' }, { label: s.w.actual, value: null, state: 'failed', onRetry: s.noop }, { label: s.w.difference, value: null, state: 'unknown' }]} /> },
    { state: 'long', draw: (s) => <RecordHeader headingLevel={2} name={s.long} recordNumber={s.w.code} status={<StatusPill variant="overdue">{s.w.late}</StatusPill>} meta={s.long} stats={[{ label: s.long, value: s.money, figure: true }]} /> },
  ] },
  { id: 'templates/RecordHolderLine', states: [
    { state: 'basic', draw: (s) => <RecordHolderLine holder={s.w.person} role={s.w.approve} next={s.w.next} onHistory={s.noop} /> },
    { state: 'empty', draw: (s) => <RecordHolderLine noHolder next={s.w.done} /> },
    { state: 'loading', draw: () => <RecordHolderLine state="loading" /> },
    { state: 'error', draw: (s) => <RecordHolderLine state="failed" onRetry={s.noop} /> },
    { state: 'long', draw: (s) => <RecordHolderLine holder={s.w.person} next={s.long} whoCanAct={s.long} /> },
  ] },
  { id: 'templates/RecordMenu', states: [{ state: 'opens', draw: (s) => <Row><RecordMenu items={menuItems(s)} ariaLabel={s.w.open} /><RecordMenu items={menuItems(s)} ariaLabel={s.w.view} label={s.w.view} side="top" /></Row> }] },
  { id: 'templates/RecordPageState', states: [
    { state: 'loading', draw: (s) => <RecordPageState read={{ isPending: true, isError: false, refetch: s.noop }} backLabel={s.w.item} onBack={s.noop} error={{ title: s.long }} /> },
    { state: 'error', draw: (s) => <RecordPageState read={{ isPending: false, isError: true, refetch: s.noop }} backLabel={s.w.item} onBack={s.noop} error={{ title: s.long, sub: s.long }} /> },
    { state: 'empty', draw: (s) => <RecordPageState read={{ isPending: false, isError: false, refetch: s.noop }} backLabel={s.w.item} onBack={s.noop} error={{ title: s.long }} notFound={{ icon: 'folder', title: s.w.emptyTitle, sub: s.long }} /> },
  ] },
  { id: 'templates/RecordSectionPicker', states: [{ state: 'opens', draw: (s) => <Hold<string> start="c">{(value, set) => <RecordSectionPicker items={tabItems(s)} value={value} onChange={set} title={s.w.item} position={(index, total) => `${index} / ${total}`} />}</Hold> }] },
  { id: 'templates/RecordShell', states: [
    { state: 'long', draw: (s) => <Hold<string> start="a">{(value, set) => <RecordShell trail={[{ label: s.w.item, href: '/component-gallery' }, { label: s.w.itemA }]} header={(variant) => header(s, variant)} items={tabItems(s)} value={value} onChange={set} ariaLabel={s.w.view} idBase="gallery-record" sidePanel={<Card><CardPad>{s.w.note}</CardPad></Card>}><Card><CardPad>{s.long}</CardPad></Card></RecordShell>}</Hold> },
    { state: 'panel', draw: (s) => <Opens s={s}>{(open, close) => (open ? <RecordShell variant="panel" trail={[{ label: s.w.item }]} header={(variant) => header(s, variant)} panel={{ title: s.w.itemA, openFullPageHref: '/component-gallery', onOpenFullPage: close, onBack: close }}>{s.long}</RecordShell> : null)}</Opens> },
    { state: 'loading', draw: () => <RecordShellSkeleton facts={3} /> },
  ] },
  { id: 'templates/SettingsContentFrame', states: [{ state: 'long', draw: (s) => <Stack><SettingsContentFrame>{s.w.itemA}</SettingsContentFrame><SettingsContentFrame framed>{s.long}</SettingsContentFrame><SettingsContentFrame framed="flush">{s.money}</SettingsContentFrame></Stack> }] },
  { id: 'templates/SettingsPage', states: [{ state: 'long', draw: (s) => <SettingsPage title={s.w.item} navLabel={s.w.view} action={<Button>{s.w.save}</Button>} readOnlyNotice={s.w.readOnly}><SettingsSection id="gallery-one" title={s.w.itemA}><SettingRow label={s.w.name}>{s.long}</SettingRow></SettingsSection><SettingsSection id="gallery-two" title={s.w.itemB}><SettingRow label={s.w.amount}>{s.money}</SettingRow></SettingsSection></SettingsPage> }] },
  { id: 'templates/ToolbarRow', states: [{ state: 'long', draw: (s) => <Stack>{(['filters', 'tabs'] as const).map((variant) => <ToolbarPanel key={variant}><ToolbarRow variant={variant}><Button variant="outline">{s.w.filters}</Button><span>{s.long}</span></ToolbarRow></ToolbarPanel>)}</Stack> }] },
];
