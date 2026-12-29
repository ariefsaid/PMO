import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useId, useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { Switch } from '@/src/components/blocks/Switch';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { parseMoneyInputAtScale } from '@/src/lib/format';
import type { ThreeWayMatchSettings } from '@/src/lib/db/threeWayMatch';
import { useSaveThreeWayMatchSettingsGuarded, useThreeWayMatchHeldCount, useThreeWayMatchSettings } from '@/src/hooks/useMatchSettingsAndLines';

const parseTolerance = (raw: string): number | null => {
  const n = parseMoneyInputAtScale(raw.trim(), 2);
  return n !== null && n >= 0 && n <= 100 ? n : null;
};

/**
 * #2634 (FR-TWM-010/015, D-TWM-10/15): the organisation's three-way match — on or off, and the quantity and amount
 * tolerance. Anyone who can open Administration sees the saved setting; only an Admin changes it. UX gate only:
 * `set_three_way_match_settings` is the authority (Admin only, audited). Off until an Admin saves it. Switching it off
 * releases every held bill, so the screen names how many are held now before the Admin saves.
 */
export default function OrgThreeWayMatch() {
  const { t } = useTranslation();
  const canManage = usePermission()('manage', 'threeWayMatchSettings');
  const labelId = useId();
  const query = useThreeWayMatchSettings();
  const save = useSaveThreeWayMatchSettingsGuarded();
  const saved = query.data ?? null;
  const [draft, setDraft] = useState<{ enabled?: boolean; quantity?: string; amount?: string; originalQuantity?: number; originalAmount?: number; baseline?: ThreeWayMatchSettings | null }>({});
  const [tried, setTried] = useState(false);
  const enabled = draft.enabled ?? (saved?.enabled === true);
  const quantity = draft.quantity ?? String(Number(saved?.quantityTolerancePct ?? 0));
  const amount = draft.amount ?? String(Number(saved?.amountTolerancePct ?? 0));
  const busy = useSettingsSaveBusy() || save.isPending;
  const clearDraft = () => { setDraft({}); setTried(false); };

  const heldCount = useThreeWayMatchHeldCount(canManage && saved?.enabled === true);
  const switchingOff = saved?.enabled === true && !enabled;
  const held = heldCount.data;
  const countUnavailable = switchingOff && (heldCount.isPending || heldCount.isError || held === undefined);
  const qtyValue = parseTolerance(quantity);
  const amtValue = parseTolerance(amount);
  const toleranceError = t('procurement:threeWayMatchSettings.toleranceError', 'Enter a percentage from 0 to 100 with at most 2 decimal places.');
  const stale = save.error && 'code' in save.error && save.error.code === 'three-way-match-stale';
  const baselineChanged = draft.baseline !== undefined && ((draft.baseline === null) !== (saved === null)
    || (draft.baseline?.enabled === true) !== (saved?.enabled === true));
  const switchSnapshotChanged = draft.enabled !== undefined && draft.baseline !== undefined && (
    Number(draft.baseline?.quantityTolerancePct ?? 0) !== Number(saved?.quantityTolerancePct ?? 0)
    || Number(draft.baseline?.amountTolerancePct ?? 0) !== Number(saved?.amountTolerancePct ?? 0));
  const snapshotStale = Boolean(stale) || baselineChanged || switchSnapshotChanged;
  const dirty = snapshotStale || enabled !== (saved?.enabled === true) || qtyValue !== Number(saved?.quantityTolerancePct ?? 0) || amtValue !== Number(saved?.amountTolerancePct ?? 0);
  const savedQuantity = Number(saved?.quantityTolerancePct ?? 0);
  const savedAmount = Number(saved?.amountTolerancePct ?? 0);
  const conflict = snapshotStale || (draft.originalQuantity !== undefined && draft.originalQuantity !== savedQuantity && qtyValue !== savedQuantity)
    || (draft.originalAmount !== undefined && draft.originalAmount !== savedAmount && amtValue !== savedAmount);
  const saveError = save.isError && !stale ? classifyMutationError(save.error, {
    '42501': t('procurement:threeWayMatchSettings.refusedRole', 'Only an Admin can change the three-way match.'),
  }) : null;

  const reset = () => { clearDraft(); save.reset(); };
  const shared = useSettingsSaveEntry(canManage || dirty ? {
    dirty, busy: save.isPending,
    invalid: !canManage || conflict || query.isPending || query.isError || countUnavailable || qtyValue === null || amtValue === null,
    reset,
    save: async () => {
      if (!canManage || conflict || qtyValue === null || amtValue === null || countUnavailable || query.isError || query.isPending) return;
      await save.mutateAsync({ expected: draft.enabled !== undefined ? draft.baseline ?? null : saved, enabled, quantityTolerancePct: qtyValue, amountTolerancePct: amtValue });
      clearDraft();
    },
  } : null);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (shared || !canManage || busy) return;
    setTried(true);
    if (!canManage || conflict || qtyValue === null || amtValue === null || countUnavailable) return;
    save.reset();
    save.mutate({ expected: draft.enabled !== undefined ? draft.baseline ?? null : saved, enabled, quantityTolerancePct: qtyValue, amountTolerancePct: amtValue }, { onSuccess: clearDraft });
  };

  return (
    <section id="org-three-way-match" tabIndex={-1} aria-labelledby="three-way-match-heading" data-testid="org-three-way-match">
      <h2 id="three-way-match-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">
        {t('procurement:threeWayMatchSettings.heading', 'Three-way match')}
      </h2>
      <div className="mt-3 max-w-md">
        {query.isError ? <ListState variant="error" title={t('procurement:threeWayMatchSettings.loadError', 'The three-way match setting could not be loaded.')} onRetry={() => void query.refetch()} />
          : query.isPending ? <ListState variant="loading" rows={3} />
          : (
            <form onSubmit={onSubmit} noValidate className="space-y-3">
              <label className={cn('flex min-h-11 items-start gap-3 py-1.5 text-control', canManage ? 'cursor-pointer' : 'cursor-default')}>
                <Switch checked={enabled} onChange={(enabled) => {
                  const changed = enabled !== ((draft.baseline === undefined ? saved : draft.baseline)?.enabled === true);
                  const next = { ...draft, enabled: changed ? enabled : undefined };
                  setDraft(next.enabled === undefined && next.quantity === undefined && next.amount === undefined ? {} : { ...next, baseline: draft.baseline === undefined ? saved : draft.baseline });
                }} labelledBy={labelId} disabled={!canManage || busy} className="mt-0.5" />
                <span className="min-w-0">
                  <span id={labelId} className="block font-medium">{t('procurement:threeWayMatchSettings.switch', 'Check vendor bills against the order and receipts before payment')}</span>
                  <span className="block text-muted-foreground">{t('procurement:threeWayMatchSettings.switchHelp', 'Bills recorded before you switch this on are not matched.')}</span>
                </span>
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <NumberField id="twm-quantity-tolerance" label={t('procurement:threeWayMatchSettings.quantityTolerance', 'Quantity tolerance (%)')}
                  value={quantity} onChange={(quantity) => {
                    const changed = quantity !== String(savedQuantity);
                    const next = { ...draft, quantity: changed ? quantity : undefined,
                      originalQuantity: changed ? draft.originalQuantity ?? savedQuantity : undefined };
                    setDraft(next.enabled === undefined && next.quantity === undefined && next.amount === undefined ? {} : { ...next, baseline: draft.baseline === undefined ? saved : draft.baseline });
                  }} disabled={!canManage || busy}
                  error={(tried || shared) && qtyValue === null ? toleranceError : undefined}
                  helper={t('procurement:threeWayMatchSettings.quantityHelp', 'How far billed quantity may exceed received or ordered quantity.')} />
                <NumberField id="twm-amount-tolerance" label={t('procurement:threeWayMatchSettings.amountTolerance', 'Amount tolerance (%)')}
                  value={amount} onChange={(amount) => {
                    const changed = amount !== String(savedAmount);
                    const next = { ...draft, amount: changed ? amount : undefined,
                      originalAmount: changed ? draft.originalAmount ?? savedAmount : undefined };
                    setDraft(next.enabled === undefined && next.quantity === undefined && next.amount === undefined ? {} : { ...next, baseline: draft.baseline === undefined ? saved : draft.baseline });
                  }} disabled={!canManage || busy}
                  error={(tried || shared) && amtValue === null ? toleranceError : undefined}
                  helper={t('procurement:threeWayMatchSettings.amountHelp', 'How far a rate or the bill total may exceed the order.')} />
              </div>
              {switchingOff && (heldCount.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void heldCount.refetch()} /> : heldCount.isPending ? <ListState variant="loading" rows={1} /> : null)}
              {switchingOff && held !== undefined && held > 0 && (
                <p role="status" data-testid="three-way-match-held-notice" className="text-control text-warning-foreground">
                  {t('procurement:threeWayMatchSettings.heldNotice', { count: held, defaultValue_one: '{{count}} bill is held now. Switching the match off releases its hold.', defaultValue_other: '{{count}} bills are held now. Switching the match off releases their holds.' })}
                </p>
              )}
              {conflict && <div role="alert" className="text-control text-destructive-text">
                {snapshotStale ? t('procurement:threeWayMatchSettings.stale', 'The match rule changed before you saved. Reset to review the latest settings.')
                  : t('procurement:threeWayMatchSettings.conflict', 'A saved tolerance changed. Reset to see the latest values before editing again.')}
                {!shared && <Button type="button" onClick={reset}>{t('procurement:threeWayMatchSettings.resetDraft', 'Reset')}</Button>}
              </div>}
              {canManage
                ? !shared && <Button type="submit" variant="primary" disabled={!dirty || conflict || save.isPending || countUnavailable} loading={save.isPending}>{t('procurement:threeWayMatchSettings.save', 'Save')}</Button>
                : <AdminOnlyNotice className="text-control text-muted-foreground">{t('procurement:gates.onlyAdmin', 'Only an Admin can change this.')}</AdminOnlyNotice>}
              <p role="status" className="min-h-5 text-control text-muted-foreground">
                {!shared && save.isSuccess && !dirty ? t('procurement:threeWayMatchSettings.saved', 'Saved') : ''}
              </p>
              {saveError && <FieldError>{saveError.detail || saveError.headline}</FieldError>}
            </form>
          )}
      </div>
    </section>
  );
}
