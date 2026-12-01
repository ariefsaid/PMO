import React from 'react';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/ui';
import PeopleRegister from '@/pages/admin/People';

/**
 * HR › People (#3275): the master list of the people the organisation employs or has employed,
 * out of Administration settings and onto its own page. The register itself is unchanged — the
 * same staff-status views, import, add/edit and mark-as-left — so every existing reader keeps the
 * screen it learned. Administration keeps the settings and links here.
 */
const PeoplePage: React.FC = () => {
  const { t } = useTranslation();
  return (
    <ListPage title={t('administration:people.navLabel', 'People')}>
      <PeopleRegister />
    </ListPage>
  );
};

export default PeoplePage;
