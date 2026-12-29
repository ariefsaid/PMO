import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { type SubmitError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { SearchMini, PaginationFooter } from '@/src/components/templates/table';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatMoneyInputValue, formatNumberExact, formatNumberWhole, parseMoneyInputAtScale } from '@/src/lib/format';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useLocalSearch } from '@/src/hooks/useLocalSearch';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import type { WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';
import { milli, type ContractLineFacts } from '@/src/lib/progressBilling';
import { AddRow, OrderRow, type LineStatus } from './WorkOrderLineRows';
import { quantityText } from '@/src/lib/stockFormat';

/**
 * Contract lines ordered on one work order (ADR-0091, OD-CQ-2, #3851). Two tabs: search the contract and add a line,
 * or check what is on the order. Adding and editing only stage a line here. One Save sends every changed line, one call
 * each: the table API offers no atomic multi-row save, so none is promised. Lines that were sent stay saved, a line
 * that failed stays staged, and "save again" sends only those. The caller refetches the authoritative list after each
 * call. Over-ordering is shown in words, never blocked. No row is drawn for a line that is not on the screen's page.
 */
interface WorkOrderLinesModalProps {
  workOrder: { id: string; wo_number: string | null; title: string; status: string };
  boqItems: BoqItemRow[];
  /** Server facts per BoQ line: the contract balance not yet ordered. */
  contractLines: ContractLineFacts[];
  /** This work order's allocation rows. */
  allocations: WorkOrderLineRow[];
  /** UX gate only; the database is the authority. */
  canEdit: boolean;
  sources?: Array<{ name: string; pending: boolean; error: boolean; retry: () => void }>;
  onClose: () => void;
  onCreate: (boqItemId: string, quantity: number) => Promise<void>;
  onUpdate: (id: string, quantity: number) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onError: (err: unknown) => void;
}

type Tab = 'add' | 'order';
const PAGE_SIZE = 8;
const PAGE_SIZE_NARROW = 6;
const SEARCH_FIELDS = { code: (item: BoqItemRow) => item.item_code, text: (item: BoqItemRow) => item.description };
const without = <V,>(record: Record<string, V>, id: string): Record<string, V> => {
  if (!(id in record)) return record;
  const next = { ...record };
  delete next[id];
  return next;
};
/** A sentence that ends in a full stop, so two of them join without a doubled stop. */
const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const withId = (set: ReadonlySet<string>, id: string): ReadonlySet<string> => (set.has(id) ? set : new Set(set).add(id));
const withoutId = (set: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
};

const WorkOrderLinesModal: React.FC<WorkOrderLinesModalProps> = ({
  workOrder, boqItems, contractLines, allocations, canEdit, sources = [], onClose, onCreate, onUpdate, onDelete, onError,
}) => {
  const { t } = useTranslation('project');
  const isDesktop = useIsDesktop();
  const pageSize = isDesktop ? PAGE_SIZE : PAGE_SIZE_NARROW;
  const editable = canEdit && (workOrder.status === 'Draft' || workOrder.status === 'Issued');
  const sourcesReady = sources.every((source) => !source.pending && !source.error);

  const [tab, setTab] = useState<Tab>(editable ? 'add' : 'order');
  const [page, setPage] = useState(1);
  // The text of a line that is on the order or staged for it. Absent = the saved quantity shows.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // The text typed into a result row's field before Add.
  const [addText, setAddText] = useState<Record<string, string>>({});
  // The text last sent for a line. It stands until the caller's refetch brings the same quantity.
  const [sentText, setSentText] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Lines created in this window. Until the refetch lists them, a second Save would create them twice, so they wait.
  const [createdIds, setCreatedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Allocation rows removed here. The list may still carry them until the refetch lands.
  const [removedRows, setRemovedRows] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  // A rejected save/remove is shown in the dialog's own persistent error region (focus returns there).
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const [doneConfirmOpen, setDoneConfirmOpen] = useState(false);
  const [removeFor, setRemoveFor] = useState<{ item: BoqItemRow; row: WorkOrderLineRow } | null>(null);
  const inFlight = useRef(false);

  const search = useLocalSearch(boqItems, SEARCH_FIELDS);
  useEffect(() => { setPage(1); }, [search.applied]);

  const itemById = useMemo(() => new Map(boqItems.map((item) => [item.id, item])), [boqItems]);
  const indexOf = useMemo(() => new Map(boqItems.map((item, index) => [item.id, index])), [boqItems]);
  const own = useMemo(
    () => new Map(allocations.filter((row) => !removedRows.has(row.id)).map((row) => [row.boq_item_id, row])),
    [allocations, removedRows],
  );
  // The caller's refetch confirms what was sent. From then on the server's quantity is shown, unless the person has typed
  // something newer. A list that arrives with another quantity is not confirmation: it may have been read before the save.
  useEffect(() => {
    const confirmed = Object.keys(sentText).filter((id) => {
      const row = allocations.find((candidate) => candidate.boq_item_id === id && !removedRows.has(candidate.id));
      const sent = parseMoneyInputAtScale(sentText[id].trim(), 3);
      return row !== undefined && sent !== null && milli(Number(row.quantity)) === milli(sent);
    });
    if (confirmed.length === 0) return;
    setDrafts((current) => confirmed.reduce((next, id) => (next[id] === sentText[id] ? without(next, id) : next), current));
    setCreatedIds((current) => confirmed.reduce((next, id) => withoutId(next, id), current));
    setSentText((current) => confirmed.reduce((next, id) => without(next, id), current));
  }, [allocations, sentText, removedRows]);
  useEffect(() => {
    const onOrder = Object.keys(addText).filter((id) => own.has(id) || drafts[id] !== undefined);
    if (onOrder.length > 0) setAddText((current) => onOrder.reduce((next, id) => without(next, id), current));
  }, [addText, own, drafts]);
  const facts = useMemo(() => new Map(contractLines.map((row) => [row.boqItemId, row])), [contractLines]);
  const woLabel = workOrder.wo_number ? `${workOrder.wo_number} — ${workOrder.title}` : workOrder.title;

  const savedText = (id: string): string | undefined => sentText[id] ?? (own.has(id) ? formatMoneyInputValue(Number(own.get(id)?.quantity)) : undefined);
  const valueOf = (id: string): string => drafts[id] ?? savedText(id) ?? '';
  const waiting = (id: string) => createdIds.has(id) && !own.has(id);
  const isPending = (id: string) => drafts[id] !== undefined && itemById.has(id) && !waiting(id) && drafts[id] !== savedText(id);
  const pendingIds = Object.keys(drafts).filter(isPending).sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
  const failedPending = pendingIds.filter((id) => failedIds.has(id)).length;
  // A quantity typed in a result row but not added is unsaved work too. It is not a staged change, so it is not counted.
  // Text for an item that is on the order (another person added it meanwhile) is dropped below, so it does not count.
  const unadded = Object.entries(addText).some(([id, text]) => text.trim() !== '' && !own.has(id) && drafts[id] === undefined);
  const dirty = pendingIds.length > 0 || unadded;
  const busy = saving || removing !== null;

  const statusOf = (id: string): LineStatus => {
    if (waiting(id)) return 'waiting';
    if (isPending(id)) return failedIds.has(id) ? 'failed' : savedText(id) === undefined ? 'new' : 'edited';
    return savedIds.has(id) ? 'saved' : null;
  };

  /** Quantity open to this order: the balance, plus this order's own Issued allocation (it is already netted). */
  const availableTo = (item: BoqItemRow): number => {
    const balance = facts.get(item.id)?.contractBalance;
    if (balance === undefined) return Number.POSITIVE_INFINITY;
    const mine = workOrder.status === 'Issued' ? Number(own.get(item.id)?.quantity ?? 0) : 0;
    return (milli(balance) + milli(mine)) / 1000;
  };
  const overOf = (item: BoqItemRow, text: string): number | null => {
    const typed = parseMoneyInputAtScale(text.trim(), 3);
    return typed !== null && typed > 0 && milli(typed) > milli(availableTo(item)) ? (milli(typed) - milli(availableTo(item))) / 1000 : null;
  };
  /** Latest confirmed BAST quantity on this order's allocation; null = none confirmed (or no fact yet: the server still guards). */
  const acceptedOn = (item: BoqItemRow): number | null =>
    facts.get(item.id)?.allocations.find((a) => a.workOrderId === workOrder.id)?.acceptedQuantity ?? null;

  /** The message that stops a save for this line, or null. */
  const problemWith = (item: BoqItemRow, text: string): string | null => {
    const quantity = parseMoneyInputAtScale(text.trim(), 3);
    if (quantity === null || quantity <= 0) {
      return t('projectTabs:contractQuantities.workOrders.contractLines.errors.quantity', { example: quantityText('225.9'), defaultValue: 'Enter a quantity above 0 with at most 3 decimal places, for example {{example}}' });
    }
    const accepted = acceptedOn(item);
    if (accepted !== null && milli(quantity) < milli(accepted)) {
      return t('projectTabs:contractQuantities.workOrders.contractLines.errors.belowAccepted', 'A confirmed BAST already accepted {{qty}} {{unit}}. The allocation cannot go below it.', { qty: formatNumberExact(accepted), unit: item.unit });
    }
    return null;
  };

  const saveIds = async (ids: string[]) => {
    if (!sourcesReady || inFlight.current || ids.length === 0) return;
    // Check every line first. One wrong line saves nothing, and the window opens on it.
    const wrong: Record<string, string> = {};
    for (const id of ids) {
      const item = itemById.get(id);
      const message = item ? problemWith(item, drafts[id] ?? '') : null;
      if (message) wrong[id] = message;
    }
    const firstWrong = ids.find((id) => wrong[id]);
    if (firstWrong) {
      setErrors((current) => ({ ...current, ...wrong }));
      setTab('order');
      setFocusId(firstWrong);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    setErrors((current) => ids.reduce((next, id) => without(next, id), current));
    const failures: Array<{ item: BoqItemRow; err: unknown }> = [];
    try {
      for (const id of ids) {
        const item = itemById.get(id)!;
        const text = drafts[id] ?? '';
        const quantity = parseMoneyInputAtScale(text.trim(), 3)!;
        const row = own.get(id);
        try {
          if (row) await onUpdate(row.id, quantity); else await onCreate(id, quantity);
          setSentText((current) => ({ ...current, [id]: text }));
          if (!row) setCreatedIds((current) => withId(current, id));
          setSavedIds((current) => withId(current, id));
          setFailedIds((current) => withoutId(current, id));
        } catch (err) {
          failures.push({ item, err });
          setFailedIds((current) => withId(current, id));
        }
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
    if (failures.length > 0) {
      setTab('order');
      const parts = failures.map(({ item, err }) => ({ item, ...classifyMutationError(err, undefined, { suppressCapture: true }) }));
      if (ids.length === 1) {
        setSaveError({ headline: `${parts[0].item.item_code}: ${parts[0].headline}`, detail: parts[0].detail });
      } else {
        setSaveError({
          headline: t('projectTabs:contractQuantities.workOrders.contractLines.partial', '{{ok}} of {{all}} lines saved. {{bad}} not saved.', { ok: ids.length - failures.length, all: ids.length, bad: failures.length }),
          detail: parts.map((part) => `${part.item.item_code}: ${sentence(part.headline)}${part.detail ? ` ${sentence(part.detail)}` : ''}`).join(' '),
        });
      }
      for (const { err } of failures) onError(err);
    }
  };

  const runRemove = async () => {
    if (!removeFor || !sourcesReady) return;
    const { item, row } = removeFor;
    setSaveError(null);
    setRemoving(item.id);
    try {
      await onDelete(row.id);
      setRemovedRows((current) => withId(current, row.id));
      setDrafts((current) => without(current, item.id));
      setSentText((current) => without(current, item.id));
      setCreatedIds((current) => withoutId(current, item.id));
      setSavedIds((current) => withoutId(current, item.id));
      setFailedIds((current) => withoutId(current, item.id));
      setErrors((current) => without(current, item.id));
    } catch (err) {
      const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
      setSaveError({ headline: `${item.item_code}: ${headline}`, detail });
      onError(err);
    } finally {
      setRemoving(null);
      setRemoveFor(null);
    }
  };

  // The handlers the rows get keep one identity, so a keystroke draws the row it is typed in.
  const live = useRef({ addText, drafts, own, itemById, sentText });
  live.current = { addText, drafts, own, itemById, sentText };
  const saveRef = useRef(saveIds);
  saveRef.current = saveIds;
  const changeAdd = useCallback((id: string, value: string) => {
    setAddText((current) => ({ ...current, [id]: value }));
    setErrors((current) => without(current, id));
  }, []);
  const changeOrder = useCallback((id: string, value: string) => {
    setDrafts((current) => ({ ...current, [id]: value }));
    setErrors((current) => without(current, id));
    setSavedIds((current) => withoutId(current, id));
  }, []);
  const stage = useCallback((id: string) => {
    const text = (live.current.addText[id] ?? '').trim();
    const message = text === ''
      ? t('projectTabs:contractQuantities.workOrders.contractLines.errors.quantity', { example: quantityText('225.9'), defaultValue: 'Enter a quantity above 0 with at most 3 decimal places, for example {{example}}' })
      : null;
    if (message) { setErrors((current) => ({ ...current, [id]: message })); return; }
    setDrafts((current) => ({ ...current, [id]: text }));
    setAddText((current) => without(current, id));
    setErrors((current) => without(current, id));
    setSavedIds((current) => withoutId(current, id));
  }, [t]);
  const viewLine = useCallback((id: string) => { setTab('order'); setFocusId(id); }, []);
  const enterOrder = useCallback((id: string) => {
    const { drafts: now, own: mine, sentText: sent } = live.current;
    const saved = sent[id] ?? (mine.has(id) ? formatMoneyInputValue(Number(mine.get(id)?.quantity)) : undefined);
    if (now[id] !== undefined && now[id] !== saved) void saveRef.current([id]);
  }, []);
  const askRemove = useCallback((id: string) => {
    const item = live.current.itemById.get(id);
    const row = live.current.own.get(id);
    if (item && row) setRemoveFor({ item, row });
  }, []);
  const release = useCallback((id: string) => {
    setDrafts((current) => without(current, id));
    setErrors((current) => without(current, id));
    setFailedIds((current) => withoutId(current, id));
  }, []);
  const retry = useCallback((id: string) => { void saveRef.current([id]); }, []);

  useEffect(() => {
    if (!focusId || tab !== 'order') return;
    document.getElementById(`wo-line-${focusId}`)?.focus();
    setFocusId(null);
  }, [focusId, tab]);

  const matchCount = search.matches.length;
  const lastPage = Math.max(1, Math.ceil(matchCount / pageSize));
  const shownPage = Math.min(page, lastPage);
  const pageItems = search.matches.slice((shownPage - 1) * pageSize, shownPage * pageSize);
  const firstShown = (shownPage - 1) * pageSize + 1;

  // Without the right to edit only the order's saved lines show; lines staged before the right was lost stay in memory.
  const orderIds = [...new Set([...own.keys(), ...(editable ? Object.keys(drafts) : [])])]
    .filter((id) => itemById.has(id))
    .sort((a, b) => (Number(failedIds.has(b) && isPending(b)) - Number(failedIds.has(a) && isPending(a))) || ((indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0)));

  const lockedSentence = workOrder.status === 'Draft' || workOrder.status === 'Issued'
    ? t('projectTabs:contractQuantities.workOrders.contractLines.readOnly', 'You can view these allocations but not change them.')
    : t('projectTabs:contractQuantities.workOrders.contractLines.frozen', 'This work order is {{status}}: its allocations are frozen.', { status: workOrder.status });

  const submitLabel = !editable || pendingIds.length === 0
    ? t('projectTabs:contractQuantities.workOrders.contractLines.done', 'Done')
    : failedPending === pendingIds.length
      ? t('projectTabs:contractQuantities.workOrders.contractLines.saveAgain', { defaultValue_one: 'Save {{count}} line again', defaultValue_other: 'Save {{count}} lines again', count: pendingIds.length })
      : t('projectTabs:contractQuantities.workOrders.contractLines.saveAll', { defaultValue_one: 'Save {{count}} change', defaultValue_other: 'Save {{count}} changes', count: pendingIds.length });
  const waitingFor = sources.filter((source) => source.pending || source.error).map((source) => source.name).join(', ');

  return (
    <EntityFormModal
      open
      width="lg"
      title={t('projectTabs:contractQuantities.workOrders.contractLines.title', 'Contract lines: {{wo}}', { wo: woLabel })}
      submitLabel={submitLabel}
      loading={busy}
      // On a phone the one main button fills the footer and the close button (same question) cancels.
      hideCancel={!isDesktop}
      actionsClassName="max-sm:w-full max-sm:flex-col max-sm:items-stretch"
      submitClassName="max-sm:w-full"
      submitDisabled={editable && pendingIds.length > 0 && !sourcesReady}
      disabledReason={t('projectDetail.billing.sources.loading', 'Loading {{source}}…', { source: waitingFor })}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (editable && pendingIds.length > 0) void saveIds(pendingIds);
        else if (dirty) setDoneConfirmOpen(true);
        else onClose();
      }}
      submitError={saveError}
      onClose={onClose}
      dirty={dirty}
      extraActions={editable ? (
        <span role="status" className="mr-auto text-sm text-muted-foreground max-sm:mr-0">
          <strong className="font-semibold text-foreground">
            {sentence(pendingIds.length > 0
              ? t('projectTabs:contractQuantities.workOrders.contractLines.pending', { defaultValue_one: '{{count}} unsaved change', defaultValue_other: '{{count}} unsaved changes', count: pendingIds.length })
              : unadded
                ? t('projectTabs:contractQuantities.workOrders.contractLines.typedNotAdded', 'A typed quantity is not added yet.')
                : t('projectTabs:contractQuantities.workOrders.contractLines.noPending', 'No unsaved changes'))}
          </strong>
          {unadded && pendingIds.length > 0 && <span>{' '}{t('projectTabs:contractQuantities.workOrders.contractLines.typedNotAdded', 'A typed quantity is not added yet.')}</span>}
          <span className="max-sm:hidden">{' '}{t('projectTabs:contractQuantities.workOrders.contractLines.footNote', 'Lines save one by one.')}</span>
        </span>
      ) : undefined}
      discardCopy={{
        title: t('projectTabs:contractQuantities.workOrders.contractLines.discard.title', 'Discard unsaved line changes?'),
        description: t('projectTabs:contractQuantities.workOrders.contractLines.discard.description', 'Allocation quantities that have not been saved will be lost.'),
        confirmLabel: t('projectTabs:contractQuantities.workOrders.contractLines.discard.confirm', 'Discard'),
        cancelLabel: t('projectTabs:contractQuantities.workOrders.contractLines.discard.cancel', 'Keep editing'),
      }}
    >
      {sources.filter((source) => source.pending || source.error).map((source) => source.error
        ? <ListState key={source.name} variant="error" title={t('projectDetail.billing.sources.error', "Couldn't load {{source}}", { source: source.name })} onRetry={source.retry} />
        : <p key={source.name} role="status" className="text-sm text-muted-foreground">{t('projectDetail.billing.sources.loading', 'Loading {{source}}…', { source: source.name })}</p>)}
      {/* The top margin keeps the pinned strip's upward reach off a loading or error line above it. */}
      <div role="group" className="[&:not(:first-child)]:mt-[var(--space-content-inset)]" aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.legend', 'Bill of quantities lines')}>
        {!editable && (
          <p className="mb-3 text-sm text-muted-foreground">
            {lockedSentence}
            {dirty && <>{' '}{t('projectTabs:contractQuantities.workOrders.contractLines.unsavedKept', 'Your unsaved lines stay here but cannot be saved now.')}</>}
          </p>
        )}
        {boqItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('projectTabs:contractQuantities.workOrders.contractLines.noBoq', 'This project has no bill of quantities lines yet.')}</p>
        ) : (
          <>
            {editable && (
              // The tabs, the search and the count stay at the top of the panel while the list scrolls.
              // It reaches up over the panel's own top inset, so no row shows above the tabs.
              <div className="sticky -top-[var(--space-content-inset)] z-10 -mt-[var(--space-content-inset)] bg-popover pb-1 pt-[var(--space-content-inset)]">
              <ViewToggle<Tab>
                variant="segmented"
                // The strip's own fixed height (the library's h-8) cut the taller tabs; it grows with them, and on a phone the two share the width.
                className="mb-3 group-data-[orientation=horizontal]/tabs:h-auto max-sm:w-full max-sm:[&>[role=tab]]:flex-1"
                ariaLabel={t('projectTabs:contractQuantities.workOrders.contractLines.tabsLabel', 'Contract lines view')}
                value={tab}
                onChange={setTab}
                showZeroCounts
                options={[
                  { value: 'add', label: t('projectTabs:contractQuantities.workOrders.contractLines.tabAdd', 'Add from contract') },
                  { value: 'order', label: t('projectTabs:contractQuantities.workOrders.contractLines.tabOrder', 'On this work order'), count: orderIds.length },
                ]}
              />
                {tab === 'add' && (
                  <>
                <SearchMini
                  value={search.query}
                  onChange={(e) => search.setQuery(e.target.value)}
                  aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.searchLabel', 'Search by item code or description')}
                  placeholder={t('projectTabs:contractQuantities.workOrders.contractLines.searchLabel', 'Search by item code or description')}
                  containerClassName="mb-2 w-full"
                  // Enter in the search field never submits the window (#2080).
                  onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                />
                {matchCount > 0 && (
                  <p role="status" className="mb-2 text-sm text-muted-foreground">
                    {search.searching
                      ? t('projectTabs:contractQuantities.workOrders.contractLines.count', { defaultValue_one: '{{n}} line matches of {{total}} · showing {{from}}–{{to}}', defaultValue_other: '{{n}} lines match of {{total}} · showing {{from}}–{{to}}', count: matchCount, n: formatNumberWhole(matchCount), total: formatNumberWhole(boqItems.length), from: formatNumberWhole(firstShown), to: formatNumberWhole(firstShown + pageItems.length - 1) })
                      : t('projectTabs:contractQuantities.workOrders.contractLines.countAll', { defaultValue_one: '{{total}} line · showing {{from}}–{{to}}', defaultValue_other: '{{total}} lines · showing {{from}}–{{to}}', count: boqItems.length, total: formatNumberWhole(boqItems.length), from: formatNumberWhole(firstShown), to: formatNumberWhole(firstShown + pageItems.length - 1) })}
                  </p>
                )}
                  </>
                )}
              </div>
            )}
            {editable && tab === 'add' ? (
              <div role="tabpanel" aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.tabAdd', 'Add from contract')}>
                {matchCount === 0 ? (
                  <div role="status" className="flex flex-col items-start gap-1 py-4 text-sm">
                    <p className="font-medium">{t('projectTabs:contractQuantities.workOrders.contractLines.noMatch', 'No contract line for “{{q}}”', { q: search.applied })}</p>
                    <p className="text-muted-foreground">{t('projectTabs:contractQuantities.workOrders.contractLines.noMatchHint', 'Check the spelling, or search by part of the code, for example “A.2.1”.')}</p>
                    <Button type="button" variant="outline" size="sm" onClick={search.clear}>
                      {t('projectTabs:contractQuantities.workOrders.contractLines.clearSearch', 'Clear search')}
                    </Button>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {pageItems.map((item) => {
                      const onOrder = own.has(item.id) || drafts[item.id] !== undefined ? valueOf(item.id) : null;
                      return (
                        <AddRow
                          key={item.id}
                          item={item}
                          balance={facts.get(item.id)?.contractBalance}
                          value={addText[item.id] ?? ''}
                          over={overOf(item, addText[item.id] ?? '')}
                          error={errors[item.id]}
                          onOrder={onOrder}
                          codeParts={search.highlightCode(item.item_code)}
                          textParts={search.highlightText(item.description)}
                          disabled={busy || !sourcesReady}
                          onChange={changeAdd}
                          onAdd={stage}
                          onView={viewLine}
                        />
                      );
                    })}
                  </ul>
                )}
                <div className="[&>div]:px-0">
                <PaginationFooter
                  total={matchCount}
                  shown={pageItems.length}
                  pagination={{
                    page: shownPage,
                    pageSize,
                    fixedSize: true,
                    onPageChange: setPage,
                    // The count sits under the search field; the pager says where it is.
                    rangeLabel: () => t('projectTabs:contractQuantities.workOrders.contractLines.pageOf', 'Page {{page}} of {{pages}}', { page: formatNumberWhole(shownPage), pages: formatNumberWhole(lastPage) }),
                  }}
                />
                </div>
              </div>
            ) : (
              <div role={editable ? 'tabpanel' : undefined} aria-label={editable ? t('projectTabs:contractQuantities.workOrders.contractLines.tabOrder', 'On this work order') : undefined}>
                {orderIds.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {editable
                      ? t('projectTabs:contractQuantities.workOrders.contractLines.orderEmpty', 'Nothing is on this work order yet. Add lines from the contract.')
                      : t('projectTabs:contractQuantities.workOrders.contractLines.orderTabEmpty', 'No contract lines are on this work order.')}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {orderIds.map((id) => {
                      const item = itemById.get(id)!;
                      const text = valueOf(id);
                      return (
                        <OrderRow
                          key={id}
                          item={item}
                          balance={facts.get(id)?.contractBalance}
                          value={editable ? text : formatNumberExact(Number(own.get(id)?.quantity ?? 0))}
                          readOnly={!editable}
                          status={statusOf(id)}
                          over={overOf(item, text)}
                          error={errors[id]}
                          accepted={acceptedOn(item)}
                          onServer={own.has(id)}
                          disabled={busy || !sourcesReady}
                          onChange={changeOrder}
                          onEnter={enterOrder}
                          onRemove={askRemove}
                          onRelease={release}
                          onRetry={retry}
                        />
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {removeFor && (
        <ConfirmDialog
          open
          tone="destructive"
          title={t('projectTabs:contractQuantities.workOrders.contractLines.confirmRemove.title', 'Remove this allocation?')}
          description={t('projectTabs:contractQuantities.workOrders.contractLines.confirmRemove.body', '{{item}} returns to the contract balance. A line already accepted by a confirmed BAST cannot be removed.', { item: removeFor.item.item_code })}
          confirmLabel={t('projectTabs:contractQuantities.workOrders.contractLines.confirmRemove.confirm', 'Remove allocation')}
          loading={removing === removeFor.item.id}
          confirmDisabled={!sourcesReady}
          onConfirm={() => void runRemove()}
          onCancel={() => setRemoveFor(null)}
        />
      )}
      <ConfirmDialog
        open={doneConfirmOpen}
        tone="destructive"
        title={t('projectTabs:contractQuantities.workOrders.contractLines.discard.title', 'Discard unsaved line changes?')}
        description={t('projectTabs:contractQuantities.workOrders.contractLines.discard.description', 'Allocation quantities that have not been saved will be lost.')}
        confirmLabel={t('projectTabs:contractQuantities.workOrders.contractLines.discard.confirm', 'Discard')}
        cancelLabel={t('projectTabs:contractQuantities.workOrders.contractLines.discard.cancel', 'Keep editing')}
        onConfirm={() => { setDoneConfirmOpen(false); onClose(); }}
        onCancel={() => setDoneConfirmOpen(false)}
      />
    </EntityFormModal>
  );
};

export default WorkOrderLinesModal;
