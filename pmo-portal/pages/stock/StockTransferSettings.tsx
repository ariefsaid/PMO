import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { useStockSettingDraft } from '@/src/components/stock/useStockSettingDraft';
import { ListState } from '@/src/components/blocks/ListState';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useStockItems } from '@/src/hooks/useStock';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { useTransferRefresh, useTransferSettings } from '@/src/hooks/useStockTransfers';
import { stockTransfersRepository as repo, type ProofRule } from '@/src/lib/repositories/stockTransfers';
import { useQueryClient } from '@tanstack/react-query';
import { ReservationSettings } from '@/src/components/stock/ReservationSettings';
import { DsrStockIssueSetting } from '@/src/components/stock/DsrStockIssueSetting';

const ruleOf = (tag: { proof_required?: string; paper_required: boolean }): ProofRule => (tag.proof_required as ProofRule | undefined) ?? (tag.paper_required ? 'paper' : 'none');

function ProofRow({ id, name, value, rules, deferred, readOnly, change }: { id: string; name: string; value: ProofRule; rules: { value: ProofRule; label: string }[]; deferred: boolean; readOnly: boolean; change: (fn: () => Promise<void>) => void }) {
  const qc = useQueryClient();
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const row = useStockSettingDraft(value, deferred && !readOnly, (v) => repo.settings.setTagProof(id, v), async () => { await qc.invalidateQueries({ queryKey: ['stock-tags'] }); });
  return <li><SelectField label={name} disabled={locked} value={row.value ?? value} error={row.error} onChange={(v) => deferred ? row.set(v as ProofRule) : change(() => repo.settings.setTagProof(id, v as ProofRule))} options={rules} /><SettingsChangedMark changed={row.dirty} /></li>;
}
function QualityRow({ id, name, checked, deferred, readOnly, change, trackDraft }: { trackDraft: (id: string, dirty: boolean) => void; id: string; name: string; checked: boolean; deferred: boolean; readOnly: boolean; change: (fn: () => Promise<void>) => void }) {
  const qc = useQueryClient();
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const row = useStockSettingDraft(checked, deferred && !readOnly, (v) => repo.settings.setItemQuality(id, v), async () => { await qc.invalidateQueries({ queryKey: ['stock-items'] }); });
  React.useEffect(() => {
    if (!row.dirty) return;
    trackDraft(id, true);
    return () => trackDraft(id, false);
  }, [id, row.dirty, trackDraft]);
  return <li><Checkbox label={name} disabled={locked} checked={row.value ?? checked} onChange={(v) => deferred ? row.set(v === true) : change(() => repo.settings.setItemQuality(id, v === true))}>{name}</Checkbox><SettingsChangedMark changed={row.dirty} />{row.error && <p role="alert">{row.error}</p>}</li>;
}

/** Admin: which proof counts per tag and which items need a quality check (#2690). One-step or two-step, and when proof is demanded, moved to the Stock module card in Administration (#2746). */
export const StockTransferSettings: React.FC<{ deferred?: boolean; readOnly?: boolean }> = ({ deferred = false, readOnly = false }) => {
  const { t } = useTranslation('stock');
  const settings = useTransferSettings();
  const twoStep = settings.data?.mode === 'two_step';
  // A mode save can finish before the item writes. Keep only unfinished rows available for retry.
  const [qualityDrafts, setQualityDrafts] = useState<Set<string>>(() => new Set());
  const trackDraft = React.useCallback((id: string, dirty: boolean) => {
    setQualityDrafts((previous) => {
      const next = new Set(previous);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const showQuality = twoStep || (deferred && qualityDrafts.size > 0);
  const [open, setOpen] = useState(false);
  // The tag rules and the quality list sit inside the closed panel: read them when it opens.
  const tags = useStockTags(false, open || deferred);
  const items = useStockItems(false, { enabled: (open || deferred) && showQuality });
  const errorText = useStockErrorText();
  const refresh = useTransferRefresh();
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const change = useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    onSuccess: async () => { setError(''); await refresh(); await qc.invalidateQueries({ queryKey: ['stock-tags'] }); await qc.invalidateQueries({ queryKey: ['stock-items'] }); },
    onError: (err) => setError(errorText(err)),
  });
  if (!settings.data) return null;
  const rules: ProofRule[] = twoStep ? ['none', 'paper', 'confirmation', 'either'] : ['none', 'paper'];
  return (
    <div className="my-3">
      {!deferred && <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{t('transferSettings.manage')}</Button>}
      {(open || deferred) && (
        <InsetSection className="mt-2 space-y-4" aria-label={t('transferSettings.manage')}>
          <ReservationSettings deferred={deferred} readOnly={readOnly} /><DsrStockIssueSetting deferred={deferred} readOnly={readOnly} />
          {(tags.isError || items.isError) && <ListState variant="error" title={t('transferSettings.loadError')} onRetry={() => { if (tags.isError) void tags.refetch(); if (items.isError) void items.refetch(); }} />}
          {(tags.data ?? []).length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('transferSettings.proofPerTag')}</h3>
              <ul className="space-y-2">{(tags.data ?? []).map((tag) => (
                <ProofRow key={tag.id} id={tag.id} name={tag.name} value={ruleOf(tag as never)} deferred={deferred} readOnly={readOnly} change={(fn) => change.mutate(fn)} rules={rules.filter((r) => r !== 'paper' || tag.zero_cost).map((r) => ({ value: r, label: t(`proof.rule.${r}`) }))} />))}</ul>
            </div>)}
          {showQuality && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('transferSettings.qualityItems')}</h3>
              <ul className="max-h-64 space-y-1 overflow-y-auto">{(items.data ?? []).filter((item) => twoStep || qualityDrafts.has(item.id)).map((i) => (
                <QualityRow trackDraft={trackDraft} key={i.id} id={i.id} name={`${i.code} - ${i.name}`} checked={(i as { needs_quality_check?: boolean }).needs_quality_check === true} deferred={deferred} readOnly={readOnly} change={(fn) => change.mutate(fn)} />))}</ul>
            </div>)}
          {error && <p role="alert">{error}</p>}
        </InsetSection>)}
    </div>
  );
};
