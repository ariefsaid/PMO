import { ComingSoonAction } from '@/src/components/blocks/ComingSoonAction';
import React, { useCallback, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Combobox, NumberField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { focusAfterRow, focusWrongInRow, handleInlineRowKeys } from '@/src/components/blocks/form/inlineRow';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useVendorOptions } from '@/src/hooks/useFkOptions';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { safeTrack, trackComingSoonClicked, trackJobStarted } from '@/src/lib/analytics';
import { currencySymbol, formatCurrency, formatDay, formatPercent, parseMoneyInputAtScale } from '@/src/lib/format';
import type { Tables } from '@/src/lib/supabase/database.types';
import { ProcurementFilesSubsection, type EmbeddedProcurementFile } from './ProcurementFilesSubsection';
import { useCommandIntentMap } from '@/src/hooks/useCommandIntent';
import type { CommandIntent } from '@/src/lib/repositories/types';

import { DataTable, type Column } from '@/src/components/templates/table';
/** The single add-quotation session key (BLOCK 2 — one intent per open form, not per submit). */
const ADD_QUOTE_INTENT_KEY = 'add-quotation';

// ---------------------------------------------------------------------------
// VendorQuotesTab — side-by-side bid comparison (Slice 3 / JTBD P2).
// Refactors QuotationsSection into a comparison view:
//   Vendor (VQ#) · Amount · Valid until · Select (gated)
//
// A11y: The attachment sub-section (ProcurementFilesSubsection) is rendered
// OUTSIDE any ARIA grid/table role — the component uses CSS grid for visual
// alignment only (no role="table"/role="row"/role="cell") to avoid the
// aria-required-children violation that arises when non-cell content is nested
// inside role="row" (C1 fix, axe critical).
//
// DB shape: procurement_quotations (snake_case rows consumed directly).
// Columns present:  vq_number, total_amount, valid_until, is_selected, vendor_id.
// Columns absent:   lead_time, payment_terms → omitted per plan.
// ---------------------------------------------------------------------------

type QuotationRow = Tables<'procurement_quotations'> & { files?: EmbeddedProcurementFile[] };

export interface VendorQuotesTabProps {
  quotations: QuotationRow[];
  /**
   * Id of the chosen quotation (PROC-004) — resolved centrally by the page.
   * Falls back to each row's own `is_selected` when null/omitted.
   */
  selectedId?: string | null;
  /** Add-quotation entry shown (sourcing role). */
  canAdd: boolean;
  /** Select-quote action offered (sourcing role AND PR is Vendor Quoted). */
  canSelect: boolean;
  onAdd: (input: {
    vendorId: string;
    totalAmount: number;
    receivedDate: string;
    /** BLOCK 2 (ADR-0058): the add-quote session's command identity — the SAME on every retry. */
    intent: CommandIntent;
  }) => Promise<unknown>;
  onSelect: (quotationId: string) => Promise<unknown>;
  onError: (err: unknown) => void;
  addBusy?: boolean;
  selectBusy?: boolean;
  /** The owning procurement id — threaded to each quotation's file sub-section. */
  procurementId: string;
  /** The owning procurement's ISO-4217 currency (FR-L10N-020) — the new-quotation
   *  form has no quote row of its own yet, so it takes the parent's. */
  currency: string;
  /** Whether file upload/archive affordances show on each quotation row (UX gate). */
  canManageFiles: boolean;
  /** Current user id stamped onto new file rows. */
  currentUserId: string | null;
  /**
   * Vendor name lookup (vendor_id → display name). Sourced from useVendorOptions
   * in the parent and passed down so no duplicate fetch. When a vendor_id is absent
   * from the map the VQ number is used as fallback primary text.
   */
  vendorMap?: Record<string, string>;
}

// ── Derived helpers ───────────────────────────────────────────────────────────

/** Resolve whether this row is the selected quote. Prefers the page-level
 *  resolved `selectedId`; falls back to the row's own `is_selected` flag. */
function isRowSelected(q: QuotationRow, selectedId: string | null | undefined): boolean {
  return selectedId != null ? q.id === selectedId : q.is_selected;
}

