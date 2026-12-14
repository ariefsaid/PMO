import { ListState } from '@/src/components/blocks/ListState';
import { Avatar } from '@/src/components/blocks/Avatar';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useComments, useCommentMutations } from '@/src/hooks/useComments';
import type { CommentEntityType } from '@/src/lib/db/comments';
import { formatClockTime, formatDay } from '@/src/lib/format';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { SectionHeader } from '@/src/components/blocks/SectionHeader';
import { CommentComposer } from './CommentComposer';

export interface CommentsSectionProps {
  entityType: CommentEntityType;
  entityId: string;
  /** Omit the section title when the host already names the area (e.g. the project Activity tab). */
  hideTitle?: boolean;
  /** The selected Comments view owns readiness in a direct Activity drawer. */
  firstContent?: boolean;
  /** The record activity card places its composer in the fixed footer. */
  hideComposer?: boolean;
}

/**
 * Plain-text comments on a project or task (#790): newest last, author + relative time, `@` picks an
 * org member. RLS is the authority (readers of the parent read/post; only the author deletes).
 */
export const CommentsSection: React.FC<CommentsSectionProps> = ({ entityType, entityId, hideTitle = false, hideComposer = false, firstContent = false }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const comments = useComments(entityType, entityId);
  const { remove } = useCommentMutations(entityType, entityId);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const state = comments.isPending ? 'pending' : comments.isError ? 'error' : 'ready';

  return (
    <section aria-label={t('comments.title', 'Comments')} data-testid="comments-section" data-first-content={firstContent ? state : undefined}>
      {!hideTitle && <SectionHeader title={t('comments.title', 'Comments')} />}
      {comments.isPending ? (
        <ListState variant="loading" rows={2} loadingLabel={t('comments.loading', 'Loading comments…')} />
      ) : comments.isError ? (
        <ListState variant="error" quiet title={t('comments.loadError', "Couldn't load comments. Try again shortly.")} onRetry={() => void comments.refetch()} />
      ) : (comments.data ?? []).length === 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">{t('comments.empty', 'No comments yet.')}</p>
      ) : (
        <ul className="mb-6 flex flex-col gap-5">
          {(comments.data ?? []).map((c) => {
            const name = c.author?.full_name ?? t('comments.unknownAuthor', 'Former member');
            return (
              <li key={c.id} className="flex gap-3" data-testid="comment-item">
                <Avatar name={name} size="lg" decorative />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold text-foreground">{name}</span>
                    <time dateTime={c.created_at} className="text-control text-muted-foreground">{formatDay(c.created_at)}, {formatClockTime(new Date(c.created_at))}</time>
                    {c.author_id === currentUser?.id && (
                      <button type="button" onClick={() => setConfirmId(c.id)} className="touch-target ml-auto inline-flex items-center text-control text-muted-foreground hover:text-destructive-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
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

      {hideComposer ? remove.isError && <p role="alert" className="text-sm text-destructive-text">{t('comments.deleteError', "Couldn't delete the comment.")}</p> : <CommentComposer entityType={entityType} entityId={entityId} deleteError={remove.isError} />}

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
