import React from 'react';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { ListPage } from '@/src/components/templates/ListPage';
import { usePermission } from '@/src/auth/usePermission';
import Clearance, { ChecklistItemsButton } from '@/pages/admin/Clearance';

/**
 * HR › Clearance (#3275): who is cleared for site, with the checklist items every person shares in a panel (#3856).
 * The panel is the same one Administration showed; it moved out of settings with the HR group, and
 * the page itself owns the policy gate (RLS stays the authority). The organisation switch still
 * decides whether it is offered at all — the rail hides the entry while it is off.
 */
const ClearancePage: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  if (!may('view', 'personClearance')) {
    return (
      <ListPage forceFrame title={t('clearance.title', 'Clearance')}>
        <GateNotice variant="blocked">
          {t('clearance.denied', 'Clearance is kept by the people team and the approvers. You do not have access.')}
        </GateNotice>
      </ListPage>
    );
  }
  return (
    <ListPage forceFrame bodyInset={false} title={t('clearance.title', 'Clearance')}
      headerSubtitle={t('clearance.people.heading', 'Who is cleared')} primaryAction={<ChecklistItemsButton />}>
      <Clearance />
    </ListPage>
  );
};

export default ClearancePage;
