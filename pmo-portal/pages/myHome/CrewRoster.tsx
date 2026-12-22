import { FormPanel } from '@/src/components/blocks/form';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { useAttendanceDay, useCrewPlacementsOn, useWorkOrderRoster } from '@/src/hooks/useCrews';
import { TickForm } from '@/pages/crews/AttendanceTick';
import type { MyHomeWorkOrder } from '@/src/lib/repositories/myHome';
import { MySection } from '@/src/components/my/MySection';

const OneRoster: React.FC<{ wo: MyHomeWorkOrder; today: string }> = ({ wo, today }) => {
  const { t } = useTranslation('myHome');
  const roster = useWorkOrderRoster(wo.work_order_id, today);
  const day = useAttendanceDay(wo.work_order_id, today);
  useCrewPlacementsOn(today, true); // the tick form lists these people; asking here starts the read with the roster, not after it
  const crew = roster.data?.find((c) => c.crew_id === wo.crew_id);
  const rosterStatus = lookupRecovery(roster);
  const dayStatus = lookupRecovery(day);
  const failure = roster.isError && day.isError ? t('myHome:roster.errorBoth', "The crew roster or today's attendance could not be loaded.")
    : roster.isError ? t('myHome:roster.errorRoster', 'The crew roster could not be loaded.')
      : t('myHome:roster.errorDay', "Today's attendance could not be loaded.");
  // Retry repeats only the failed read that is idle; a read already running is not started again.
  const retry = () => {
    if (roster.isError && !roster.isFetching) void roster.refetch();
    if (day.isError && !day.isFetching) void day.refetch();
  };
  return (
    <FormPanel className="[&_[data-mobile-action-bar]]:static! [&_[data-mobile-action-bar]]:mt-4">
      <p className="text-control font-semibold">{wo.title}</p>
      {rosterStatus.visible || dayStatus.visible
        ? <ListState variant="error" quiet title={failure} retrying={rosterStatus.retrying || dayStatus.retrying} onRetry={retry} />
        : roster.isPending || day.isPending ? <ListState variant="loading" rows={2} />
        : !crew ? <p className="text-control text-muted-foreground">{t('myHome:roster.empty', 'No crew on this work order today')}</p>
        : <TickForm key={`${crew.crew_id}-${day.data?.length ?? 0}`} crew={crew} workOrderId={wo.work_order_id} date={today} held={day.data ?? []} canRecord />}
    </FormPanel>
  );
};

/** The Foreman ticks their own crew's attendance (existing roster-tick path). Only work orders where they lead the crew. */
export const CrewRoster: React.FC<{ today: string; workOrders: MyHomeWorkOrder[] }> = ({ today, workOrders }) => {
  const { t } = useTranslation('myHome');
  const mine = workOrders.filter((w) => w.is_controller);
  if (mine.length === 0) return null;
  return (
    <MySection id="my-crew" title={t('myHome:roster.title', 'My crew today')}>
      {mine.map((wo) => <OneRoster key={`${wo.work_order_id}-${wo.crew_id}`} wo={wo} today={today} />)}
    </MySection>
  );
};
