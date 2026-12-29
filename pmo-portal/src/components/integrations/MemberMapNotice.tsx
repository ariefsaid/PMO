import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';

/** Says that task owners could not be matched and that the app tries again. `projectNames` names the projects on an organization-wide surface. */
export const MemberMapNotice: React.FC<{ projectNames?: string[]; className?: string }> = ({ projectNames, className }) => {
  const { t } = useTranslation('administration');
  const message = t('integrationStatus.membersUnavailable', 'Task owners could not be matched because the ClickUp members could not be read. The app tries again automatically.');
  return (
    <StatusNotice tone="warning" flow role="status" data-testid="member-map-notice" className={className}>
      {projectNames?.length ? `${projectNames.join(', ')}: ${message}` : message}
    </StatusNotice>
  );
};
