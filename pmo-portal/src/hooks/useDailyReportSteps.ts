import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { repositories } from '@/src/lib/repositories';
import type { DsrStepsInput } from '@/src/lib/db/dsrCheckStep';

export const DAILY_REPORT_STEPS_KEY = 'daily-report-steps';

/**
 * The check step settings (migration 3186): whether the step is on, who enters and checks, and whether checkers see revenue.
 * While the read has not answered, the step counts as off and the screens show no word of it.
 */
export function useDailyReportSteps() {
  return useOrgQuery([DAILY_REPORT_STEPS_KEY], () => repositories.dailySiteReport.steps(), { staleness: 'live' });
}

/** Admin only. The reports that wait move with the setting, so every report read and the queues are refreshed. */
export function useSaveDailyReportSteps() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  return useMutation({
    mutationFn: (v: { input: DsrStepsInput; builtInRolesEnabled: boolean }) => repositories.dailySiteReport.setSteps(v.input, v.builtInRolesEnabled),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [DAILY_REPORT_STEPS_KEY, orgId] });
      void qc.invalidateQueries({ queryKey: ['daily-site-reports'] });
      void qc.invalidateQueries({ queryKey: ['dsr-validation-route', orgId] });
    },
  });
}
