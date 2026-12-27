import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields';
import { useReferenceDocuments } from '@/src/hooks/useStockTransfers';
import { formatDayYear } from '@/src/lib/format';
import { REFERENCE_LIMIT } from '@/src/lib/db/stockTransfers';

export interface ReferenceChoice { id: string; label: string }

/** QA PMO-014: the letter or other project document a transfer follows. Optional; a failed list never blocks the send. */
export function ReferenceDocumentField({ value, onChange }: { value: ReferenceChoice | null; onChange: (v: ReferenceChoice | null) => void }) {
  const { t } = useTranslation(['stock', 'status']);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const q = useReferenceDocuments(search, open);
  const options = useMemo(() => (q.data ?? []).map((d) => ({ value: d.id, label: d.label, wrapLabel: true,
    sub: [d.project, d.category, d.date ? formatDayYear(d.date) : '', t(`status:document.${d.status === 'Approved' ? 'approved' : 'issued'}`)].filter(Boolean).join(' · ') })), [q.data, t]);
  return (
    <Combobox searchSurface="reference-document-picker" module="stock" label={t('transfers.reference.label')} noun={t('transfers.reference.noun')}
      value={value?.id ?? null} selectedOption={value ? { value: value.id, label: value.label } : null}
      onChange={(id, option) => onChange({ id, label: option.label })} clearable onClear={() => onChange(null)}
      placeholder={t('transfers.reference.placeholder')} searchPlaceholder={t('transfers.reference.search')}
      helper={q.isError ? t('transfers.reference.failed') : (q.data?.length ?? 0) >= REFERENCE_LIMIT ? t('transfers.reference.cut', { count: REFERENCE_LIMIT }) : t('transfers.reference.help')} emptyMessage={t('transfers.reference.empty')}
      serverSearch={{ options, status: q.isError ? 'error' : q.isPending ? 'loading' : 'ready', onQueryChange: setTyped, onOpenChange: setOpen, onRetry: () => void q.refetch() }} />
  );
}
