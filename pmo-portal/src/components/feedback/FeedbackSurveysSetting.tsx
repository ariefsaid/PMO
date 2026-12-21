import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/src/components/blocks/Switch';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { usePermission } from '@/src/auth/usePermission';
import { useFeedbackSurveysEnabled } from '@/src/hooks/useFeedbackSurveys';

/**
 * Administration > Organization integrations: the org Admin's own switch for the feedback widget and surveys (#1532 S9).
 * (The Features section is Operator-only, so the Admin's switch lives where an org Admin already configures the org.)
 * Admin sees a switch; everyone else the state.
 * UX only: `admin_set_feedback_surveys` (0419) re-checks the Admin role.
 */
export const FeedbackSurveysSetting: React.FC = () => {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const qc = useQueryClient();
  const canAct = usePermission();
  const on = useFeedbackSurveysEnabled();
  const mutation = useMutation({
    mutationFn: (enabled: boolean) => repositories.orgFeature.setFeedbackSurveys(enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orgFeatures'] }),
    onError: (err: unknown) => {
      const { headline, detail } = classifyMutationError(err, {});
      toast(headline, detail, 'warning');
    },
  });
  const [draft, setDraft] = React.useState<boolean | null>(null);
  const pageSave = useSettingsSaveEntry(canAct('manage', 'orgFeedback') ? { dirty: draft !== null && draft !== on, busy: mutation.isPending, reset: () => setDraft(null), save: async () => { if (draft !== null) { await mutation.mutateAsync(draft); setDraft(null); } } } : null);
  const label = t('feedbackSurveys.title', 'Feedback and surveys');
  return (
    <div className="mt-4 rounded-card border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-control font-medium">{label}</span>
        {canAct('manage', 'orgFeedback') ? (
          <div className="flex flex-col items-end gap-1">
            <Switch checked={draft ?? on} onChange={(next) => pageSave ? setDraft(next) : mutation.mutate(next)} label={label} disabled={mutation.isPending} />
            <SettingsChangedMark changed={pageSave && draft !== null && draft !== on} />
          </div>
        ) : (
          <StatusPill variant={on ? 'won' : 'neutral'}>{on ? t('feedbackSurveys.on', 'On') : t('feedbackSurveys.off', 'Off')}</StatusPill>
        )}
      </div>
      <p className="mt-1 text-control text-muted-foreground">
        {t(
          'feedbackSurveys.description',
          'A Feedback button in the header and, at most every 30 days, a short survey. Never while filling in a form.',
        )}
      </p>
    </div>
  );
};
