import React from 'react';
import { useTranslation } from 'react-i18next';
import { ReadState } from '@/src/components/blocks/ReadState';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { useMyDeliveries, useMyHome, useMyNotices, useMyTaskStatus } from '@/src/hooks/useMyHome';
import { HomeSection } from '@/src/components/dashboard/HomeSection';
import { MySection } from '@/src/components/my/MySection';
import { DashboardPage } from '@/src/components/templates/DashboardPage';
import { AbsentTodaySection, ClockInSection, DeliveriesSection, MyIssues, MyNotices, MyTasks, MyWorkOrders } from '@/src/components/my';
import { CrewRoster } from './myHome/CrewRoster';
import { formatWeekdayLongDayMonth } from '@/src/lib/format';

function HomeDeliveries() {
  const { t } = useTranslation('myHome');
  const deliveries = useMyDeliveries();
  const title = t('myHome:deliveries.title', 'A delivery for you');
  return <ReadState query={deliveries} quiet
    errorTitle={t('myHome:deliveries.error', 'Deliveries could not be loaded.')} empty={null}
    renderLoading={() => <MySection id="my-deliveries" title={title}><ListState variant="loading" shape="items" rows={1} /></MySection>}
    wrapError={(error) => <MySection id="my-deliveries" title={title}>{error}</MySection>}>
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
    <main className="mx-auto w-full max-w-xl space-y-4 p-4" aria-label={t('myHome:title', 'My work')}>
      <DashboardPage header={<div><h1 className="text-page font-semibold tracking-[-0.01em]">{t('myHome:title', 'My work')}</h1>{home.data?.today && <p className="text-control text-muted-foreground" data-testid="my-home-date">{formatWeekdayLongDayMonth(new Date(`${home.data.today}T12:00:00Z`))}</p>}</div>} figuresLabel={t('myHome:title', 'My work')} tiles={[]}>
      <div className="space-y-4">
      <ReadState query={home} loading={{ rows: 4 }} errorTitle={t('myHome:error', 'Your work could not be loaded.')}>
        {(data) => (
          <>
            <ClockInSection today={data.today} workOrders={data.work_orders} deciderRole={data.decider_role} />
            <MyNotices />
            <MyTasks tasks={data.tasks} busyId={status.isPending ? (status.variables?.id ?? null) : null}
              onSetStatus={(id, s) => status.mutate({ id, status: s })} />
            {data.work_orders.length === 0 && <MyWorkOrders workOrders={data.work_orders} />}
            {data.work_orders.some((wo) => wo.my_worker_id) && <HomeSection className="empty:absolute [&>section:first-child]:border-t [&>section:first-child]:pt-4">{(near) => near ? <AbsentTodaySection today={data.today} workOrders={data.work_orders} /> : null}</HomeSection>}
            {isForeman && <HomeSection className="empty:absolute [&>section:first-child]:border-t [&>section:first-child]:pt-4">{(near) => near ? <CrewRoster today={data.today} workOrders={data.work_orders} /> : null}</HomeSection>}
            <HomeSection className="empty:absolute [&>section:first-child]:border-t [&>section:first-child]:pt-4">{(near) => near ? <HomeDeliveries /> : null}</HomeSection>
            <MyIssues issues={data.issues} />
          </>
        )}
      </ReadState>
      </div>
      </DashboardPage>
    </main>
  );
};

export default MyHome;
