import React from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/shadcn/button';
import { Skeleton } from '@/src/components/shadcn/skeleton';

export interface RecordHolderLineProps {
  /** Who holds the record now. Omit with no `next` for a record that nobody holds. */
  holder?: React.ReactNode;
  /** The holder's role, shown in brackets after the name where the data already gives it. */
  role?: React.ReactNode;
  /** Replaces "Held by X" when the holder exists but cannot be shown. */
  unavailable?: React.ReactNode;
  /** The record has no holder but still has a next step. */
  noHolder?: boolean;
  /** The next step, as a short phrase that ends the sentence. */
  next?: React.ReactNode;
  /** `loading` keeps the line's height; `failed` keeps a retry. */
  state?: 'ready' | 'loading' | 'failed';
  onRetry?: () => void;
  /** Set when the current role cannot act: who can. */
  whoCanAct?: React.ReactNode;
  /** Test id for the line (default `record-holder-line`). */
  testId?: string;
  /** Opens the record's history. */
  onHistory?: () => void;
}

/** The held line of a record header: "Held by X. Next: Y." with History at the end. */
export const RecordHolderLine: React.FC<RecordHolderLineProps> = ({ holder, role, noHolder, unavailable, next, state = 'ready', onRetry, whoCanAct, onHistory, testId = 'record-holder-line' }) => {
  const { t } = useTranslation('ui');
  const history = onHistory && (
    <Button type="button" variant="link" onClick={onHistory} className="hit-target touch-target h-auto shrink-0 gap-1.5 p-0 text-primary-text max-sm:min-h-11">
      <Icon name="clock" className="size-3.5" aria-hidden />{t('recordHeader.history', 'History')}
    </Button>
  );
  let body: React.ReactNode;
  if (state === 'loading') {
    body = <span role="status" aria-label={t('recordHeader.holderLoading', 'Loading holder')}><Skeleton aria-hidden="true" className="h-5 w-48" /></span>;
  } else if (state === 'failed') {
    body = <span role="status">{t('recordHeader.holderFailed', 'Could not load who holds this record.')}{' '}
      {onRetry && <Button type="button" variant="link" onClick={onRetry} className="h-auto p-0 text-primary-text max-sm:min-h-11">{t('recordHeader.retry', 'Retry')}</Button>}</span>;
  } else if (!holder && !next && !unavailable) {
    body = <span>{t('recordHeader.heldByNone', 'Held by no one. No next step.')}</span>;
  } else {
    body = <span>
      {unavailable ? <>{unavailable} </> : noHolder ? <>{t('recordHeader.heldByNoneShort', 'Held by no one.')} </> : holder ? <>{t('recordHeader.heldBy', 'Held by')} <strong className="font-semibold text-foreground">{holder}</strong>{role ? <> ({role})</> : null}. </> : null}
      {next ? <>{t('recordHeader.next', 'Next:')} {next}</> : null}
      {whoCanAct ? <> {t('recordHeader.onlyCanAct', 'Only {{who}} can do this.', { who: whoCanAct })}</> : null}
    </span>;
  }
  return (
    <div data-testid={testId} className="flex items-start justify-between gap-3 text-sm text-foreground max-sm:flex-col">
      <div className="flex min-w-0 items-start gap-2"><Icon name="user" className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />{body}</div>
      {history}
    </div>
  );
};
