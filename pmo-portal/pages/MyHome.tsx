import React from 'react';
import { useTranslation } from 'react-i18next';
import { ReadState } from '@/src/components/ui';
import { PageHeader } from '@/src/components/ui/PageHeader';
import { PhonePage } from '@/src/components/ui/Layout';
import { useAuth } from '@/src/auth/useAuth';
import { useMyDeliveries, useMyHome, useMyNotices, useMyTaskStatus } from '@/src/hooks/useMyHome';
import { HomeSection } from '@/src/components/dashboard/HomeSection';
import { AbsentTodaySection, ClockInSection, DeliveriesSection, MyIssues, MyNotices, MyTasks, MyWorkOrders } from '@/src/components/my';
import { CrewRoster } from './myHome/CrewRoster';

function HomeDeliveries() {
  const { t } = useTranslation('myHome');
  const deliveries = useMyDeliveries();
  return <ReadState query={deliveries} renderLoading={() => null} quiet
    errorTitle={t('myHome:deliveries.error', "Couldn't load deliveries")} empty={null}>
    {(rows) => <DeliveriesSection deliveries={rows} />}
  </ReadState>;
}

/**
 * The light account's one phone home screen (#2710, OD-SCOPE-4): my tasks, clock in, deliveries to confirm, issues I reported,
 * and for a Foreman the crew's attendance. One column, no project page, work-order page, list, dashboard, price or budget.
 * Every read is the person's own, and the database enforces it (restrictive RLS + `my_home()`).
 */
const MyHome: React.FC = () => {
  const { t } = useTranslation('myHome');
  const { currentUser } = useAuth();
  const home = useMyHome();
  const status = useMyTaskStatus();
  // Notices lead the phone home; lower sections wait for their own viewport.
  useMyNotices();
  const isForeman = currentUser?.built_in_role === 'foreman';

  return (
    <PhonePage aria-label={t('myHome:title', 'My work')}>
      <PageHeader flush title={t('myHome:title', 'My work')} />
      <ReadState query={home} loading={{ rows: 4 }} errorTitle={t('myHome:error', "Couldn't load your work")}>
        {(data) => (
          <>
            <ClockInSection today={data.today} workOrders={data.work_orders} deciderRole={data.decider_role} />
            <MyNotices />
            <MyTasks tasks={data.tasks} busyId={status.isPending ? (status.variables?.id ?? null) : null}
              onSetStatus={(id, s) => status.mutate({ id, status: s })} />
            {data.work_orders.length === 0 && <MyWorkOrders workOrders={data.work_orders} />}
            {data.work_orders.some((wo) => wo.my_worker_id) && <HomeSection divided>{(near) => near ? <AbsentTodaySection today={data.today} workOrders={data.work_orders} /> : null}</HomeSection>}
            {isForeman && <HomeSection divided>{(near) => near ? <CrewRoster today={data.today} workOrders={data.work_orders} /> : null}</HomeSection>}
            <HomeSection divided>{(near) => near ? <HomeDeliveries /> : null}</HomeSection>
            <MyIssues issues={data.issues} />
          </>
        )}
      </ReadState>
    </PhonePage>
  );
};

export default MyHome;
