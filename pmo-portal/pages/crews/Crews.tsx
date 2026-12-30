import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { Tabs } from '@/src/components/blocks/Tabs';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { ListState } from '@/src/components/blocks/ListState';
import { Icon } from '@/src/components/blocks/Icon';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAttendanceTarget } from '@/src/hooks/useAttendanceRate';
import { CrewList } from './CrewList';
import { WorkOrderRoster } from './WorkOrderRoster';
import { AttendanceTick } from './AttendanceTick';
import { CrewImports } from './CrewImports';
import { CrewLoans } from './CrewLoans';
import { CheckInRequests } from './CheckInRequests';
import { CheckInSettings } from './CheckInSettings';
import { CrewTools } from './CrewTools';
import { ManpowerNeeds } from './ManpowerNeeds';
import AttendanceRate from './AttendanceRate';

type View = 'crews' | 'roster' | 'attendance' | 'tools' | 'manpower' | 'rate';

/**
 * Crews (#2528): the crew master, the roster per work order and the daily attendance tick, as three views of one page.
 * #2706 adds a fourth — the attendance rate against the organisation's target — offered only once a target is set, so
 * an organisation that never sets one sees the page exactly as before.
 * The view lives in the address (`?view=`), so Back and a shared link return to it.
 */
const CrewsPage: React.FC = () => {
  const { t } = useTranslation('crews');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canCreate = may('create', 'crew', { record: { viewOnly: realRole !== effectiveRole } });
  const maySeeRate = may('view', 'attendanceRate');
  const target = useAttendanceTarget(maySeeRate);
  const rateOffered = maySeeRate && target.data !== null && target.data !== undefined;
  const { values, setFilter } = useUrlFilters(['view']);
  // A direct ?view=rate link waits for the target's answer instead of mounting the crew register; a confirmed null
  // or an ineligible role still falls back to it.
  const targetRetry = lookupRecovery(target);
  const rateWaiting = values.view === 'rate' && maySeeRate && target.data === undefined && (target.isPending || target.isError);
  // A target that could not be read is not "no target": the tab stays, and opening it names the failure and offers Retry (#3546).
  const rateShown = rateOffered || rateWaiting || (maySeeRate && target.data === undefined && targetRetry.visible);
  const view: View = rateWaiting ? 'rate' : values.view === 'roster' || values.view === 'attendance' || values.view === 'tools' || values.view === 'manpower' || (values.view === 'rate' && rateOffered)
    ? values.view as View
    : 'crews';
  const [creating, setCreating] = useState(false);
  const [crewCount, setCrewCount] = useState<number | undefined>();
  const tabs = [
    { value: 'crews' as View, label: t('crews:tabs.crews', 'Crews') },
    { value: 'roster' as View, label: t('crews:tabs.roster', 'Roster') },
    { value: 'attendance' as View, label: t('crews:tabs.attendance', 'Attendance') },
    { value: 'tools' as View, label: t('crews:tabs.tools', 'Tools') },
    { value: 'manpower' as View, label: t('crews:tabs.manpower', 'Manpower') },
    ...(rateShown ? [{ value: 'rate' as View, label: t('crews:tabs.rate', 'Attendance rate') }] : []),
  ];
  return (
    <ListPage forceFrame bodyInset={view !== 'crews'}
      title={t('crews:title', 'Crews')}
      countLine={view === 'crews' && crewCount !== undefined ? t('crews:countLine', { count: crewCount, defaultValue: '{{count}} crews' }) : undefined}
      sectionNavigation={<Tabs kind="section" items={tabs} value={view} onChange={(v) => setFilter('view', v === 'crews' ? '' : v)}
        ariaLabel={t('crews:tabsLabel', 'Crew views')} idBase="crews" className="mb-4 max-sm:[&>*]:px-2 max-sm:[&>*]:first:px-0" />}
      besidePrimaryAction={view === 'crews' && <CrewImports />}
      primaryAction={canCreate && view === 'crews' && <Button variant="primary" onClick={() => { setFilter('view', ''); setCreating(true); }}><Icon name="plus" />{t('crews:new', 'New crew')}</Button>}
    >
      <CheckInRequests />
      <div id={tabPanelId('crews', view)} role="tabpanel" aria-labelledby={tabId('crews', view)}>
        {rateWaiting && !targetRetry.visible && <ListState variant="loading" rows={4} />}
        {rateWaiting && targetRetry.visible && (
          <ListState variant="error" title={t('crews:rate.error', 'The attendance rate could not be loaded.')} retryLabel={t('crews:retry', 'Retry')}
            retrying={targetRetry.retrying} onRetry={targetRetry.button.onClick} />
        )}
        {view === 'crews' && <CrewList onCount={setCrewCount} creating={creating} onCreate={() => setCreating(true)} onCloseCreate={() => setCreating(false)} />}
        {view === 'crews' && <CrewLoans />}
        {view === 'roster' && <><WorkOrderRoster /><CheckInSettings /></>}
        {view === 'attendance' && <AttendanceTick />}
        {view === 'tools' && <CrewTools />}
        {view === 'manpower' && <ManpowerNeeds />}
        {view === 'rate' && !rateWaiting && <AttendanceRate />}
      </div>
    </ListPage>
  );
};
export default CrewsPage;
