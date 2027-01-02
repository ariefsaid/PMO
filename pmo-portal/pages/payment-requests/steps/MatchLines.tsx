import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { formatMoneyInputValue, formatNumberExact, parseMoneyInputAtScale } from '@/src/lib/format';
import type { MatchLineInput, PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { threeWayMatchRepository } from '@/src/lib/repositories/threeWayMatch';
import { checkMatch, type LineResult, type OrderedLine } from './matchRules';
import { useStepEntry } from './stepEntry';
import { requestMoney, type HeldStep } from './stepModel';
import { StepNotice } from './stepParts';

const COLUMNS = 'minmax(0,1fr) 4rem 5rem 7rem 8rem';
const CARD_COLUMNS = 'minmax(0,1fr) minmax(0,1fr)';
type Draft = { quantity: string; rate: string };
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
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const savedRef = useRef<readonly MatchLineInput[]>([]);
  const recorded = useMemo(() => detail.match_lines.map(({ item_id, quantity, rate }) => ({ item_id, quantity, rate })), [detail.match_lines]);
  useEffect(() => { savedRef.current = recorded; }, [recorded]);

  const items = useMemo((): OrderedLine[] => {
    const before = [...(earlier.data?.values() ?? [])].flatMap((match) => match.lines);
    return (ordered.data ?? []).map((item) => {
      const mine = before.filter((line) => line.itemId === item.id);
      return { id: item.id, name: item.name, ordered: Number(item.quantity), orderRate: Number(item.rate), received: mine.length ? Number(mine[0].received) : null, billedBefore: Math.max(0, ...mine.map((line) => Number(line.billedToDate))) };
    });
  }, [ordered.data, earlier.data]);
  const draftOf = (item: OrderedLine): Draft => {
    const line = recorded.find((row) => row.item_id === item.id);
    return drafts[item.id] ?? { quantity: line ? formatMoneyInputValue(line.quantity) : '', rate: formatMoneyInputValue(line?.rate ?? item.orderRate) };
  };

  const entries: Record<string, { quantity: number; rate: number }> = {};
  const errors: Record<string, { quantity?: string; rate?: string }> = {};
  for (const item of items) {
    const draft = draftOf(item);
    if (draft.quantity.trim() === '') continue;
    const quantity = parseMoneyInputAtScale(draft.quantity.trim(), 3);
    const rate = parseMoneyInputAtScale(draft.rate.trim(), 2);
    if (quantity === null || quantity <= 0) errors[item.id] = { quantity: t('procurement:threeWayMatch.lines.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.') };
    else if (rate === null || rate < 0) errors[item.id] = { rate: t('procurement:threeWayMatch.lines.rateError', 'Enter a rate of 0 or more with at most 2 decimal places.') };
    else entries[item.id] = { quantity, rate };
  }
  const quantityPct = Number(settings.data?.quantityTolerancePct ?? 0);
  const amountPct = Number(settings.data?.amountTolerancePct ?? 0);
  const check = checkMatch({ items, entries, net: requestMoney(request).net, tolerance: { quantityPct, amountPct } });
  const invalid = Object.keys(errors).length > 0;
  const cleared = !invalid && check.filled === 0 && recorded.length > 0 && Object.keys(drafts).length > 0;
  const lines = items.flatMap((item): MatchLineInput[] => (entries[item.id] ? [{ item_id: item.id, ...entries[item.id] }] : []));

  useStepEntry(stepId, 'lines', {
    reason: invalid ? t('lines.correct', 'Correct the invoice lines') : cleared ? t('lines.atLeastOne', 'Keep at least one invoice line') : null,
    before: async () => {
      // An untouched form saves nothing, and neither do lines that are still empty.
      if (lines.length === 0 || sameLines(lines, savedRef.current)) return undefined;
      const now = await recordMatchLines.mutateAsync({ requestId: request.id, lines, seen });
      savedRef.current = lines;
      return { seen: now };
    },
  });

  const result = (line: LineResult): React.ReactNode => {
    switch (line.state) {
      case 'match': return <StatusBadge tone="positive">{t('lines.match', 'Match')}</StatusBadge>;
      case 'unknown': return <span className="text-muted-foreground">{t('lines.unknown', 'Checked when the invoice is made')}</span>;
      case 'empty': return <span className="text-muted-foreground">{t('lines.empty', 'Not filled in')}</span>;
      case 'differs': return <StatusBadge tone="danger">{line.reason === 'over_received' ? t('lines.overReceived', 'Exceeds received') : line.reason === 'over_ordered' ? t('lines.overOrdered', 'Exceeds order') : t('lines.priceVariance', 'Rate above order')}</StatusBadge>;
    }
  };
  const failed = ordered.isError || earlier.isError || settings.isError;
  const loading = ordered.isPending || earlier.isPending || settings.isPending;
  const ready = !failed && !loading;
  const set = (item: OrderedLine, patch: Partial<Draft>) => setDrafts((held) => ({ ...held, [item.id]: { ...draftOf(item), ...patch } }));
  const received = t('lines.received', 'Received');
  const billed = t('lines.billed', 'Billed');
  const rateLabel = t('lines.rate', 'Rate');
  const allMatch = check.filled > 0 && !check.held && Object.values(check.lines).every((line) => line.state === 'match' || line.state === 'empty');

  return (
    <>
      <RecordSection title={t('lines.title', 'Invoice lines')} flush data-testid="request-match-lines"
        subline={t('lines.help', 'Filled in from the supplier invoice. Compared with the order and the receipts, like an invoice that is recorded directly.')}
        footer={ready && items.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-control">
            <span className="text-muted-foreground">{t('lines.tolerance', 'Organisation tolerance: quantity {{quantity}}%, amount {{amount}}%', { quantity: formatNumberExact(quantityPct), amount: formatNumberExact(amountPct) })}</span>
            {check.differing > 0 ? <span className="flex items-center gap-2 font-medium text-destructive-text"><Icon name="alert" aria-hidden className="size-4" />{t('lines.differing', { count: check.differing, defaultValue_one: '{{count}} line does not match', defaultValue_other: '{{count}} lines do not match' })}</span>
              : check.amountDiffers ? <span className="flex items-center gap-2 font-medium text-destructive-text"><Icon name="alert" aria-hidden className="size-4" />{t('lines.amountDiffers', 'The lines do not add up to the amount before tax')}</span>
                : allMatch ? <span className="flex items-center gap-2 text-foreground"><Icon name="check" aria-hidden className="size-4 text-success" />{t('lines.allMatch', 'All lines match')}</span> : null}
          </div>) : undefined}>
        {failed ? <ListState variant="error" title={t('lines.loadError', 'The lines of the purchase could not be loaded.')} onRetry={() => { void ordered.refetch(); void earlier.refetch(); void settings.refetch(); }} />
          : loading ? <ListState variant="loading" rows={3} />
            : items.length === 0 ? <p className="px-4 pb-4 text-control text-muted-foreground">{t('lines.noItems', 'This purchase has no ordered items to compare with.')}</p>
              : <SheetLines layout={layout} columns={COLUMNS} cardColumns={CARD_COLUMNS} heads={[{ label: t('lines.item', 'Item') }, { label: received, numeric: true }, { label: billed, numeric: true }, { label: rateLabel, numeric: true }, { label: null }]}>
                  {items.map((item) => {
                    const draft = draftOf(item);
                    const name = (label: string) => (layout.grid ? `${label}, ${item.name}` : <>{label}<span className="sr-only">, {item.name}</span></>);
                    return (
                      <SheetLine key={item.id} data-testid={`request-match-line-${item.id}`}>
                        <div className="min-w-0 break-words text-control sheet-card:col-span-full">
                          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1"><span className="min-w-0 font-medium text-foreground">{item.name}</span>{!layout.grid && result(check.lines[item.id])}</div>
                          <span className="block tabular-nums text-muted-foreground">{t('lines.before', 'Ordered {{ordered}} · billed {{billed}}', { ordered: formatNumberExact(item.ordered), billed: formatNumberExact(item.billedBefore) })}</span>
                        </div>
                        <SheetFigure label={received} className="sheet-card:col-span-full sheet-card:flex-row sheet-card:items-center sheet-card:justify-between sheet-card:[&>span]:min-h-0">{item.received === null ? '—' : formatNumberExact(item.received)}</SheetFigure>
                        <NumberField id={`request-line-qty-${item.id}`} label={name(billed)} hideLabel={layout.grid} localeAware value={draft.quantity} onChange={(quantity) => set(item, { quantity })} error={errors[item.id]?.quantity} />
                        <NumberField id={`request-line-rate-${item.id}`} label={name(rateLabel)} hideLabel={layout.grid} localeAware value={draft.rate} onChange={(rate) => set(item, { rate })} error={errors[item.id]?.rate} />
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
