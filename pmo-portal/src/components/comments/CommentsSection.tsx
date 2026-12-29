import { ListState } from '@/src/components/blocks/ListState';
import { Avatar } from '@/src/components/blocks/Avatar';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { rowActionName } from '@/src/lib/ui/rowActionName';
import { useAuth } from '@/src/auth/useAuth';
import { useComments, useCommentMutations } from '@/src/hooks/useComments';
import type { CommentEntityType } from '@/src/lib/db/comments';
import { formatClockTime, formatDay } from '@/src/lib/format';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { SectionHeader } from '@/src/components/blocks/SectionHeader';
import { CommentComposer } from './CommentComposer';
import { classifyReadError } from '@/src/lib/analytics/openAttribution';
import { loadingCopy } from '@/src/lib/i18n/loading';

export interface CommentsSectionProps {
  entityType: CommentEntityType;
  entityId: string;
  /** Omit the section title when the host already names the area (e.g. the project Activity tab). */
  hideTitle?: boolean;
  /** The selected Comments view owns readiness in a direct Activity drawer. */
  firstContent?: boolean;
  /** The record activity card places its composer in the fixed footer. */
  hideComposer?: boolean;
  /** Tells the host that a typed comment is not posted yet, so it can ask before it closes. */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * Plain-text comments on a project or task (#790): newest last, author + relative time, `@` picks an
 * org member. RLS is the authority (readers of the parent read/post; only the author deletes).
 */
export const CommentsSection: React.FC<CommentsSectionProps> = (props) => {
  const { currentUser } = useAuth();
  // A draft and a pending deletion belong to the same viewer and record as the list.
  const key = JSON.stringify([currentUser?.org_id, currentUser?.id, props.entityType, props.entityId]);
  return <CommentThread key={key} {...props} />;
};

const CommentThread: React.FC<CommentsSectionProps> = ({ entityType, entityId, hideTitle = false, hideComposer = false, firstContent = false, onDirtyChange }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const comments = useComments(entityType, entityId);
  const { remove } = useCommentMutations(entityType, entityId);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  // A re-read of the same view failed for a passing reason (network, timeout, server): the comments this viewer
  // already received stay, with a retry beside them. A sign-in or permission refusal keeps nothing.
  const failure = comments.isError ? classifyReadError(comments.error) : null;
  const transientFailure = failure === 'network' || failure === 'server' || failure === 'timeout';
  const keptAfterFailure = comments.isError && comments.data !== undefined && transientFailure;
  const failed = comments.isError && !keptAfterFailure;
  const retry = () => void comments.refetch();
  const loadError = t('comments.loadError', "Couldn't load comments. Try again shortly.");

  const state = comments.isPending ? 'pending' : failed ? 'error' : 'ready';

  return (
    <section aria-label={t('comments.title', 'Comments')} data-testid="comments-section" data-first-content={firstContent ? state : undefined}>
      {!hideTitle && <SectionHeader title={t('comments.title', 'Comments')} />}
      {comments.isPending ? (
        <ListState
          variant="loading"
          rows={2}
          loadingLabel={t('comments.loading', 'Loading comments…')}
          waiting={comments.fetchStatus === 'fetching'}
          readKey={JSON.stringify([currentUser?.org_id ?? null, entityType, entityId])}
        />
      ) : failed ? (
        <ListState variant="error" quiet title={loadError} onRetry={retry} />
      ) : (comments.data ?? []).length === 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">{t('comments.empty', 'No comments yet.')}</p>
      ) : (
        <ul className="mb-6 flex flex-col gap-5">
          {(comments.data ?? []).map((c) => {
            const name = c.author?.full_name ?? t('comments.unknownAuthor', 'Former member');
            const postedAt = `${formatDay(c.created_at)}, ${formatClockTime(new Date(c.created_at))}`;
            return (
              <li key={c.id} className="flex gap-3" data-testid="comment-item">
                <Avatar name={name} size="lg" decorative />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold text-foreground">{name}</span>
                    <time dateTime={c.created_at} className="text-control text-muted-foreground">{postedAt}</time>
                    {c.author_id === currentUser?.id && (
                      <button type="button" aria-label={rowActionName(t('comments.delete', 'Delete'), c.body, postedAt)} onClick={() => setConfirmId(c.id)} className="touch-target ml-auto inline-flex items-center text-control text-muted-foreground hover:text-destructive-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {t('comments.delete', 'Delete')}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{c.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {/* Sits in the gap under the comments, so it moves nothing when it appears. */}
      {!comments.isPending && !failed && (
        <div className="relative">
          <p role="status" className="absolute bottom-0 left-0 text-control text-muted-foreground">{comments.isFetching ? loadingCopy().updating : null}</p>
        </div>
      )}
      {keptAfterFailure && <ListState variant="error" quiet title={loadError} onRetry={retry} />}

      {hideComposer ? remove.isError && <p role="alert" className="text-sm text-destructive-text">{t('comments.deleteError', "Couldn't delete the comment.")}</p> : <CommentComposer entityType={entityType} entityId={entityId} deleteError={remove.isError} onDirtyChange={onDirtyChange} />}

      <ConfirmDialog
        open={confirmId !== null}
        title={t('comments.deleteTitle', 'Delete this comment?')}
        description={t('comments.deleteDescription', 'It will no longer show on this record.')}
        confirmLabel={t('comments.delete', 'Delete')}
        tone="destructive"
        loading={remove.isPending}
        onConfirm={() => {
          if (confirmId) remove.mutate(confirmId, { onSettled: () => setConfirmId(null) });
        }}
        onCancel={() => setConfirmId(null)}
      />
    </section>
  );
};
