import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useDayCheckpoints } from '@/src/hooks/useSiteCheckpoints';
import { checkpointFlag } from '@/src/lib/siteCheckpoints';
import { checkpointToday } from '../siteReports/checkpointTime';

/**
 * #2594 FR-STC-031: a work order is flagged while any of today's checkpoints is late. The flag is derived by the database,
 * never stored, and the component renders nothing while it loads, fails, or the work order is not flagged.
 *
 * #3249: derived from today's checkpoint rows the page already lists (the same query and day as `SiteCheckpoints`), so the
 * flag costs no second read — the server's `work_order_checkpoint_flag` is the same `state = 'late'` test over those rows.
 */
export const SiteCheckpointFlag: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const { t } = useTranslation('siteReport');
  const day = useDayCheckpoints(workOrderId, checkpointToday());
  if (!checkpointFlag(day.data ?? [])) return null;
  return (
    <p className="flex flex-wrap items-center gap-2" data-testid="wo-checkpoint-flag">
      <StatusPill variant="overdue">{t('checkpoints.flag', 'Checkpoint late today')}</StatusPill>
      <Link className="text-control text-primary-text underline" to="/site-reports/crews">{t('checkpoints.flagLink', 'See crews')}</Link>
    </p>
  );
};
