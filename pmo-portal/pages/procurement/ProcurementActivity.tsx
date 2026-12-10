import React from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityPanel } from '@/src/components/blocks/ActivityPanel';
import { RecordHistory } from '@/src/components/history/RecordHistory';

/** The side panel of the purchase page: every change to the purchase and its documents, newest first. */
export const ProcurementActivity: React.FC<{ procurementId: string }> = ({ procurementId }) => {
  const { t } = useTranslation();
  return (
    <ActivityPanel
      title={t('procurementRecord:timeline.activityTitle', 'Activity')}
      description={t('procurementRecord:timeline.activityDescription', 'Changes to this purchase and its documents.')}
    >
      <RecordHistory entityType="procurement" entityId={procurementId} includeChildren />
    </ActivityPanel>
  );
};
