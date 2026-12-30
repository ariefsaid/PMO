import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import {
  useOrgProjectNumberPatternQuery,
  useOrgProjectNumberTimezoneQuery,
  ORG_PROJECT_NUMBER_PATTERN_KEY,
} from '@/src/hooks/useOrgProjectNumberPattern';
import {
  DEFAULT_PROJECT_NUMBER_PATTERN,
  previewProjectNumber,
  projectNumberPatternIssue,
  projectNumberYear,
  validateProjectNumberPattern,
} from '@/src/lib/projectNumberPattern';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FieldError } from '@/src/components/blocks/form';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';

/** The token as the pattern writes it (`{SEQ4}`), so the sentence and the field use one notation. */
const braceToken = (token?: string): string => (token ? '{' + token + '}' : '');


function StandaloneGuard({ dirty, reset }: { dirty: boolean; reset: () => void }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const hold = useCallback((leave: () => void, stay: () => void) => setPending({ leave, stay }), []);
  const guard = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: hold });
  return <><Button type="button" variant="ghost" onClick={() => guard(reset)}>{t('entityForm.cancel', 'Cancel')}</Button><UnsavedChangesDialog open={pending !== null} onDiscard={() => { const next = pending; setPending(null); next?.leave(); }} onKeepEditing={() => { const next = pending; setPending(null); next?.stay(); }} /></>;
}

