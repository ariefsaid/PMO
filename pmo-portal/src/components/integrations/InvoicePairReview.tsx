import { Table } from '@/src/components/shadcn/table';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import { formatCurrency, formatDay } from '@/src/lib/format';
import type { AcceptedInvoicePair, InvoicePairProposal, UnpairedReason } from '@/src/lib/db/revenue';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { externalDomainOwnershipKey } from '@/src/hooks/approvalsQueryKeys';
import { AppError } from '@/src/lib/appError';

/**
 * ECA-5 (#1602, AC-ECA-030): PMO invoices that are the same invoice the ERP already holds. One bulk accept makes
 * each sale count once, as the ERP copy; nothing is paired until a person confirms. Self-hiding: renders nothing for a
 * role that cannot pair, while the ERP does not own revenue, or when there is nothing to review.
 */
export function InvoicePairReview({ orgId }: { orgId?: string }) {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canPair = may('pair_invoices', 'salesInvoice');
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [undoing, setUndoing] = useState<AcceptedInvoicePair | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Proposals and unpaired invoices exist only while an ERP owns revenue (the server returns nothing otherwise), so skip those two
  // once ownership has loaded without it. Same key as the app-shell ownership read: a cache hit, no extra request. A failed
  // ownership read reads them anyway, as before. Accepted pairs stay undoable after a release (0498 §10), so they always read.
  const ownership = useQuery({
    queryKey: externalDomainOwnershipKey(orgId),
    queryFn: () => repositories.externalDomainOwnership.listOwn(),
    enabled: Boolean(orgId && canPair),
  });
  const pairingOpen = Boolean(orgId && canPair && !ownership.isPending
    && (ownership.isError || ownership.data?.some((row) => row.domain === 'revenue')));
  const enabled = Boolean(orgId && canPair);
  const proposals = useQuery({
    queryKey: ['invoicePairs', 'propose', orgId],
    queryFn: () => repositories.revenue.proposeInvoicePairs(),
    enabled: pairingOpen, retry: false,
  });
  const unpaired = useQuery({
    queryKey: ['invoicePairs', 'unpaired', orgId],
    queryFn: () => repositories.revenue.listUnpairedNativeInvoices(),
    enabled: pairingOpen, retry: false,
  });
  const accepted = useQuery({
    queryKey: ['invoicePairs', 'accepted', orgId],
    queryFn: () => repositories.revenue.listAcceptedInvoicePairs(),
    enabled, retry: false,
  });

  if (!canPair) return null;
  // Ignore pairing data cached from an ERP era once the gate closes (no stale "Count each once" button).
  const rows = pairingOpen ? proposals.data ?? [] : [];
  const clear = rows.filter((r) => !r.ambiguous);
  const ambiguous = rows.filter((r) => r.ambiguous);
  const stillPmo = pairingOpen ? unpaired.data ?? [] : [];
  const allAccepted = accepted.isError ? [] : accepted.data ?? [];
  // A refresh may change or remove the pair while its confirmation is open.
  const currentUndoing = allAccepted.find((pair) => pair.pmoInvoiceId === undoing?.pmoInvoiceId) ?? null;
  // Keep cancelled ERP documents separate from the completed list.
  const cancelledPairs = allAccepted.filter((d) => d.erpCancelled === true);
  const unknownPairs = allAccepted.filter((d) => d.erpCancelled == null);
  const done = allAccepted.filter((d) => d.erpCancelled === false);
  // A failed read is never shown as an empty or complete list: unresolved duplicates would vanish while totals double count.
  const failed = [
    { query: proposals, text: t('invoicePairs.loadFailed.propose', 'The matching invoices could not be loaded.') },
    { query: unpaired, text: t('invoicePairs.loadFailed.unpaired', 'The invoices still counted as PMO invoices could not be loaded.') },
    { query: accepted, text: t('invoicePairs.loadFailed.accepted', 'The invoices that already count once could not be loaded.') },
  ].filter((f) => f.query.isError && (pairingOpen || f.query === accepted));
  if (allAccepted.some((pair) => pair.lifecycleReadFailed)) {
    failed.push({ query: accepted, text: t('invoicePairs.loadFailed.lifecycle', 'Could not load ERP invoice status. Review the pairs below.') });
  }
  if (clear.length + ambiguous.length + stillPmo.length + cancelledPairs.length + unknownPairs.length + done.length + failed.length === 0 && !notice) return null;

  const money = (amount: number, currency: string) => formatCurrency(amount, currency);
  const reasonText: Record<UnpairedReason, string> = {
    'no-match': t('invoicePairs.reason.noMatch', 'No matching ERP invoice'),
    'ambiguous': t('invoicePairs.reason.ambiguous', 'More than one ERP invoice matches'),
    'has-receipt': t('invoicePairs.reason.hasReceipt', 'PMO already recorded a payment on this invoice'),
    'project-differs': t('invoicePairs.reason.projectDiffers', 'The ERP invoice is on a different project or work order'),
  };
  const countLabel = (n: number) => n === 1
    ? t('invoicePairs.countOne', '1 invoice')
    : t('invoicePairs.countOther', '{{count}} invoices', { count: n });

  // Every figure that sums invoices moves when a pair is accepted or undone.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['invoicePairs'] });
    void qc.invalidateQueries({ queryKey: ['salesInvoices'] });
    void qc.invalidateQueries({ queryKey: ['project-finances'] });
  };

  const accept = async () => {
    setSaving(true);
    setError(null);
    try {
      const applied = await repositories.revenue.acceptInvoicePairs(
        clear.map((r) => ({ pmoInvoiceId: r.pmoInvoiceId, erpInvoiceId: r.erpInvoiceId })),
      );
      setNotice(applied === 1
        ? t('invoicePairs.doneOne', '1 invoice now counts once.')
        : t('invoicePairs.doneOther', '{{count}} invoices now count once.', { count: applied }));
    } catch (e) {
      const detail = e instanceof AppError ? e.details : undefined;
      setError(detail === 'pair-not-eligible' || detail === 'already-paired' || detail === 'pair-not-found'
        ? t('invoicePairs.failedStale', 'No invoice was changed. A pair is no longer a clear match; the list has been reloaded. Review it and try again.')
        : t('invoicePairs.failed', 'No invoice was changed. The list may be out of date; it has been reloaded. Try again.'));
    } finally {
      setSaving(false);
      setConfirming(false);
      refresh();
    }
  };

  const undo = async () => {
    if (!currentUndoing?.erpLifecycle) return;
    const reviewed = { ...currentUndoing, erpLifecycle: currentUndoing.erpLifecycle };
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await repositories.revenue.compareAndUnpairInvoice(reviewed);
      setNotice(t('invoicePairs.undoDone', '{{number}} counts on its own again.', { number: reviewed.pmoNumber ?? '—' }));
    } catch (e) {
      setError(e instanceof AppError && e.details === 'pair-changed'
        ? t('invoicePairs.undoChanged', 'The pair or ERP status changed. Review the refreshed information and try again.')
        : t('invoicePairs.undoFailed', 'Nothing was changed. The pair may already be undone; the list has been reloaded.'));
    } finally {
      setSaving(false);
      setUndoing(null);
      refresh();
    }
  };

  const th = 'px-2 py-1.5 text-left text-control font-medium text-muted-foreground';
  const td = 'px-2 py-1.5 align-top';
  return (
    <section id='invoice-pairs' className='panel-card mb-[var(--space-panel-gap)] min-w-0 space-y-4 p-[var(--panel-inset)] text-sm' aria-labelledby='invoice-pairs-title'>
      <div>
        <h2 id='invoice-pairs-title' className='font-medium'>
          {t('invoicePairs.title', 'Invoices on both sides')}
        </h2>
        <p className='mt-1 text-muted-foreground'>
          {t('invoicePairs.intro', 'Some invoices PMO raised are also in your ERP. Count each sale once, as the ERP copy. The PMO copy stays on record, linked to it, and stops adding to revenue and receivables.')}
        </p>
      </div>

      {notice && <p role='status' className='font-medium'>{notice}</p>}
      {error && <p role='alert' className='text-destructive-text'>{error}</p>}
      {failed.map((f) => (
        <ListState key={f.text} variant='error' quiet title={f.text} retryLabel={t('invoicePairs.retry', 'Retry')} onRetry={() => void f.query.refetch()} />
      ))}

      {clear.length > 0 && (
        <div>
          <Table scrollLabel={countLabel(clear.length)} className='w-full border-collapse text-[length:inherit]'>
            <thead>
              <tr>
                <th scope="col" className={th}>{t('invoicePairs.col.pmo', 'PMO invoice')}</th>
                <th scope="col" className={th}>{t('invoicePairs.col.erp', 'ERP invoice')}</th>
                <th scope="col" className={th}>{t('invoicePairs.col.customer', 'Customer')}</th>
                <th scope="col" className={`${th} text-right tabular tabular-nums`}>{t('invoicePairs.col.amount', 'Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {clear.map((r) => <PairRow key={`${r.pmoInvoiceId}:${r.erpInvoiceId}`} row={r} money={money} td={td} />)}
            </tbody>
          </Table>
          <div className='mt-3'>
            <Button size='sm' onClick={() => setConfirming(true)}>
              {t('invoicePairs.acceptAll', 'Count each once')}
            </Button>
          </div>
        </div>
      )}

      {ambiguous.length > 0 && (
        <section aria-label={t('invoicePairs.needsDecision', 'Needs a decision')}>
          <h3 className='font-medium'>{t('invoicePairs.needsDecision', 'Needs a decision')}</h3>
          <p className='mt-1 text-muted-foreground'>
            {t('invoicePairs.needsDecisionHelp', 'These match more than one invoice. Open them in the ERP to tell them apart; PMO will not choose for you.')}
          </p>
          <ul className='mt-2 divide-y divide-border'>
            {ambiguous.map((r) => (
              <li key={`${r.pmoInvoiceId}:${r.erpInvoiceId}`} className='py-1.5'>
                {r.pmoNumber ?? '—'} → {r.erpNumber ?? '—'} · {money(r.amount, r.currency)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {stillPmo.length > 0 && (
        <section aria-label={t('invoicePairs.stillPmo', 'Still counted as PMO invoices')}>
          <h3 className='font-medium'>{t('invoicePairs.stillPmo', 'Still counted as PMO invoices')}</h3>
          <ul className='mt-2 divide-y divide-border'>
            {stillPmo.map((u) => (
              <li key={u.invoiceId} className='flex flex-wrap justify-between gap-2 py-1.5'>
                <span>{u.pmoNumber ?? '—'} · {u.customerName ?? '—'} · {u.invoiceDate ? formatDay(u.invoiceDate) : '—'} · {money(u.amount, u.currency)}</span>
                <span className='text-muted-foreground'>{reasonText[u.reason]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cancelledPairs.length > 0 && (
        <section aria-label={t('invoicePairs.erpCancelled.title', 'ERP invoice cancelled')}>
          <h3 className='font-medium'>{t('invoicePairs.erpCancelled.title', 'ERP invoice cancelled')}</h3>
          <p className='mt-1 text-muted-foreground'>
            {t('invoicePairs.erpCancelled.help', 'The cancelled ERP copy and the paired PMO copy are excluded from the project invoice total. If the sale still stands, undo the pair. If the sale was cancelled, leave it paired.')}
          </p>
          <ul className='mt-2 divide-y divide-border'>
            {cancelledPairs.map((d) => (
              <li key={d.pmoInvoiceId} className='flex flex-wrap items-center justify-between gap-2 py-1.5'>
                <span>
                  <span>{d.pmoNumber ?? '—'}</span>
                  <span className='text-muted-foreground'>
                    {' · '}{t('invoicePairs.erpCancelled.row', 'ERP invoice {{number}} was cancelled', { number: d.erpNumber ?? '—' })}
                    {' · '}{money(d.amount, d.currency)}
                  </span>
                </span>
                <Button
                  size='sm' variant='outline'
                  aria-label={t('invoicePairs.undoFor', 'Undo {{number}}', { number: d.pmoNumber ?? '—' })}
                  onClick={() => setUndoing(d)}
                >
                  {t('invoicePairs.undo', 'Undo')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {unknownPairs.length > 0 && (
        <section aria-label={t('invoicePairs.erpUnknown.title', 'ERP invoice status unknown')}>
          <h3 className='font-medium'>{t('invoicePairs.erpUnknown.title', 'ERP invoice status unknown')}</h3>
          <p className='mt-1 text-muted-foreground'>{t('invoicePairs.erpUnknown.help', 'The ERP invoice status could not be confirmed. Review the pair before deciding whether to undo it.')}</p>
          <ul className='mt-2 divide-y divide-border'>
            {unknownPairs.map((d) => (
              <li key={d.pmoInvoiceId} className='flex flex-wrap items-center justify-between gap-2 py-1.5'>
                <span>{d.pmoNumber ?? '—'} · {d.erpNumber ?? '—'} · {money(d.amount, d.currency)}</span>
                <Button size='sm' variant='outline' aria-label={t('invoicePairs.undoFor', 'Undo {{number}}', { number: d.pmoNumber ?? '—' })} onClick={() => setUndoing(d)}>{t('invoicePairs.undo', 'Undo')}</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {done.length > 0 && (
        <details>
          <summary className='cursor-pointer'>
            {done.length === 1
              ? t('invoicePairs.alreadyOne', '1 invoice already counts once')
              : t('invoicePairs.alreadyOther', '{{count}} invoices already count once', { count: done.length })}
          </summary>
          <ul className='mt-2 divide-y divide-border'>
            {done.map((d) => (
              <li key={d.pmoInvoiceId} className='flex flex-wrap items-center justify-between gap-2 py-1.5'>
                <span>
                  <span>{d.pmoNumber ?? '—'}</span>
                  <span className='text-muted-foreground'> · {t('invoicePairs.countedAs', 'counted as ERP invoice {{number}}', { number: d.erpNumber ?? '—' })} · {money(d.amount, d.currency)}</span>
                </span>
                <Button
                  size='sm' variant='ghost'
                  aria-label={t('invoicePairs.undoFor', 'Undo {{number}}', { number: d.pmoNumber ?? '—' })}
                  onClick={() => setUndoing(d)}
                >
                  {t('invoicePairs.undo', 'Undo')}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmDialog
        open={currentUndoing !== null}
        title={t('invoicePairs.undoTitle', 'Count {{number}} on its own again?', { number: currentUndoing?.pmoNumber ?? '—' })}
        description={currentUndoing != null && !currentUndoing.erpLifecycle
          ? t('invoicePairs.undoNeedsLifecycle', 'Retry loading the ERP invoice status before undoing this pair.')
          : currentUndoing != null && currentUndoing.erpCancelled == null
          ? t('invoicePairs.undoBodyUnknown', 'The ERP invoice status could not be confirmed. Undo may restore {{number}} while the ERP copy is still counted, so the sale may be counted twice.', { number: currentUndoing.pmoNumber ?? '—' })
          : currentUndoing?.erpCancelled
          ? t('invoicePairs.undoBodyCancelled', 'ERP invoice {{erp}} is cancelled. Undo the pair to count {{number}} on its own again.', { number: currentUndoing.pmoNumber ?? '—', erp: currentUndoing.erpNumber ?? '—' })
          : t('invoicePairs.undoBody', 'The PMO invoice goes back into revenue and receivables. The ERP invoice {{erp}} stays, so if both count, the sale shows twice until you pair them again.', { erp: currentUndoing?.erpNumber ?? '—' })}
        confirmLabel={t('invoicePairs.undo', 'Undo')}
        confirmDisabled={!currentUndoing?.erpLifecycle}
        loading={saving}
        onConfirm={() => void undo()}
        onCancel={() => setUndoing(null)}
      />
      <ConfirmDialog
        open={confirming}
        title={t('invoicePairs.confirmTitle', 'Count these invoices once?')}
        description={t('invoicePairs.confirmBody', 'Count {{what}} once, as the ERP copy?', { what: countLabel(clear.length) })}
        confirmLabel={t('invoicePairs.confirmAction', 'Count once')}
        loading={saving}
        confirmDisabled={clear.length === 0}
        onConfirm={() => void accept()}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}

function PairRow({ row, money, td }: { row: InvoicePairProposal; money: (a: number, c: string) => string; td: string }) {
  return (
    <tr className='border-t border-border'>
      <td className={td}>{row.pmoNumber ?? '—'}</td>
      <td className={td}>{row.erpNumber ?? '—'}</td>
      <td className={td}>{row.customerName ?? '—'}</td>
      <td className={`${td} text-right tabular-nums`}>{money(row.amount, row.currency)}</td>
    </tr>
  );
}
