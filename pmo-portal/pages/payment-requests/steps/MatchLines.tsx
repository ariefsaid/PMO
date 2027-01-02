import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { draftsOfLines, readMatchDrafts, useMatchLineError, type MatchLineDraft, type MatchLineDrafts } from '@/pages/procurement/matchLineDraft';
import { Button } from '@/src/components/blocks/ActionButton';
import { NumberField } from '@/src/components/blocks/fields';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { SheetFigure, SheetLine, SheetLines } from '@/src/components/templates/FormLines';
import { useSheetLayout } from '@/src/components/templates/sheetLayout';
import { useThreeWayMatchSettings } from '@/src/hooks/useMatchSettingsAndLines';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { formatNumberExact } from '@/src/lib/format';
import type { MatchLineInput, PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { threeWayMatchRepository } from '@/src/lib/repositories/threeWayMatch';
import { checkMatch, type LineResult, type OrderedLine } from './matchRules';
import { setStepRefusal, useStepEntry } from './stepEntry';
import { requestMoney, type HeldStep } from './stepModel';
import { StepNotice } from './stepParts';
import { useReceivedQuantities } from './useReceivedQuantities';

const COLUMNS = 'minmax(0,1fr) 4rem 5rem 7rem 8rem';
const CARD_COLUMNS = 'minmax(0,1fr) minmax(0,1fr)';
const sameLines = (a: readonly MatchLineInput[], b: readonly MatchLineInput[]) =>
  a.length === b.length && a.every((line) => b.some((other) => other.item_id === line.item_id && other.quantity === line.quantity && other.rate === line.rate));

/**
 * The lines of the supplier's invoice against the order and the receipts. The holder of the document check fills them, or the Finance
 * approver when that check is off. They are saved with the approval and never stop it: an invoice that differs is made and then held.
 */
export const MatchLines: React.FC<{ detail: PaymentRequestDetail; held: HeldStep; /** The Finance approver sees why empty lines still pass. */ notes?: 'documents' | 'finance' }> = ({ detail, held: { id: stepId, seen }, notes = 'documents' }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'procurement']);
  const { request } = detail;
  const procurementId = request.procurement_id as string;
  const ordered = useOrgQuery(['match-ordered-items', procurementId], () => threeWayMatchRepository.orderedItems(procurementId));
  const earlier = useOrgQuery(['purchase-bill-matches-before', procurementId], () => threeWayMatchRepository.purchaseBillMatches(procurementId));
  const settings = useThreeWayMatchSettings();
  const { recordMatchLines } = usePaymentRequestMutations();
  const layout = useSheetLayout(COLUMNS, 160);
  const received = useReceivedQuantities(procurementId);
  const errorOf = useMatchLineError();
  const recorded = useMemo(() => detail.match_lines.map(({ item_id, quantity, rate }) => ({ item_id, quantity, rate })), [detail.match_lines]);
  // The draft of this person: every field as the page showed it at the first key, and the saved lines it started from. Null until then, so
  // the page follows the saved lines. `read` is the read that the draft knows, so a later one with other lines comes from another person.
  const [draft, setDraft] = useState<{ rows: MatchLineDrafts; opened: readonly MatchLineInput[]; read: readonly MatchLineInput[]; seen: string } | null>(null);
  const opened = draft?.opened ?? recorded;
  const changedByOther = draft !== null && recorded !== draft.read && !sameLines(recorded, draft.opened);

  const items = useMemo((): OrderedLine[] => {
    const before = [...(earlier.data?.values() ?? [])].flatMap((match) => match.lines);
    return (ordered.data ?? []).map((item) => {
      const mine = before.filter((line) => line.itemId === item.id);
      return { id: item.id, name: item.name, ordered: Number(item.quantity), orderRate: Number(item.rate), received: mine.length ? Number(mine[0].received) : received.data?.get(item.id) ?? 0, billedBefore: Math.max(0, ...mine.map((line) => Number(line.billedToDate))) };
    });
  }, [ordered.data, earlier.data, received.data]);
  const rows = draft?.rows ?? draftsOfLines(ordered.data ?? [], recorded.map((line) => ({ itemId: line.item_id, quantity: line.quantity, rate: line.rate })));
  const { lines: typed, problems } = readMatchDrafts(items, rows);
  const entries = Object.fromEntries(typed.map((line) => [line.itemId, { quantity: line.quantity, rate: line.rate }]));
  const quantityPct = Number(settings.data?.quantityTolerancePct ?? 0);
  const amountPct = Number(settings.data?.amountTolerancePct ?? 0);
  const check = checkMatch({ items, entries, net: requestMoney(request).net, tolerance: { quantityPct, amountPct } });
  const invalid = Object.keys(problems).length > 0;
  const cleared = !invalid && check.filled === 0 && recorded.length > 0 && draft !== null;
  const lines = typed.map((line): MatchLineInput => ({ item_id: line.itemId, quantity: line.quantity, rate: line.rate }));

  useStepEntry(stepId, 'lines', {
    reason: invalid ? t('lines.correct', 'Correct the invoice lines') : cleared ? t('lines.atLeastOne', 'Keep at least one invoice line') : null,
    before: async () => {
      // An untouched form saves nothing, and neither do lines that are still empty.
      if (lines.length === 0 || (sameLines(lines, opened) && !changedByOther)) return undefined;
      // With `seen` of its first key, a draft over the saved lines of another person is refused until the person loads those lines.
      const now = await recordMatchLines.mutateAsync({ requestId: request.id, lines, seen: changedByOther ? draft.seen : seen });
      setDraft((held) => held && { ...held, opened: lines, read: recorded, seen: now });
      return { seen: now };
    },
  });

  const result = (line: LineResult): React.ReactNode => {
    switch (line.state) {
      case 'match': return <StatusBadge tone="positive">{t('lines.match', 'Match')}</StatusBadge>;
      case 'empty': return <span className="text-muted-foreground">{t('lines.empty', 'Not filled in')}</span>;
      case 'differs': return <StatusBadge tone="danger">{line.reason === 'over_received' ? t('lines.overReceived', 'Exceeds received') : line.reason === 'over_ordered' ? t('lines.overOrdered', 'Exceeds order') : t('lines.priceVariance', 'Rate above order')}</StatusBadge>;
    }
  };
  const failed = ordered.isError || earlier.isError || settings.isError || received.isError;
  const loading = ordered.isPending || earlier.isPending || settings.isPending || received.isPending;
  const ready = !failed && !loading;
  const set = (item: OrderedLine, patch: Partial<MatchLineDraft>) => setDraft((held) => {
    const now = held ?? { rows, opened: recorded, read: recorded, seen };
    return { ...now, rows: { ...now.rows, [item.id]: { ...(now.rows[item.id] ?? rows[item.id]), ...patch } } };
  });
  const loadNew = () => {
    setDraft(null);
    setStepRefusal(request.id, null);
    // The button leaves with its notice, so the person goes on at the first quantity.
    document.getElementById(`request-line-qty-${items[0]?.id}`)?.focus();
  };
  const receivedLabel = t('lines.received', 'Received');
  const billed = t('lines.billed', 'Billed');
  const rateLabel = t('lines.rate', 'Rate');
  const allMatch = check.filled > 0 && !check.held && Object.values(check.lines).every((line) => line.state === 'match' || line.state === 'empty');

  return (
    <>
      {ready && changedByOther && (
        <StepNotice tone="warning" title={t('lines.changedTitle', 'Another person saved other invoice lines')} end={<Button variant="outline" size="sm" onClick={loadNew}>{t('lines.loadNew', 'Load the new lines')}</Button>}>
          {t('lines.changed', 'Your lines are not saved. The new lines replace them when you load them.')}
        </StepNotice>)}
      <RecordSection title={t('lines.title', 'Invoice lines')} flush data-testid="request-match-lines"
        subline={t('lines.help', 'Filled in from the supplier invoice. Compared with the order and the receipts, like an invoice that is recorded directly.')}
        footer={ready && items.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-control">
            <span className="text-muted-foreground">{t('lines.tolerance', 'Organisation tolerance: quantity {{quantity}}%, amount {{amount}}%', { quantity: formatNumberExact(quantityPct), amount: formatNumberExact(amountPct) })}</span>
            {check.differing > 0 ? <span className="flex items-center gap-2 font-medium text-destructive-text"><Icon name="alert" aria-hidden className="size-4" />{t('lines.differing', { count: check.differing, defaultValue_one: '{{count}} line does not match', defaultValue_other: '{{count}} lines do not match' })}</span>
              : check.amountDiffers ? <span className="flex items-center gap-2 font-medium text-destructive-text"><Icon name="alert" aria-hidden className="size-4" />{t('lines.amountDiffers', 'The lines do not add up to the amount before tax')}</span>
                : allMatch ? <span className="flex items-center gap-2 text-foreground"><Icon name="check" aria-hidden className="size-4 text-success" />{t('lines.allMatch', 'All lines match')}</span> : null}
          </div>) : undefined}>
        {failed ? <ListState variant="error" title={t('lines.loadError', 'The lines of the purchase could not be loaded.')} onRetry={() => { void ordered.refetch(); void earlier.refetch(); void settings.refetch(); received.refetch(); }} />
          : loading ? <ListState variant="loading" rows={3} />
            : items.length === 0 ? <p className="px-4 pb-4 text-control text-muted-foreground">{t('lines.noItems', 'This purchase has no ordered items to compare with.')}</p>
              : <SheetLines layout={layout} columns={COLUMNS} cardColumns={CARD_COLUMNS} heads={[{ label: t('lines.item', 'Item') }, { label: receivedLabel, numeric: true }, { label: billed, numeric: true }, { label: rateLabel, numeric: true }, { label: null }]}>
                  {items.map((item) => {
                    const row = rows[item.id];
                    const name = (label: string) => (layout.grid ? `${label}, ${item.name}` : <>{label}<span className="sr-only">, {item.name}</span></>);
                    return (
                      <SheetLine key={item.id} data-testid={`request-match-line-${item.id}`}>
                        <div className="min-w-0 break-words text-control sheet-card:col-span-full">
                          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1"><span className="min-w-0 font-medium text-foreground">{item.name}</span>{!layout.grid && result(check.lines[item.id])}</div>
                          <span className="block tabular-nums text-muted-foreground">{t('lines.before', 'Ordered {{ordered}} · billed {{billed}}', { ordered: formatNumberExact(item.ordered), billed: formatNumberExact(item.billedBefore) })}</span>
                        </div>
                        <SheetFigure label={receivedLabel} className="sheet-card:col-span-full sheet-card:flex-row sheet-card:items-center sheet-card:justify-between sheet-card:[&>span]:min-h-0">{formatNumberExact(item.received)}</SheetFigure>
                        <NumberField id={`request-line-qty-${item.id}`} label={name(billed)} hideLabel={layout.grid} localeAware value={row?.qty ?? ''} onChange={(qty) => set(item, { qty })} error={errorOf(problems[item.id], 'quantity')} />
                        <NumberField id={`request-line-rate-${item.id}`} label={name(rateLabel)} hideLabel={layout.grid} localeAware value={row?.rate ?? ''} onChange={(rate) => set(item, { rate })} error={errorOf(problems[item.id], 'rate')} />
                        {layout.grid && <div className="flex min-h-[var(--control-height)] min-w-0 items-center text-control">{result(check.lines[item.id])}</div>}
                      </SheetLine>
                    );
                  })}
                </SheetLines>}
      </RecordSection>
      {ready && check.filled > 0 && check.held && (
        <StepNotice tone="warning" title={t('lines.heldTitle', 'The invoice will be held by the match')}>
          {t('lines.held', 'You can still finish the check. Payment of this purchase waits until the lines match, or until an Admin or another Finance user approves an exception.')}
        </StepNotice>)}
      {ready && check.filled === 0 && !invalid && notes === 'finance' && (
        <StepNotice icon="info" title={t('lines.noneTitle', 'Without lines, the invoice is made and then held')}>
          {t('lines.none', 'An invoice without lines is held by the three-way match, and its payment waits. The approval is not refused.')}
        </StepNotice>)}
    </>
  );
};
