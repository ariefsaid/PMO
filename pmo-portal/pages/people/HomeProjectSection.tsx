import { useTranslation } from 'react-i18next';
import { HomeProjectSection as SharedSection } from '@/src/components/dailyProfit/HomeProjectSection';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';

/** The home project on the record of a person. Who sets it sees it: the HR Officer, an Admin and Finance. */
export function HomeProjectSection({ person }: { person: { id: string; name: string; code: string } }) {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  if (!may('archive', 'person', { record: { viewOnly } }) && (viewOnly || !may('manage', 'labourCost'))) return null;
  return <SharedSection kind="person" subject={person} mayMove bar texts={{
    empty: t('dailyProfit:home.emptyPerson', 'Without a field record and without a home project, the cost of a working day is charged to no project. This person is on the list of what is not counted.'),
    help: t('dailyProfit:home.helpPerson', 'On a working day without a field record, the monthly cost of this person is charged to this project. With field records, the cost is split by hours.'),
    planned: (project) => t('dailyProfit:home.futureNotePerson', 'Until the day before, this person stays charged to {{project}}.', { project }),
  }} />;
}
