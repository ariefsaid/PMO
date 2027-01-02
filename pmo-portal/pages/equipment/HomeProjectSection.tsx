import { useTranslation } from 'react-i18next';
import { HomeProjectSection as SharedSection } from '@/src/components/dailyProfit/HomeProjectSection';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';

/** The home project on the record of a machine. Every member reads it; who runs the machines moves it. The record has its own bottom bar on a phone. */
export function HomeProjectSection({ asset }: { asset: { id: string; name: string; code: string } }) {
  const { t } = useTranslation();
  const { realRole, effectiveRole } = useEffectiveRole();
  const mayMove = usePermission()('configure', 'equipmentAvailability', { record: { viewOnly: realRole !== effectiveRole } });
  return <SharedSection kind="machine" subject={asset} mayMove={mayMove} texts={{
    empty: t('dailyProfit:home.emptyMachine', 'Without a field record and without a home project, the cost of a working day is charged to no project. This machine is on the list of what is not counted.'),
    help: t('dailyProfit:home.helpMachine', 'On a working day without a field record, the monthly cost of this machine is charged to this project. With field records, the cost is split by hours.'),
    planned: (project) => t('dailyProfit:home.futureNoteMachine', 'Until the day before, this machine stays charged to {{project}}.', { project }),
  }} />;
}
