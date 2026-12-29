import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ActiveContextFilter } from '@/src/components/blocks/ActiveContextFilter';
import { ActivityPanel } from '@/src/components/blocks/ActivityPanel';
import { ActivityTimeline, ActivityTimelineItem } from '@/src/components/blocks/ActivityTimeline';
import { ApprovalRow } from '@/src/components/blocks/ApprovalRow';
import { AttentionRow, QueueSummary } from '@/src/components/blocks/AttentionRow';
import { Avatar } from '@/src/components/blocks/Avatar';
import { BreakdownTable } from '@/src/components/blocks/BreakdownTable';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ComingSoonAction } from '@/src/components/blocks/ComingSoonAction';
import { CompanyNameLink } from '@/src/components/blocks/CompanyNameLink';
import { ContactNameLink } from '@/src/components/blocks/ContactNameLink';
import { Crossfade } from '@/src/components/blocks/Crossfade';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import { DecisionNotice, DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import { DecisionOutcomeBanner } from '@/src/components/blocks/DecisionOutcomeBanner';
import { DisclosurePanel, DisclosurePicker } from '@/src/components/blocks/DisclosurePanel';
import { EntityNameLink } from '@/src/components/blocks/EntityNameLink';
import { ErrBanner } from '@/src/components/blocks/ErrBanner';
import { ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { FigureCard } from '@/src/components/blocks/FigureCard';
import { FileInput } from '@/src/components/blocks/FileInput';
import { FilterBar } from '@/src/components/blocks/FilterBar';
import { FramedList, FramedListItem, LinkedListTile, RemovableListItem } from '@/src/components/blocks/FramedList';
import { Funnel } from '@/src/components/blocks/Funnel';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { ApprovalChainStrip } from '@/src/components/blocks/ApprovalChainStrip';
import { DecisionPopover } from '@/src/components/blocks/DecisionPopover';
import { GroupHeader } from '@/src/components/blocks/GroupHeader';
import { GroupLabel } from '@/src/components/blocks/GroupLabel';
import { HelpPopover, TextHelp } from '@/src/components/blocks/HelpPopover';
import { Icon } from '@/src/components/blocks/Icon';
import { ICON_NAMES } from '@/src/components/blocks/Icon/iconPaths';
import { IndividualDecisionNotice } from '@/src/components/blocks/IndividualDecisionNotice';
import { EvidenceFrame, InlinePreviewPanel } from '@/src/components/blocks/InlinePreviewPanel';
import { Kanban, KanbanCard, KanbanColumn } from '@/src/components/blocks/Kanban';
import { KanbanStageIndicator } from '@/src/components/blocks/KanbanStageIndicator';
import { LateText } from '@/src/components/blocks/LateText';
import { LifecycleStepCard, LifecycleStepper, type LifecycleStep } from '@/src/components/blocks/LifecycleStepper';
import { InlineEmptyState, ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import type { ApprovalChain } from '@/src/lib/approvals/approvalChain';
import type { GalleryPart, Sample } from '../galleryTypes';
import { DecisionOutcomes, Hold, Narrow, OpensOn, Row, SharedDecisionBar, Stack } from '../helpers';

const columnLabels = (s: Sample) => ({ plan: s.w.plan, actual: s.w.actual, difference: s.w.difference, quantity: s.w.quantity, status: s.w.status });
const chainOf = (s: Sample, finished: boolean): ApprovalChain => ({
  finished, startedAt: '2026-11-02', waitingSince: finished ? null : '2026-11-02',
  steps: [
    { key: 'a', title: s.w.person, person: s.w.person, sub: s.w.itemA, state: 'approved', at: '2026-11-03', note: s.long },
    { key: 'b', title: s.w.group, person: null, sub: s.w.itemB, state: finished ? 'approved' : 'returned', at: '2026-11-04', note: s.w.note },
    { key: 'c', title: s.long, person: null, sub: s.w.itemB, state: finished ? 'approved' : 'later', at: finished ? '2026-11-05' : null, note: null },
  ],
});
const steps = (s: Sample): LifecycleStep[] => [
  { label: s.w.draft, state: 'done' }, { label: s.w.waiting, state: 'skipped' }, { label: s.w.approve, state: 'current', ref: s.w.code }, { label: s.w.done, state: 'upcoming' },
];
const stages = (s: Sample) => [
  { name: s.w.itemA, value: s.money, prob: '25%', barPct: 100 }, { name: s.w.itemB, value: s.money, prob: '50%', barPct: 60 }, { name: s.long, value: s.money, prob: '90%', barPct: 20 },
];
const filterBar = (s: Sample, values: Record<string, string>, set: (next: Record<string, string>) => void) => (
  <FilterBar searchKey="q" searchLabel={s.w.search} searchPlaceholder={s.w.search} values={values} shown={2} total={9}
    filters={[{ key: 'item', label: s.w.item, kind: 'select', options: [{ value: 'a', label: s.w.itemA }, { value: 'c', label: s.long }] }, { key: 'state', label: s.w.status, kind: 'segment', options: [{ value: 'open', label: s.w.waiting }, { value: 'done', label: s.w.done }] }]}
    onChange={(key, value) => set({ ...values, [key]: value })} onClear={() => set({})} />
);

export const blocksAtoL: GalleryPart[] = [
  { id: 'blocks/AccessDenied', states: [
    { state: 'noAccess', draw: (s) => <AccessDenied title={s.w.item} sub={s.long} backTo="/component-gallery" backLabel={s.w.back} /> },
    { state: 'notFound', draw: () => <AccessDenied variant="notFound" /> },
  ] },
  { id: 'blocks/ActiveContextFilter', states: [
    { state: 'basic', draw: (s) => <ActiveContextFilter label={s.w.item} value={s.w.itemA} clearLabel={s.w.clear} onClear={s.noop} /> },
    { state: 'long', draw: (s) => <ActiveContextFilter label={s.w.item} value={s.long} clearLabel={s.w.clear} onClear={s.noop} /> },
  ] },
  { id: 'blocks/ActivityPanel', states: [
    { state: 'long', draw: (s) => <ActivityPanel title={s.w.history} description={s.w.helpText} countLabel="2" actions={<Button size="sm" variant="ghost">{s.w.view}</Button>} footer={s.w.note}><p className="text-control">{s.long}</p><p className="text-control">{s.money}</p></ActivityPanel> },
  ] },
  { id: 'blocks/ActivityTimeline', states: [
    { state: 'variants', draw: (s) => <ActivityTimeline>{(['neutral', 'success', 'warning', 'info', 'violet'] as const).map((tone) => <ActivityTimelineItem key={tone} tone={tone} icon={<Icon name="cal" />}><p className="text-control">{tone === 'violet' ? s.long : s.w.itemA}</p></ActivityTimelineItem>)}</ActivityTimeline> },
  ] },
  { id: 'blocks/ApprovalChainStrip', states: [
    { state: 'basic', draw: (s) => <ApprovalChainStrip chain={chainOf(s, false)} /> },
    { state: 'variants', draw: (s) => <ApprovalChainStrip chain={chainOf(s, true)} /> },
    { state: 'loading', draw: () => <ApprovalChainStrip chain={null} state="loading" /> },
    { state: 'error', draw: (s) => <ApprovalChainStrip chain={null} state="error" onRetry={s.noop} /> },
  ] },
  { id: 'blocks/ApprovalRow', states: [
    { state: 'basic', draw: (s) => <ApprovalRow name={s.w.person} week={s.w.week} hours={37.5} status={s.w.waiting}><Button size="sm">{s.w.approve}</Button></ApprovalRow> },
    { state: 'long', draw: (s) => <ApprovalRow name={s.long} identityLayout="request" subtitle={`${s.w.code} · ${s.money}`} status={s.w.waiting} onActivate={s.noop}><Button size="sm" variant="outline">{s.w.sendBack}</Button><Button size="sm">{s.w.approve}</Button></ApprovalRow> },
  ] },
  { id: 'blocks/AttentionRow', states: [
    { state: 'variants', draw: (s) => <Stack><AttentionRow><span>{s.w.itemA}</span><span>{s.money}</span></AttentionRow><AttentionRow layout="inline" justify="start"><span>{s.w.itemB}</span><span>{s.w.late}</span></AttentionRow></Stack> },
    { state: 'summary', draw: (s) => <Stack><QueueSummary tone="waiting">{s.w.waiting}</QueueSummary><QueueSummary tone="empty" layout="inline">{s.w.emptyTitle}</QueueSummary></Stack> },
    { state: 'long', draw: (s) => <AttentionRow><span className="min-w-0">{s.long}</span><span>{s.money}</span></AttentionRow> },
  ] },
  { id: 'blocks/Avatar', textless: true, states: [
    { state: 'sizes', draw: (s) => <Row>{(['xs', 'sm', 'md', 'lg'] as const).map((size) => <Avatar key={size} size={size} name={s.w.person} />)}</Row> },
    { state: 'empty', draw: () => <Avatar name={null} size="lg" /> },
  ] },
  { id: 'blocks/BreakdownTable', states: [
    { state: 'long', draw: (s) => <Hold<boolean> start>{(open, set) => <BreakdownTable caption={s.w.item} firstColumn={s.w.item} columnLabels={columnLabels(s)} columns={['plan', 'actual', 'status']} tableId="gallery-breakdown" rows={[
      { key: 'group', label: s.w.group, expandable: true, expanded: open, onToggle: () => set(!open), cells: { plan: s.money, actual: s.money, status: s.w.waiting } },
      ...(open ? [{ key: 'line', depth: 1 as const, label: s.long, meta: s.w.code, danger: true, cells: { plan: s.money, actual: s.money, status: s.w.late } }] : []),
      { key: 'total', label: s.w.total, total: true, cells: { plan: s.money, actual: s.money } },
    ]} />}</Hold> },
  ] },
  { id: 'blocks/Card', states: [
    { state: 'variants', draw: (s) => <Stack><Card><CardHead subline={s.w.helpText} actions={<Button size="sm" variant="outline">{s.w.edit}</Button>}>{s.w.item}</CardHead><CardPad>{s.w.itemA}</CardPad></Card><Card interactive><CardPad>{s.w.itemB}</CardPad></Card><Card variant="bare"><CardPad flush>{s.w.note}</CardPad></Card></Stack> },
    { state: 'long', draw: (s) => <Narrow><Card><CardHead>{s.long}</CardHead><CardPad>{s.money}</CardPad></Card></Narrow> },
  ] },
  { id: 'blocks/Checkbox', states: [
    { state: 'basic', draw: (s) => <Hold<boolean> start={false}>{(on, set) => <Checkbox checked={on} onChange={set} label={s.w.select}>{s.w.select}</Checkbox>}</Hold> },
    { state: 'selected', draw: (s) => <Row><Checkbox checked onChange={s.noop} label={s.w.select} /><Checkbox checked="mixed" onChange={s.noop} label={s.w.select} /></Row> },
    { state: 'disabled', draw: (s) => <Row><Checkbox checked={false} disabled onChange={s.noop} label={s.w.select} /><Checkbox checked disabled onChange={s.noop} label={s.w.select} /></Row> },
    { state: 'long', draw: (s) => <Hold<boolean> start>{(on, set) => <Checkbox checked={on} onChange={set} label={s.long}>{s.long}</Checkbox>}</Hold> },
  ] },
  { id: 'blocks/ComingSoonAction', states: [{ state: 'long', draw: (s) => <Row><ComingSoonAction label={s.w.soon}>{s.w.send}</ComingSoonAction><ComingSoonAction size="sm" label={s.w.soon}>{s.long}</ComingSoonAction></Row> }] },
  { id: 'blocks/CompanyNameLink', states: [
    { state: 'basic', draw: (s) => <CompanyNameLink companyId="sample" name={s.w.company} /> },
    { state: 'empty', draw: (s) => <Row><CompanyNameLink companyId={null} name={s.w.company} /><CompanyNameLink companyId={null} name={null} /></Row> },
    { state: 'long', draw: (s) => <Narrow><CompanyNameLink companyId="sample" name={s.long} /></Narrow> },
  ] },
  { id: 'blocks/ContactNameLink', states: [
    { state: 'basic', draw: (s) => <ContactNameLink contactId="sample" name={s.w.person} /> },
    { state: 'empty', draw: (s) => <Row><ContactNameLink contactId={null} name={s.w.person} /><ContactNameLink contactId={null} name={null} /></Row> },
    { state: 'long', draw: (s) => <Narrow><ContactNameLink contactId="sample" name={s.long} /></Narrow> },
  ] },
  { id: 'blocks/Crossfade', states: [{ state: 'long', draw: (s) => <Hold<boolean> start={false}>{(second, set) => <Stack><Button variant="outline" onClick={() => set(!second)}>{s.w.next}</Button><Crossfade swapKey={second ? 'b' : 'a'}>{second ? s.money : s.long}</Crossfade></Stack>}</Hold> }] },
  { id: 'blocks/DecisionBar', states: [
    { state: 'basic', draw: (s) => <DecisionBar><Button>{s.w.approve}</Button></DecisionBar> },
    { state: 'long', draw: (s) => <SharedDecisionBar s={s} blocked={false} /> },
    { state: 'disabled', draw: (s) => <SharedDecisionBar s={s} blocked /> },
  ] },
  { id: 'blocks/DecisionContextSummary', states: [
    { state: 'basic', draw: (s) => <DecisionContextSummary identity={s.w.code} amount={s.money} /> },
    { state: 'long', draw: (s) => <DecisionContextSummary identity={s.long} amount={s.money} consequence={s.long} /> },
  ] },
  { id: 'blocks/DecisionNotice', states: [
    { state: 'returned', draw: (s) => <DecisionNotice tone="returned" title={s.w.sendBack} reason={s.long} /> },
    { state: 'withdrawn', draw: (s) => <DecisionNotice tone="withdrawn" title={s.w.cancel} reason={s.w.reason} /> },
    { state: 'variants', draw: (s) => <Stack>{(['waiting', 'neutral', 'caution'] as const).map((tone) => <DecisionSurface key={tone} tone={tone}>{s.w.waiting}</DecisionSurface>)}<DecisionSurface tone="neutral" roomy>{s.money}</DecisionSurface></Stack> },
  ] },
  { id: 'blocks/DecisionOutcomeBanner', states: [
    { state: 'success', draw: (s) => <DecisionOutcomeBanner outcome={{ id: 1, headline: s.w.saved, detail: s.long }} onDismiss={s.noop} /> },
    { state: 'warning', draw: (s) => <DecisionOutcomeBanner outcome={{ id: 2, headline: s.w.errorTitle, detail: s.money, tone: 'warning' }} onDismiss={s.noop} /> },
  ] },
  { id: 'blocks/decisionOutcomeContext', states: [
    { state: 'inQueue', draw: (s) => <DecisionOutcomes s={s} queue /> },
    { state: 'outsideQueue', draw: (s) => <DecisionOutcomes s={s} queue={false} /> },
  ] },
  { id: 'blocks/DisclosurePanel', states: [
    { state: 'closed', draw: (s) => <Stack><DisclosurePanel label={s.w.item} trailing={s.money}>{s.w.helpText}</DisclosurePanel><DisclosurePanel label={s.w.item} endArrow spacious>{s.w.helpText}</DisclosurePanel></Stack> },
    { state: 'opened', draw: (s) => <DisclosurePanel open label={s.long} trailing={s.money}>{s.long}</DisclosurePanel> },
    { state: 'picker', draw: (s) => <DisclosurePicker label={s.w.select}>{s.w.itemA}</DisclosurePicker> },
  ] },
  { id: 'blocks/EntityNameLink', states: [
    { state: 'basic', draw: (s) => <Row><EntityNameLink to="/component-gallery" name={s.w.itemA} /><EntityNameLink to={null} name={s.w.itemB} /><EntityNameLink to={null} name={null} /></Row> },
    { state: 'long', draw: (s) => <Narrow><EntityNameLink to="/component-gallery" name={s.long} /></Narrow> },
  ] },
  { id: 'blocks/ErrBanner', states: [
    { state: 'basic', draw: (s) => <ErrBanner title={s.w.errorTitle} /> },
    { state: 'disabled', draw: (s) => <ErrBanner title={s.w.errorTitle} action={{ label: s.w.retry, onClick: s.noop, disabled: true }} /> },
    { state: 'long', draw: (s) => <ErrBanner title={s.w.errorTitle} sub={s.long} action={{ label: s.w.retry, onClick: s.noop }} /> },
  ] },
  { id: 'blocks/ExpandableBreakdown', states: [{ state: 'long', draw: (s) => <ExpandableBreakdown title={s.long} itemLabel={s.w.item} quantityLabel={s.w.quantity} actualLabel={s.w.actual} categoryQuantity="12" categoryActual={s.money} showAllLabel={s.w.all} testId="gallery-expandable"
    items={[{ key: 'a', label: s.w.itemA, quantity: '12', actual: s.money, detail: s.long, lines: ['1', '2', '3', '4', '5'].map((key) => ({ key, content: `${s.w.itemA} ${key}` })) }]} /> }] },
  { id: 'blocks/FigureCard', states: [
    { state: 'variants', draw: (s) => <Row>{(['neutral', 'positive', 'warning', 'danger', 'info', 'accent'] as const).map((tone) => <FigureCard key={tone} tone={tone} label={s.w.total} count={3} value="12" caption={s.w.waiting} />)}</Row> },
    { state: 'selected', draw: (s) => <Hold<boolean> start>{(on, set) => <FigureCard label={s.w.total} value="12" active={on} onClick={() => set(!on)} />}</Hold> },
    { state: 'long', draw: (s) => <Narrow><FigureCard label={s.long} value={s.money} caption={s.long} /></Narrow> },
  ] },
  { id: 'blocks/FileInput', states: [
    { state: 'basic', draw: (s) => <FileInput aria-label={s.w.chooseFile} chooseLabel={s.w.chooseFile} /> },
    { state: 'disabled', draw: (s) => <FileInput aria-label={s.w.chooseFile} disabled /> },
    { state: 'long', draw: (s) => <Narrow><FileInput aria-label={s.long} chooseLabel={s.long} hideFileName /></Narrow> },
  ] },
  { id: 'blocks/FilterBar', states: [
    { state: 'basic', draw: (s) => <Hold<Record<string, string>> start={{}}>{(values, set) => filterBar(s, values, set)}</Hold> },
    { state: 'long', draw: (s) => <Hold<Record<string, string>> start={{ q: s.long, item: 'c', state: 'open' }}>{(values, set) => filterBar(s, values, set)}</Hold> },
  ] },
  { id: 'blocks/FramedList', states: [
    { state: 'basic', draw: (s) => <Stack><FramedList surface><li className="p-3">{s.w.itemA}</li><li className="p-3">{s.w.itemB}</li></FramedList><ul className="flex flex-col gap-2"><FramedListItem>{s.w.itemA}</FramedListItem><RemovableListItem>{s.w.itemB}<Button size="sm" variant="ghost">{s.w.remove}</Button></RemovableListItem></ul></Stack> },
    { state: 'long', draw: (s) => <LinkedListTile to="/component-gallery" surface>{s.long} {s.money}</LinkedListTile> },
  ] },
  { id: 'blocks/Funnel', states: [
    { state: 'long', draw: (s) => <Hold<number> start={0}>{(index, set) => <Funnel stages={stages(s)} selectedIndex={index} onSelect={set} />}</Hold> },
    { state: 'compact', draw: (s) => <Funnel stages={stages(s)} presentation="flat" compact fit /> },
  ] },
  { id: 'blocks/GateNotice', states: [
    { state: 'blocked', draw: (s) => <GateNotice variant="blocked">{s.long}</GateNotice> },
    { state: 'ready', draw: (s) => <GateNotice variant="ready">{s.w.done}</GateNotice> },
    { state: 'compact', draw: (s) => <GateNotice variant="blocked" inline>{s.w.waiting}</GateNotice> },
  ] },
  { id: 'blocks/DecisionPopover', states: [
    { state: 'opens', draw: (s) => <OpensOn s={s}>{(anchor, close) => <DecisionPopover open={anchor !== null} anchor={anchor} kind="approve" title={s.long} line={s.money} noteReader={s.w.person} onConfirm={close} onCancel={close} />}</OpensOn> },
    { state: 'error', draw: (s) => <OpensOn s={s}>{(anchor, close) => <DecisionPopover open={anchor !== null} anchor={anchor} kind="return" title={s.w.sendBack} line={s.long} error={s.w.errorText} onConfirm={close} onCancel={close} />}</OpensOn> },
  ] },
  { id: 'blocks/GroupHeader', states: [
    { state: 'variants', draw: (s) => <Stack>{(['neutral', 'positive', 'warning', 'danger', 'info', 'accent'] as const).map((tone) => <GroupHeader key={tone} tone={tone} label={s.w.group} count={3} hint={s.w.waiting} />)}</Stack> },
    { state: 'long', draw: (s) => <GroupHeader label={s.long} hint={s.money} count={1234} /> },
  ] },
  { id: 'blocks/GroupLabel', states: [{ state: 'long', draw: (s) => <Stack><GroupLabel id="gallery-group-a">{s.w.group}</GroupLabel><GroupLabel id="gallery-group-b">{s.long}</GroupLabel></Stack> }] },
  { id: 'blocks/HelpPopover', states: [
    { state: 'opens', draw: (s) => <Row><span>{s.w.item}</span><HelpPopover subject={s.w.item}>{s.long}</HelpPopover></Row> },
    { state: 'withHelp', draw: (s) => <TextHelp content={s.money}>{s.long}</TextHelp> },
  ] },
  { id: 'blocks/Icon', textless: true, states: [{ state: 'variants', draw: () => <Row>{ICON_NAMES.map((name) => <span key={name} title={name} className="size-5"><Icon name={name} className="size-5" /></span>)}</Row> }] },
  { id: 'blocks/IndividualDecisionNotice', textless: true, states: [{ state: 'variants', draw: () => <Stack><IndividualDecisionNotice /><IndividualDecisionNotice purchase /></Stack> }] },
  { id: 'blocks/InlinePreviewPanel', states: [
    { state: 'long', draw: (s) => <Stack><InlinePreviewPanel>{s.long}</InlinePreviewPanel><InlinePreviewPanel compact>{s.money}</InlinePreviewPanel><EvidenceFrame>{s.w.note}</EvidenceFrame></Stack> },
  ] },
  { id: 'blocks/Kanban', states: [
    { state: 'long', draw: (s) => <Kanban><KanbanColumn title={s.w.waiting} count={2} prob="25%" totals={s.money}><KanbanCard onActivate={s.noop}>{s.long}</KanbanCard><KanbanCard selected>{s.w.itemB}</KanbanCard></KanbanColumn><KanbanColumn title={s.long} count={0} emptyMessage={s.w.emptyTitle} /></Kanban> },
    { state: 'dragging', draw: (s) => <Kanban>{(['allowed', 'target', 'blocked'] as const).map((dropState) => <KanbanColumn key={dropState} title={s.w.group} count={0} dropState={dropState} />)}</Kanban> },
    { state: 'loading', draw: (s) => <Kanban><KanbanColumn title={s.w.waiting} count={0} pending presentation="flat" /></Kanban> },
  ] },
  { id: 'blocks/KanbanStageIndicator', states: [{ state: 'long', draw: (s) => <Hold<number> start={1}>{(index, set) => <KanbanStageIndicator activeIndex={index} onStageClick={set} stages={[s.w.itemA, s.long, s.w.done].map((title) => ({ title, dotColor: 'hsl(var(--mark-neutral))' }))} />}</Hold> }] },
  { id: 'blocks/LateText', states: [{ state: 'long', draw: (s) => <Stack><LateText>{s.w.late}</LateText><LateText emphasis>{s.w.late}</LateText><LateText tone="destructive">{s.long}</LateText></Stack> }] },
  { id: 'blocks/LifecycleStepper', states: [
    { state: 'basic', draw: (s) => <LifecycleStepper steps={steps(s)} /> },
    { state: 'variants', draw: (s) => <Stack><LifecycleStepper variant="bar" steps={[...steps(s), { label: s.w.paid, state: 'paid' }]} /><LifecycleStepCard current>{s.w.itemA}</LifecycleStepCard><LifecycleStepCard>{s.w.itemB}</LifecycleStepCard></Stack> },
    { state: 'long', draw: (s) => <LifecycleStepper variant="bar" steps={[{ label: s.long, state: 'current' }, { label: s.w.done, state: 'upcoming' }]} /> },
  ] },
  { id: 'blocks/ListState', states: [
    { state: 'loading', draw: () => <Stack>{(['lines', 'table', 'cards', 'detail', 'chart', 'rows', 'items', 'figure', 'bars'] as const).map((shape) => <ListState key={shape} variant="loading" shape={shape} rows={2} columns={3} />)}</Stack> },
    { state: 'empty', draw: (s) => <Stack><ListState variant="empty" title={s.w.emptyTitle} sub={s.w.emptyText} action={{ label: s.w.add, onClick: s.noop }} /><InlineEmptyState>{s.w.emptyTitle}</InlineEmptyState></Stack> },
    { state: 'error', draw: (s) => <Stack><ListState variant="error" title={s.w.errorTitle} sub={s.w.errorText} onRetry={s.noop} /><ListState variant="error" quiet title={s.w.errorTitle} onRetry={s.noop} retrying /><ListState variant="error" cause="timeout" timeoutSeconds={20} section={s.w.item} onRetry={s.noop} /></Stack> },
    { state: 'long', draw: (s) => <ListState variant="partial" title={s.long} sub={s.money} /> },
  ] },
];