/** Sort quotations: selected first, then ascending total amount. */
function sortedQuotes(quotes: QuotationRow[], selectedId: string | null | undefined): QuotationRow[] {
  return [...quotes].sort((a, b) => {
    const aSelected = isRowSelected(a, selectedId);
    const bSelected = isRowSelected(b, selectedId);
    if (aSelected !== bSelected) return aSelected ? -1 : 1;
    return (a.total_amount ?? 0) - (b.total_amount ?? 0);
  });
}

/** Only compare two or more prices when every quote has a valid amount in the same currency. */
function lowestPrice(quotes: QuotationRow[]): number | null {
  if (quotes.length < 2 || !quotes[0].currency || quotes.some((q) =>
    q.currency !== quotes[0].currency || q.total_amount == null || !Number.isFinite(Number(q.total_amount)) || Number(q.total_amount) <= 0,
  )) return null;
  return Math.min(...quotes.map((q) => Number(q.total_amount)));
}

// ── Component ─────────────────────────────────────────────────────────────────

export const VendorQuotesTab: React.FC<VendorQuotesTabProps> = ({
  quotations,
  selectedId,
  canAdd,
  canSelect,
  onAdd,
  onSelect,
  onError,
  addBusy,
  selectBusy,
  procurementId,
  canManageFiles,
  currentUserId,
  vendorMap = {},
  currency,
}) => {
  const { t } = useTranslation(['common', 'procurement']);
  const maySeePrices = useMaySeePrices();
  const today = useOrgToday();
  const [adding, setAdding] = useState(false);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [total, setTotal] = useState('');
  const [totalError, setTotalError] = useState<string | undefined>(undefined);
  const [supplierError, setSupplierError] = useState<string | undefined>(undefined);
  const cardRef = useRef<HTMLDivElement>(null);
  const savingAdd = useRef(false);
  const addReasonId = useId();
  const [selectTarget, setSelectTarget] = useState<QuotationRow | null>(null);
  // BLOCK 2 (ADR-0058): ONE command identity per add-quote session. This component does not unmount
  // when the inline form closes, so the identity is keyed and released by `resetAdd` (the only exit
  // — a success or a deliberate Cancel). A failed submit leaves the form open and the SAME identity
  // in place, so the retry reconciles instead of creating a second quotation.
  const quoteIntents = useCommandIntentMap();

  const { data: vendorOptions } = useVendorOptions();
  const loadVendors = useCallback(
    async (): Promise<ComboboxOption[]> => vendorOptions ?? [],
    [vendorOptions],
  );

  const resetAdd = () => {
    quoteIntents.release(ADD_QUOTE_INTENT_KEY);
    setAdding(false);
    setVendorId(null);
    setTotal('');
    setTotalError(undefined);
    setSupplierError(undefined);
    focusAfterRow(() => cardRef.current?.querySelector<HTMLElement>('[data-testid="add-quotation"]'));
  };
  const supplierFirst = t('procurement:vendorQuotes.supplierFirst', 'Choose a supplier first');
  const addReason = !vendorId ? supplierFirst : !total.trim() ? t('procurement:vendorQuotes.totalFirst', 'Enter the quoted total first') : undefined;

  const submitAdd = async () => {
    if (savingAdd.current) return;
    if (!vendorId) {
      setSupplierError(supplierFirst);
      focusWrongInRow(() => cardRef.current, 'add');
      return;
    }
    // #684 (AC-PLC-009): the quote total is stored as numeric(14,2); one locale-aware scale-2 parse
    // both validates and produces the persisted number, so excess precision is refused, not rounded.
    const parsed = parseMoneyInputAtScale(total, 2);
    if (parsed === null || parsed <= 0) {
      setTotalError(t('procurement:quoteTotalInvalid', 'Quoted total must be greater than 0 with no more than 2 decimal places.'));
      focusWrongInRow(() => cardRef.current, 'add');
      return;
    }
    setTotalError(undefined);
    savingAdd.current = true;
    try {
      await onAdd({
        vendorId,
        totalAmount: parsed,
        receivedDate: today,
        intent: quoteIntents.intentFor(ADD_QUOTE_INTENT_KEY),
      });
      resetAdd();
    } catch (err) {
      onError(err);
    } finally {
      savingAdd.current = false;
    }
  };

  const confirmSelect = async () => {
    if (!selectTarget) return;
    const target = selectTarget;
    try {
      await onSelect(target.id);
      setSelectTarget(null);
    } catch (err) {
      onError(err);
      setSelectTarget(null);
    }
  };

  const sorted = sortedQuotes(quotations, selectedId);
  const selected = quotations.find((quote) => isRowSelected(quote, selectedId));

  const lowest = lowestPrice(quotations);

  return (
    <Card ref={cardRef} data-testid="vendor-quotes">
      <CardHead
        actions={
          canAdd && !adding && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)} data-testid="add-quotation">
              <Icon name="plus" width="1em" height="1em" />
              {t('procurement:vendorQuotes.add', 'Add quotation')}
            </Button>
          )
        }
      >
        {t('procurement:vendorQuotes.title', 'Bid comparison')}
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          {t('procurement:quotes.compareHint', 'Compare and select a supplier quote')}
        </span>
      </CardHead>

      {/* ── Empty state ─────────────────────────────────────────────────── */}
      {quotations.length === 0 && (
        <ListState
          variant="empty"
          title={t('procurementDetail.quotes.emptyTitle', 'No quotes recorded. Add a supplier quote to compare bids.')}
        />
      )}

      {/* ── Bid comparison rows ─────────────────────────────────────────── */}
      {quotations.length > 0 && (() => {
        const columns: Column<QuotationRow>[] = [
          {
            key: 'vendor', header: t('procurement:vendorQuotes.colSupplier', 'Supplier / Quote #'), kind: 'primary', size: 240, minSize: 180,
            primaryTitle: (q) => vendorMap[q.vendor_id] ?? q.vq_number ?? t('procurement:vendorQuotes.supplierQuote', 'Supplier quote'),
            cell: (q) => vendorMap[q.vendor_id] ?? q.vq_number ?? t('procurement:vendorQuotes.supplierQuote', 'Supplier quote'),
            secondaryCell: (q) => <span>{q.reference && <span className="mr-1">{q.reference}</span>}{q.vq_number}</span>,
          },
          { key: 'valueStatus', header: t('procurement:vendorQuotes.colValueStatus', 'Value status'), kind: 'status', size: 120, cell: (q) => <div className="flex flex-wrap gap-1">{isRowSelected(q, selectedId) && <StatusPill variant="won">{t('procurement:quoteComparison.selected', 'Selected')}</StatusPill>}{maySeePrices && lowest !== null && Number(q.total_amount) === lowest && <StatusPill variant="won">{t('procurement:quoteComparison.lowestPrice', 'Lowest price')}</StatusPill>}</div> },
          ...(maySeePrices ? [{ key: 'amount', header: t('procurement:vendorQuotes.colAmount', 'Amount'), kind: 'money' as const, align: 'num' as const, size: 140, minSize: 120, cell: (q: QuotationRow) => {
            const baseline = selected ? Number(selected.total_amount) : null;
            const differentCurrencies = selected && q.id !== selected.id && q.currency !== selected.currency;
            const difference = baseline !== null && !differentCurrencies && q.id !== selected?.id ? Number(q.total_amount) - baseline : null;
            return <div><span className="font-semibold">{formatCurrency(Number(q.total_amount), q.currency)}</span>{differentCurrencies && <span className="block text-muted-foreground">{t('procurement:vendorQuotes.differentCurrencies', 'Difference unavailable: different currencies.')}</span>}{difference !== null && <span className="block text-muted-foreground">{t('procurementRecord:quotes.vsChosen', 'vs chosen')}: {difference > 0 ? '+' : ''}{formatCurrency(difference, q.currency)}{baseline ? ` · ${difference > 0 ? '+' : ''}${formatPercent(difference / baseline, 1)}` : ''}</span>}</div>;
          } }] : []),
          { key: 'validUntil', keepWhenBlank: true, header: t('procurement:vendorQuotes.colValidUntil', 'Valid until'), kind: 'date', size: 120, cell: (q) => q.valid_until ? <span className="text-muted-foreground">{formatDay(q.valid_until)}</span> : '—' },
          { key: 'attachments', header: t('procurement:vendorQuotes.colAttachments', 'Attachments'), kind: 'text', size: 180, minSize: 140, cell: (q) => <ProcurementFilesSubsection phase="quotation" parentId={q.id} procurementId={procurementId} canWrite={canManageFiles} uploadedById={currentUserId} files={q.files} hideHeading /> },
          ...(canSelect ? [{ key: 'select', header: '', kind: 'select' as const, size: 84, minSize: 72, cell: (q: QuotationRow) => {
            const selectable = !isRowSelected(q, selectedId);
            return selectable ? <Button size="sm" variant="outline" onClick={() => { safeTrack(() => trackJobStarted('PUR-2')); setSelectTarget(q); }} aria-label={t('procurement:vendorQuotes.selectQuote', 'Select quote {{name}}', { name: vendorMap[q.vendor_id] ?? q.vq_number ?? '' }).trim()}>{t('procurement:vendorQuotes.select', 'Select')}</Button> : null;
          } }] : []),
        ];
        return <>
          <DataTable embedded rows={sorted} columns={columns} rowKey={(q) => q.id} tableId="procurement-vendor-quotes" accessibleName={t('procurement:vendorQuotes.tableName', 'Supplier bid comparison')} selectedKey={selectedId ?? undefined} />
        </>;
      })()}

      {/* ── Inline-add quotation entry ───────────────────────────────────── */}
      {adding && (
        <CardPad>
          <div
            className="flex flex-wrap items-end gap-3 rounded-[calc(var(--radius)-2px)] border border-border bg-secondary/35 p-3"
            data-testid="add-quotation-form"
            data-line-row="add"
            onKeyDown={(event) => handleInlineRowKeys(event, {
              busy: () => Boolean(addBusy) || savingAdd.current,
              onSave: () => void submitAdd(),
              onCancel: resetAdd,
            })}
          >
            <div className="min-w-[200px] flex-1">
              <Combobox searchSurface="vendor-picker" module="procurement"
                label={t('procurement:vendorQuotes.supplier', 'Supplier')}
                noun="vendor"
                required
                placeholder={t('procurement:vendorQuotes.selectSupplier', 'Select a supplier…')}
                value={vendorId}
                onChange={(v) => { setVendorId(v); setSupplierError(undefined); }}
                error={supplierError}
                loadOptions={loadVendors}
              />
            </div>
            <div className="w-[150px]">
              <NumberField
                label={t('procurement:vendorQuotes.quotedTotal', 'Quoted total')}
                required
                prefix={currencySymbol(currency)}
                value={total}
                onChange={(v) => {
                  setTotal(v);
                  setTotalError(undefined);
                }}
                error={totalError}
                localeAware
                placeholder="0"
              />
            </div>
            <ComingSoonAction size="sm"
              title={t('procurement:vendorQuotes.uploadSoon', 'File upload coming soon')}
              onClick={() => trackComingSoonClicked('vendor-quote-file-upload', 'procurement')}>
              <Icon name="doc" width="1em" height="1em" />
              {t('procurement:vendorQuotes.attachSoon', 'Attach file (coming soon)')}
            </ComingSoonAction>
            <span className="flex-1" />
            {addReason && <span id={addReasonId} className="self-center text-control text-muted-foreground">{addReason}</span>}
            <Button size="sm" variant="ghost" onClick={resetAdd}>
              {t('entityForm.cancel', 'Cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={Boolean(addReason)}
              aria-describedby={addReason ? addReasonId : undefined}
              loading={addBusy}
              onClick={() => void submitAdd()}
            >
              {t('procurement:vendorQuotes.add', 'Add quotation')}
            </Button>
          </div>
        </CardPad>
      )}

      {/* ── Select-quote confirm dialog ──────────────────────────────────── */}
      <ConfirmDialog
        open={!!selectTarget}
        tone="default"
        title={t('procurement:vendorQuotes.confirmTitle', 'Select this quote?')}
        description={t('procurement:vendorQuotes.confirmBody', 'The selected quote sets the procurement value and supplier. If it is above the approved amount, the procurement goes back for approval.')}
        confirmLabel={t('procurement:vendorQuotes.confirmLabel', 'Select quote')}
        loading={selectBusy}
        onConfirm={() => void confirmSelect()}
        onCancel={() => setSelectTarget(null)}
      />
    </Card>
  );
};

VendorQuotesTab.displayName = 'VendorQuotesTab';
