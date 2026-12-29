import React from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { useStockKeepers } from '@/src/hooks/useStock';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { formatList } from '@/src/lib/format';
import { personLabel } from '@/src/lib/personLabel';

/**
 * #3845: who keeps a store the person typed but cannot receive into. Mounted only when the line shows, so the list of
 * people is read only then. Names that cannot be read fall back to "another person"; the line never blocks the form.
 */
export const StoreKeptBy: React.FC<{ store: string; warehouseId: string }> = ({ store, warehouseId }) => {
  const { t } = useTranslation('stock');
  const keepers = useStockKeepers();
  const people = useAssignableProfiles();
  if (people.isPending) return <Skeleton className="mx-auto h-4 w-3/4" />;
  const ids = new Set((keepers.data ?? []).filter((k) => k.warehouse_id === warehouseId).map((k) => k.user_id));
  const names = (people.data ?? []).filter((p) => ids.has(p.id)).map(personLabel).filter(Boolean);
  return names.length > 0
    ? t('form.storeKeptBy', '{{store}} is kept by {{keepers}}. Only its keeper receives goods here.', { store, keepers: formatList(names) })
    : t('form.storeKeptByOther', '{{store}} is kept by another person. Only its keeper receives goods here.', { store });
};
