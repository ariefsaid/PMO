import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields';
import { useMaterialRequests } from '@/src/hooks/useMaterialRequests';
import { formatDay } from '@/src/lib/format';

/**
 * #3866: the approved material request a transfer answers, from the requests of the chosen work order. Optional; a failed list never
 * blocks the send.
 * ponytail: the 50 newest approved requests of one work order (the list's page), no next page.
 */
export function MaterialRequestField({ workOrderId, value, onChange, needs }: { workOrderId: string | null; value: string | null; onChange: (id: string | null) => void; /** Why the field is off while there is no work order. */ needs: string }) {
  const { t } = useTranslation('stock');
  const q = useMaterialRequests({ workOrderId: workOrderId ?? undefined, statuses: ['approved'] }, Boolean(workOrderId));
  const options = useMemo(() => (q.data?.rows ?? []).map((r) => ({ value: r.id, label: r.number, sub: t('transfers.requestNeeded', { date: formatDay(r.neededBy) }), inlineSub: true })), [q.data, t]);
  return (
    <Combobox searchSurface="material-request-picker" module="stock" label={t('transfers.request')} noun={t('transfers.requestNoun')}
      value={value} selectedOption={options.find((o) => o.value === value) ?? null} onChange={onChange} clearable onClear={() => onChange(null)}
      placeholder={t('transfers.requestPlaceholder')} disabled={!workOrderId} emptyMessage={t('transfers.noRequest')}
      helper={!workOrderId ? needs : q.data && !q.isError && options.length === 0 ? t('transfers.noRequest') : t('transfers.requestHelp')}
      loadOptions={() => Promise.resolve(options)} statusOverride={q.isError ? 'error' : q.isPending ? 'loading' : undefined} onRetry={() => void q.refetch()} />
  );
}