/** Admin control for the org-wide PMO-owned project-number display pattern. */
const OrgProjectNumberPattern: React.FC = () => {
  const { t } = useTranslation();
  const saveContext = React.useContext(SettingsSaveContext);
  const pageSaving = saveContext?.saving ?? false;
  const may = usePermission();
  const canManage = may('manage', 'orgProjectNumbering');
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isError, isSuccess, refetch } = useOrgProjectNumberPatternQuery();
  const timezoneQuery = useOrgProjectNumberTimezoneQuery();
  const timezoneRead = timezoneQuery.isSuccess && !timezoneQuery.isPlaceholderData && timezoneQuery.data !== undefined;
  const previewYear = timezoneRead
    ? projectNumberYear(new Date(), timezoneQuery.data.timezone ?? 'UTC')
    : null;
  const timezoneReadPending = timezoneQuery.isPending && timezoneQuery.fetchStatus === 'fetching';
  const [draft, setDraft] = useState('');
  const [savedPattern, setSavedPattern] = useState(DEFAULT_PROJECT_NUMBER_PATTERN);
  const savedPatternRef = useRef(savedPattern);
  savedPatternRef.current = savedPattern;
  const initializedPattern = useRef(false);
  const current = data ?? DEFAULT_PROJECT_NUMBER_PATTERN;
  const loadFailed = isError && data === undefined;
  const validation = validateProjectNumberPattern(draft);
  // C4: the sentence explaining the pattern is a catalogue entry (administration, en + id) — it used
  // to be a hardcoded English string on an otherwise translated panel. The code is what decides the
  // sentence; `reason` stays the English fallback the validation module documents.
  const issue = projectNumberPatternIssue(draft);
  const issueText = (() => {
    switch (issue?.code) {
      case 'empty':
        return t('administration:projectNumberPattern.error.empty', 'Pattern cannot be empty. Enter a project-number pattern.');
      case 'closing-brace':
        return t('administration:projectNumberPattern.error.closingBrace', 'A closing brace has no matching opening brace.');
      case 'unclosed-token':
        return t('administration:projectNumberPattern.error.unclosedToken', 'A token is missing its closing brace.');
      case 'unknown-token':
        return t('administration:projectNumberPattern.error.unknownToken', 'The token {{token}} is not one this app knows. Use CLIENT, YY or SEQ4.', { token: braceToken(issue.token) });
      case 'duplicate-token':
        return t('administration:projectNumberPattern.error.duplicateToken', 'Use {{token}} exactly once.', { token: braceToken(issue.token) });
      case 'missing-token':
        return t('administration:projectNumberPattern.error.missingToken', 'Include {{token}} exactly once.', { token: braceToken(issue.token) });
      default:
        return undefined;
    }
  })();

  useEffect(() => {
    if (isSuccess && data !== undefined) {
      const next = data ?? DEFAULT_PROJECT_NUMBER_PATTERN;
      if (!initializedPattern.current) {
        initializedPattern.current = true;
        setDraft(next);
      } else {
        setDraft((currentDraft) => currentDraft === savedPatternRef.current ? next : currentDraft);
      }
      setSavedPattern(next);
    }
  }, [data, isSuccess]);

  const dirty = data !== undefined && draft !== savedPattern;

  const mutation = useMutation({
    mutationFn: (value: string | null) => repositories.orgSettings.setProjectNumberPattern(value),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [ORG_PROJECT_NUMBER_PATTERN_KEY] }),
  });

  const save = async () => {
    if (!validation.valid || draft === current) return;
    try {
      await mutation.mutateAsync(draft === DEFAULT_PROJECT_NUMBER_PATTERN ? null : draft);
      safeTrack(() => trackJobDone('ADM-5'));
      setSavedPattern(draft);
      if (!saveContext) toast(
        t('admin.projectNumberPattern.toast.saved', 'Project number pattern updated'),
        t('admin.projectNumberPattern.toast.detail', 'New project numbers will use this pattern. Existing project numbers are unchanged.'),
        'success',
      );
    } catch (error) {
      const { headline, detail } = classifyMutationError(error);
      toast(headline, detail, 'warning');
      throw error;
    }
  };
  const pageSave = useSettingsSaveEntry(canManage && data !== undefined ? { dirty, invalid: !validation.valid, busy: mutation.isPending, reset: () => { setDraft(savedPattern); mutation.reset(); }, save } : null);

  return (
    <section id="org-project-number-pattern" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-label={t('admin.projectNumberPattern.title', 'Project number pattern')}>
      <div>
      <h2 className="text-base font-semibold tracking-tight">
        {t('admin.projectNumberPattern.title', 'Project number pattern')}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t(
          'admin.projectNumberPattern.description',
          'Format of PMO-assigned project numbers. A custom pattern uses {CLIENT}, {YY} and {SEQ4} once each; the default is PRJ-{YY}-{SEQ4}.',
        )}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('admin.projectNumberPattern.immutable', 'Applies to future proposals only.')}
      </p>
      </div>
      <div className="max-w-md">
        {loadFailed ? (
          <ListState
            variant="error"
            title={t('admin.projectNumberPattern.loadError.title', 'The project number pattern could not be loaded.')}
            sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
            retryLabel={t('admin.retry', 'Retry')}
            onRetry={() => void refetch()}
          />
        ) : data === undefined ? (
          <ListState variant="loading" rows={1} testId="org-project-number-pattern-loading" />
        ) : canManage ? (
          <div className="space-y-3">
            <TextField
              id="org-project-number-pattern-input"
              label={t('admin.projectNumberPattern.label', 'Project number pattern')}
              value={draft}
              onChange={(value) => { if (!dirty) safeTrack(() => trackJobStarted('ADM-5')); setDraft(value); }}
              onBlur={() => undefined}
              error={issueText}
              helper={t('admin.projectNumberPattern.example', 'Example: PRE-{CLIENT}-{YY}-{SEQ4}')}
              code
              disabled={mutation.isPending || pageSaving}
            />
            {pageSave && dirty && <p className="text-control text-muted-foreground">{t('administration:pageSave.changed', 'Changed')}</p>}
            {mutation.isError && <FieldError>{classifyMutationError(mutation.error).detail || classifyMutationError(mutation.error).headline}</FieldError>}
            {validation.valid && (previewYear === null ? (
              <div className="space-y-2 text-control text-muted-foreground" role="status">
                {timezoneReadPending ? (
                  <p>{t('uxCorrectness.projectNumberPattern.timezonePending', 'Checking organisation year…')}</p>
                ) : (
                  <>
                    <p>{t('uxCorrectness.projectNumberPattern.previewUnavailable', 'Preview unavailable')}</p>
                    <Button type="button" variant="outline" onClick={() => void timezoneQuery.refetch()}>
                      {t('uxCorrectness.projectNumberPattern.retryPreview', 'Retry preview')}
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <p data-testid="org-project-number-pattern-preview" className="text-control text-muted-foreground">
                {t('uxs31.projectNumberPattern.preview', 'Preview:')}{' '}
                <span className="record-id">{previewProjectNumber(draft, previewYear)}</span>
                <span className="ml-1.5">
                  {t('uxs31.projectNumberPattern.previewNote', 'Illustrative only; the actual number is assigned when a project is created.')}
                </span>
              </p>
            ))}
            {!pageSave && <><Button
              type="button"
              onClick={() => void save().catch(() => undefined)}
              disabled={!validation.valid || draft === current}
              loading={mutation.isPending}
            >
              {mutation.isPending
                ? t('admin.projectNumberPattern.saving', 'Saving…')
                : t('admin.projectNumberPattern.save', 'Save pattern')}
            </Button>
            <StandaloneGuard dirty={dirty} reset={() => setDraft(savedPattern)} /></>}
          </div>
        ) : (
          <p data-testid="org-project-number-pattern-readonly" className="text-sm">
            <span className="font-semibold">{current}</span>
            <AdminOnlyNotice as="span" className="ml-2 text-muted-foreground">
              {t('admin.projectNumberPattern.adminOnly', 'Only an Admin can change this.')}
            </AdminOnlyNotice>
          </p>
        )}
      </div>
    </section>
  );
};

export default OrgProjectNumberPattern;
