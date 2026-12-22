import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { ReturnedBanner } from '@/src/components/blocks/ReturnedBanner';
import { useRecordHistory } from '@/src/hooks/useRecordHistory';
import { repositories } from '@/src/lib/repositories';

/** Use the history visibility gate and cache; never infer an actor from another event. */
export function WorkOrderCancellation({ id, reason, at }: { id: string; reason: string | null; at: string | null }) {
  const { t } = useTranslation('workOrders');
  const orgId = useAuth().currentUser?.org_id;
  const history = useRecordHistory({ entityType: 'work_order', entityId: id });
  const event = history.data?.pages.flatMap((page) => page.events).find((entry) => entry.source === 'change' && entry.changes.status?.new === 'Cancelled');
  const actorId = history.isError ? null : event?.actorId ?? null;
  const ids = actorId ? [actorId] : [];
  const profiles = useQuery({
    queryKey: ['history-profile-ids', orgId, 'work_order', id, 0, ids],
    queryFn: () => repositories.recordHistory.lookupProfiles(ids),
    enabled: Boolean(orgId && actorId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const loading = history.isPending || Boolean(actorId && profiles.isPending);
  const person = loading ? t('decision.cancelActorLoading', 'Loading person…')
    : (!history.isError && !profiles.isError && profiles.data?.[0]?.full_name?.trim()) || null;
  return <ReturnedBanner dateOnly record="workOrder" reason={reason} person={person} at={at} className="-mx-4 -mt-3 mb-3 rounded-none border-x-0 border-t-0" />;
}
