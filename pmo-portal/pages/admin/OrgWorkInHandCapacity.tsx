import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useRemoteStringDraft } from '@/src/hooks/useRemoteStringDraft';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useSetWorkInHandCapacity, useWorkInHandCapacity } from '@/src/hooks/useWorkInHand';
import { parseMoneyInput } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * Administration › Project setup › Monthly work capacity (M8, FR-M8-001).
 *
 * One organisation monthly production capacity in the organisation's currency. `null` (empty) is the default and
 * means months of work in hand is not computed until an Admin enters a positive capacity. Enforced in Postgres by
 * `organizations_update_work_in_hand_capacity` and the column grant (2530); this control mirrors that and is UX only.
 */
const OrgWorkInHandCapacity: React.FC = () => {
  const { t } = useTranslation('workInHand');
  const may = usePermission();
  const canManage = may('manage', 'workInHandCapacity');
  const orgCurrency = useOrgCurrency();
  const { toast } = useToast();
  const query = useWorkInHandCapacity();
  const mutation = useSetWorkInHandCapacity();
  const saved = query.data ?? null;
  const remoteDraft = useRemoteStringDraft({ remote: saved === null ? null : String(saved), isSuccess: query.isSuccess });
  const setDraft = remoteDraft.setDraft;
  const [error, setError] = useState<string | null>(null);
  const shown = remoteDraft.draft;

  const busy = useSettingsSaveBusy() || mutation.isPending;
  const trimmed = shown.trim();
  const parsedValue = trimmed === '' ? null : (parseMoneyInput(trimmed) ?? 'invalid');

  // Only the typed text is parsed here. The server refusal is the one copy of the capacity rule (positive, two decimals).
  const submit = async (raw: string | null) => {
    if (!canManage || !query.isSuccess || remoteDraft.remoteChanged) return;
    setError(null);
    const clean = raw?.trim() ?? '';
    const nextValue = clean === '' ? null : parseMoneyInput(clean);
    if (clean !== '' && nextValue === null) {
      setError(t('capacitySetting.invalid', 'Enter a valid amount.'));
      return;
    }
    try {
      await mutation.mutateAsync(nextValue);
      const normalized = nextValue === null ? null : String(nextValue);
      remoteDraft.acceptSaved(normalized);
      setDraft(normalized ?? '');
      if (!shared) toast(t('capacitySetting.saved', 'Monthly work capacity saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
      if (shared) throw err;
    }
  };

  const shared: boolean = useSettingsSaveEntry({
    dirty: remoteDraft.dirty,
    invalid: !canManage || !query.isSuccess || parsedValue === 'invalid' || remoteDraft.remoteChanged,
    busy: mutation.isPending,
    save: () => submit(trimmed),
    reset: () => { remoteDraft.reload(); setError(null); },
  });

  if (!canManage) return remoteDraft.dirty && shared
    ? <p role="status">{t('capacitySetting.draftHeld', 'Your monthly capacity draft is kept. Reset it or resume editing when access returns.')}</p>
    : null;

  return (
    <section id="work-in-hand-capacity" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="work-in-hand-capacity-heading">
      <div>
      <h2 id="work-in-hand-capacity-heading" className="text-group font-semibold tracking-[-0.01em]">
        {t('capacitySetting.title', 'Monthly work capacity')}
      </h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">
        {t(
          'capacitySetting.helper',
          'Monthly production capacity in {{currency}}, used to divide work in hand into months. Leave it empty if no capacity is set yet.',
          { currency: orgCurrency },
        )}
      </p>
      </div><div className="min-w-0">
      {query.isError ? (
        <div className="mt-3">
          <ListState
            variant="error"
            title={t('capacitySetting.loadError', 'Monthly work capacity could not be loaded.')}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : (
        <>
        {remoteDraft.remoteChanged && <div role="status"><p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p><Button variant="outline" size="sm" disabled={busy} onClick={remoteDraft.reload}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button></div>}
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => { event.preventDefault(); if (!shared && query.isSuccess && !busy) void submit(trimmed); }}
        >
          <TextField
            label={t('capacitySetting.label', 'Monthly capacity ({{currency}})', { currency: orgCurrency })}
            value={shown}
            inputMode="decimal"
            onChange={(value) => { setDraft(value); setError(null); }}
            disabled={busy || !query.isSuccess}
          />
          {!shared && <Button type="submit" variant="primary" disabled={mutation.isPending || parsedValue === saved || remoteDraft.remoteChanged || !query.isSuccess}>
            {t('capacitySetting.save', 'Save capacity')}
          </Button>}
          {saved !== null && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || !query.isSuccess}
              onClick={() => { setDraft(''); setError(null); if (!shared) void submit(null); }}
            >
              {t('capacitySetting.clear', 'Clear capacity')}
            </Button>
          )}
        </form>
        </>
      )}
      {shared && parsedValue === 'invalid' && <FieldError>{t('capacitySetting.invalid', 'Enter a valid amount.')}</FieldError>}
      {error && <FieldError id="work-in-hand-capacity-error">{error}</FieldError>}
      <p className="mt-2 text-control text-muted-foreground" role="status">
        {saved === null
          ? t('capacitySetting.empty', 'Not set: months of work in hand is not calculated until a monthly capacity is entered.')
          : t('capacitySetting.active', 'Months of work in hand divides {{currency}} work in hand by this monthly capacity.', { currency: orgCurrency })}
      </p></div>
    </section>
  );
};

export default OrgWorkInHandCapacity;
