import React from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkOrderChecks } from '@/src/hooks/useWorkOrderChecks';
import { ListState } from '@/src/components/blocks/ListState';

/**
 * Names a work order's checks still open, inside its Issue confirm (#2898). An open check never blocks Issue; nothing is
 * said when all are done. The dialog keeps its button disabled while this loads, and the line keeps its height so the
 * button does not move when the read lands (#3847).
 */
export const OpenChecksWarning: React.FC<{ projectId: string; workOrderId: string }> = ({ projectId, workOrderId }) => {
  const { t } = useTranslation('workOrders');
  const checks = useWorkOrderChecks(projectId, workOrderId);
  if (checks.isError) return <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void checks.refetch()} />;
  const open = (checks.data ?? []).filter((task) => task.status !== 'Done').map((task) => task.name);
  return (
    <div role="status" className="min-h-5">
      {checks.isPending
        ? <p className="text-muted-foreground">{t('checks.loading', 'Loading the checks…')}</p>
        : open.length > 0 && <p data-testid="wo-issue-open-checks" className="font-medium text-warning-foreground">{t('checks.openWarning', 'Still open: {{names}}', { names: open.join(', ') })}</p>}
    </div>
  );
};
