import React, { useState } from 'react';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FieldError } from '@/src/components/blocks/form';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { usePerformanceSettings, useSavePerformanceSettings } from '@/src/hooks/useWorkOrderPerformance';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { bandsValid } from '@/src/lib/workOrderPerformance';
import { normalizeTypedDecimal } from '@/src/lib/format';

/** Parses a band typed in the viewer's number convention (0,9 in Indonesian, 0.9 in English); null when it is not a number in that convention. */
function parseBand(raw: string): number | null {
  const plain = raw.trim() === '' ? null : normalizeTypedDecimal(raw.trim(), 6);
  return plain === null ? null : Number(plain);
}

/**
 * Admin control for the cost and schedule performance panels (#2597): the two reading limits (OD-SCOPE-2: limits are settings, not
 * code). The panels are on for everyone (#2746) and hidden with the Site day module.
 */
const OrgPerformanceIndicesCard: React.FC = () => {
  const org = useOptionalOrgId();
  return <PerformanceLimits key={org} />;
};

function PerformanceLimits() {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canManage = may('manage', 'orgPerformanceIndices');
  const { toast } = useToast();
  const query = usePerformanceSettings();
  const save = useSavePerformanceSettings();
  const busy = useSettingsSaveBusy() || save.isPending;
  const [draft, setDraft] = useState<{ low?: string; high?: string }>({});
  const [failure, setFailure] = useState('');
  const bands = query.data?.bands;
  const low = draft.low ?? unitCostFieldText(bands?.low ?? '');
  const high = draft.high ?? unitCostFieldText(bands?.high ?? '');
  const lowN = parseBand(low);
  const highN = parseBand(high);
  const valid = bandsValid(lowN, highN);
  const lowChanged = draft.low !== undefined && lowN !== Number(bands?.low);
  const highChanged = draft.high !== undefined && highN !== Number(bands?.high);
  const dirty = lowChanged || highChanged;

  const edit = (key: 'low' | 'high', value: string) => {
    setFailure('');
    setDraft(previous => ({ ...previous, [key]: value }));
  };
  const reset = () => { setDraft({}); setFailure(''); };
  const onSave = async () => {
    if (!canManage || query.isError || !bands || !valid || lowN === null || highN === null) return;
    setFailure('');
    try {
      await save.mutateAsync({
        ...(!shared || lowChanged ? { low: lowN } : {}),
        ...(!shared || highChanged ? { high: highN } : {}),
      });
      reset();
      if (!shared) toast(t('performanceIndices.saved', 'Performance settings saved'), t('performanceIndices.savedDetail', 'The panels follow the new settings.'), 'success');
    } catch (error) {
      const { headline, detail } = classifyMutationError(error);
      if (shared) {
        setFailure(detail || headline);
        throw error;
      }
      toast(headline, detail, 'warning');
    }
  };
  const shared: boolean = useSettingsSaveEntry(canManage ? {
    dirty, reset, save: onSave, busy: save.isPending,
    invalid: !valid || query.isError || !bands,
  } : null);

  const title = t('performanceIndices.title', 'Cost and schedule performance');
  return (
    <section id="org-performance-indices" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-label={title}>
      <div><h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('performanceIndices.description', 'Sets the limits the cost and schedule performance indices are read against on work orders.')}
      </p></div>
      <div className="max-w-md">
        {query.isError ? (
          <ListState variant="error" title={t('performanceIndices.loadError', 'The performance settings could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />
        ) : query.data === undefined ? (
          <ListState variant="loading" rows={1} testId="org-performance-indices-loading" />
        ) : canManage ? (
          <div className="space-y-3">
            <TextField id="org-performance-low" label={t('performanceIndices.low', 'Lower limit (below this reads as a problem)')} value={low} onChange={value => edit('low', value)} onBlur={() => undefined}
              error={lowN === null || !(lowN > 0 && lowN < 1) ? t('performanceIndices.invalid', 'Lower limit must be between 0 and 1, and the upper limit above 1.') : undefined} disabled={busy} />
            <TextField id="org-performance-high" label={t('performanceIndices.high', 'Upper limit (above this reads as ahead)')} value={high} onChange={value => edit('high', value)} onBlur={() => undefined}
              error={highN === null || !(highN > 1) ? t('performanceIndices.invalid', 'Lower limit must be between 0 and 1, and the upper limit above 1.') : undefined}
              helper={t('performanceIndices.helper', 'The lower limit must be above 0 and below 1; the upper limit above 1. Defaults are 0.90 and 1.10.')} disabled={busy} />
            {failure && <FieldError id="performance-limits-error">{failure}</FieldError>}
            {!shared && <Button type="button" variant="primary" onClick={() => void onSave()} disabled={!valid || !dirty} loading={save.isPending}>
              {save.isPending ? t('performanceIndices.saving', 'Saving…') : t('performanceIndices.save', 'Save')}
            </Button>}
          </div>
        ) : (
          <p className="text-sm" data-testid="org-performance-indices-readonly">
            <span className="font-semibold">{query.data.enabled ? t('performanceIndices.on', 'On') : t('performanceIndices.off', 'Off')}</span>
            <AdminOnlyNotice as="span" className="ml-2 text-muted-foreground">{t('performanceIndices.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>
          </p>
        )}
      </div>
    </section>
  );
}

export default OrgPerformanceIndicesCard;
