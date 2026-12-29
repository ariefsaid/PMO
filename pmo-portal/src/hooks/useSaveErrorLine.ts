import { useTranslation } from 'react-i18next';
import { toAppError } from '@/src/lib/appError';
import { classifyMutationError, isGenericHeadline, isPostgresAuthored42501, type ClassifyContext } from '@/src/lib/classifyMutationError';
import { refusalLine } from '@/src/lib/refusals';

/** Codes the classifier has no headline for, but whose sentence the app's own database functions write. */
const AUTHORED_CODES: ReadonlySet<string> = new Set(['22023', '23514', '55000']);
/** A refusal that names no remedy: "not authorized", "not authorized to archive this budget version". */
const BARE_REFUSAL = /^not (authori[sz]ed|authenticated)( to [\w\s]+)?$/i;

interface SaveErrorOptions extends Pick<ClassifyContext, 'module' | 'operation'> {
  /** The failed call only read data, so nothing can have been saved and no save failure is counted. */
  read?: boolean;
}

/**
 * #2091: what happened and what to do next, as one line, for a screen that already names the failed action.
 * A known refusal keeps its reason. `classifyMutationError` returns an unrecognised error's own text as `detail`;
 * here that text never reaches the screen.
 */
export function useSaveErrorLine(): (err: unknown, opts?: SaveErrorOptions) => string {
  const { t } = useTranslation('ui');
  return (cause, { read = false, ...context } = {}) => {
    const err = toAppError(cause);
    const bare = BARE_REFUSAL.test(err.message) || isPostgresAuthored42501(err.message);
    const { headline, detail, rawDetail, classification } = classifyMutationError(err, undefined, {
      ...context,
      suppressCapture: read,
      detailOverrides: bare
        ? { '42501': t('ui:saveError.askAdmin', 'Ask an administrator if your role should allow it.') }
        : undefined,
    });
    const unrecognised = classification === 'unclassified' && detail === rawDetail && !AUTHORED_CODES.has(err.code ?? '');
    if (read && (unrecognised || classification === 'timeout')) {
      return t('ui:saveError.read', 'The information could not be loaded. Check your connection and try again.');
    }
    if (classification === 'timeout') {
      return t('ui:saveError.unconfirmed', 'The server did not reply, so the change may or may not have been saved. Check the record before you try again.');
    }
    if (unrecognised) {
      return t('ui:saveError.failed', 'The change did not go through. Try again. If it fails again, ask an administrator for help.');
    }
    const reason = detail.charAt(0).toUpperCase() + detail.slice(1);
    return isGenericHeadline(headline) ? reason : refusalLine({ headline, detail: reason });
  };
}
