import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useSavedRentalChecks } from '@/src/hooks/useEquipmentAvailability';
import { formatIsoDay, formatInstantDate, formatInstantTime } from '@/src/lib/format';

export default function RentalCheckHistory({ assetId, procurementId }: { assetId?: string; procurementId?: string }) {
  const { t } = useTranslation('equipment');
  const query = useSavedRentalChecks(assetId, procurementId);
  const hold = useHeldFailure(query.isError, query.isPending, { identity: `${assetId ?? ''}|${procurementId ?? ''}` });
  if (!assetId && !procurementId) return null;
  if (hold.pending) return <p role="status">{t('hourly.loadingChecks', 'Loading saved rental checks…')}</p>;
  if (hold.failed) return <ListState variant="error" quiet title={t('hourly.checksFailed', 'Saved rental checks could not be loaded. Retry before reviewing this invoice.')} retrying={hold.retrying} onRetry={() => void query.refetch()} className="my-3" />;
  if (!query.data?.length) return null;
  return <section className="my-3 space-y-2" aria-label={t('hourly.savedChecks', 'Saved rental checks')}>
    {query.data.map((check) => <InsetSection as="article" variant="surface" compact radius="compact" key={check.id} role={check.state === 'disputed' ? 'alert' : undefined} className="text-sm">
      <p className="font-semibold">{check.state === 'disputed' ? t('hourly.disputed', 'Disputed') : t('hourly.checked', 'Checked')} · {check.invoice_number ?? t('hourly.unlinked', 'Invoice not linked')}</p>
      <p>{formatIsoDay(check.period_from)} – {formatIsoDay(check.period_to)} · {check.author} · <time dateTime={check.created_at}>{formatInstantDate(check.created_at)} {formatInstantTime(check.created_at)}</time></p>
      {check.note && <p className="mt-1 whitespace-pre-wrap">{check.note}</p>}
    </InsetSection>)}
    <p className="text-sm text-muted-foreground">{t('hourly.warningOnly', 'A dispute warns Finance; it does not change approval rights or amounts.')}</p>
  </section>;
}
