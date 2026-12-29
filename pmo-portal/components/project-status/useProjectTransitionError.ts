import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { classifyMutationError, joinSentences, type ClassifyContext } from '@/src/lib/classifyMutationError';
import { formatDay } from '@/src/lib/format';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';
import { winEligibilityMessage } from './projectTransitionCopy';

/**
 * The sentence for a refusal `transition_project` (or a trigger it fires) writes without a code, or undefined when the
 * text is not one of them. The server's text is only matched here, never shown.
 */
function knownRefusal(raw: string, t: TFunction): string | undefined {
  if (raw.includes('illegal transition')) return t('boardDrag:statusControl.error.illegalMove', 'This project cannot move to that status from its current one. Refresh this page to see its current status.');
  if (raw.includes('project not found')) return t('boardDrag:statusControl.error.notFound', 'This project was not found. Refresh this page.');
  if (raw.includes('feature_off')) return t('boardDrag:statusControl.error.pipelineOff', 'The sales pipeline is turned off for your organisation, so this status is not available. Ask an Admin.');
  if (raw.includes('a reason is required')) return t('boardDrag:statusControl.error.reasonRequired', 'A reason is required when a deal is lost or declined.');
  if (raw.includes('a note is required')) return t('boardDrag:statusControl.error.noteRequired', 'Add a note when the reason is Other.');
  if (raw.includes('the note is limited to 500')) return t('boardDrag:statusControl.error.noteTooLong', 'Shorten the note to 500 characters or fewer.');
  if (raw.includes('customer contract ref and date are required')) return t('boardDrag:statusControl.error.winDetails', 'Enter the customer contract reference and the contract date to win this project.');
  if (raw.includes('no longer an active member')) return winEligibilityMessage(t, 'inactive_reviewer');
  if (/contract value (has no recorded author|was not set by anyone senior)/.test(raw)) return winEligibilityMessage(t, 'reviewer_required');
  const stageDate = /an earlier stage date set by a person is after (\d{4}-\d{2}-\d{2})/.exec(raw)?.[1];
  if (stageDate) return t('boardDrag:statusControl.error.earlierStageDate', 'An earlier stage is dated after {{date}}. Change that stage date first.', { date: formatDay(stageDate) });
  const contractDate = /the contract date is after (\d{4}-\d{2}-\d{2})/.exec(raw)?.[1];
  if (contractDate) return t('boardDrag:statusControl.error.contractDateAfter', 'The contract date is after {{date}}. Correct the contract date first.', { date: formatDay(contractDate) });
  return undefined;
}

/** The person's words for a failed project status change (#1682), in the active language. Never the server's own text. */
export function useProjectTransitionError(): (err: unknown, context?: ClassifyContext) => string {
  const { t } = useTranslation(['common', 'boardDrag', 'project', 'projects']);
  const refusalText = useRefusalText();
  return (err, context) => {
    const { classification, rawDetail } = classifyMutationError(err, undefined, context);
    const coded = refusalText(err, { context: { suppressCapture: true } });
    if (coded.known) return refusalLine(coded);
    if ((err as { code?: unknown } | null)?.code === 'PL002') {
      return joinSentences(
        t('projects:revive.limitReached', "You've reached your plan's active-project limit"),
        t('projects:revive.limitReachedDetail', 'This project was not restored. Archive an active project you no longer need, or ask your Operator to upgrade the plan, then try again.'),
      );
    }
    const known = knownRefusal(rawDetail, t);
    if (known) return known;
    if (classification === 'permission_denied') return t('boardDrag:statusControl.error.permission', "You do not have permission to change this project's status.");
    if (classification === 'timeout') return t('boardDrag:statusControl.error.timeout', 'We could not confirm whether the status was saved. Refresh this page to check.');
    return t('boardDrag:statusControl.error.generic', 'The status was not changed. Refresh this page and try again.');
  };
}
