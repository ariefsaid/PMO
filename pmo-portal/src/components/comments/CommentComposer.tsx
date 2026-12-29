import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useCommentMutations } from '@/src/hooks/useComments';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import type { CommentEntityType } from '@/src/lib/db/comments';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { Button } from '@/src/components/blocks/ActionButton';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { TextArea } from '@/src/components/blocks/fields';

const MAX_LEN = 4000;
/** Mirrors the `comments_mentions_cap` CHECK. */
const MAX_MENTIONS = 20;

/** The trailing `@query` the caret-at-end user is typing, or null. */
function activeMention(body: string): string | null {
  const m = /(?:^|\s)@([^\s@]*)$/.exec(body);
  return m ? m[1] : null;
}

/** A picked mention and the live span of its `@Name` text in the draft body. */
interface MentionSlot {
  id: string;
  name: string;
  start: number;
  end: number;
}

/**
 * Carry picked mentions across an edit and keep only the ones whose `@Name` text still stands at
 * (possibly shifted) positions. Spans — not substring searches — are what keep a removed mention
 * from surviving through similar remaining text, and keep same-named colleagues distinguishable.
 */
function reconcileMentions(prevBody: string, nextBody: string, slots: MentionSlot[]): MentionSlot[] {
  let prefix = 0;
  const min = Math.min(prevBody.length, nextBody.length);
  while (prefix < min && prevBody[prefix] === nextBody[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < min - prefix &&
    prevBody[prevBody.length - 1 - suffix] === nextBody[nextBody.length - 1 - suffix]
  )
    suffix += 1;
  const editEnd = prevBody.length - suffix;
  const delta = nextBody.length - prevBody.length;
  return slots
    .map((slot) => {
      if (slot.end <= prefix) return slot; // untouched text before the edit
      if (slot.start >= editEnd) return { ...slot, start: slot.start + delta, end: slot.end + delta }; // after the edit: shift
      return { ...slot, end: slot.end + delta }; // edit overlaps the span: keep position, re-validated below
    })
    .filter(
      (slot) =>
        slot.start >= 0 &&
        slot.end <= nextBody.length &&
        slot.end - slot.start === slot.name.length + 1 &&
        nextBody.slice(slot.start, slot.end) === `@${slot.name}`,
    );
}

/**
 * The draft lives here, not in the thread, so each keystroke re-renders only the composer: a long thread's items
 * stay put (#2115). The org's profile list is read when the composer gets focus, so it is there by the time `@` is typed.
 */
export const CommentComposer: React.FC<{ entityType: CommentEntityType; entityId: string; deleteError?: boolean; onDirtyChange?: (dirty: boolean) => void }> = ({ entityType, entityId, deleteError = false, onDirtyChange }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { post } = useCommentMutations(entityType, entityId);
  const [body, setBody] = useState('');
  const [mentions, setMentions] = useState<MentionSlot[]>([]);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const query = activeMention(body);
  const [focused, setFocused] = useState(false);
  const profiles = useAssignableProfiles({ enabled: focused || query !== null });
  const suggestions = useMemo(() => {
    if (query === null) return [];
    const q = query.toLowerCase();
    return (profiles.data ?? [])
      .filter((p) => p.id !== currentUser?.id && p.status === 'active' && p.full_name.toLowerCase().includes(q))
      .slice(0, 5);
  }, [query, profiles.data, currentUser?.id]);

  const mentionCount = new Set(mentions.map((s) => s.id)).size;
  const mentionsFull = mentionCount >= MAX_MENTIONS;

  const pick = (id: string, name: string) => {
    if (mentionsFull && !mentions.some((s) => s.id === id)) return;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(body);
    if (!m) return;
    const at = m.index + m[0].indexOf('@');
    setBody(`${body.slice(0, at)}@${name} `);
    setMentions((slots) => [...slots, { id, name, start: at, end: at + name.length + 1 }]);
  };

  const changeBody = (next: string) => {
    setMentions((slots) => reconcileMentions(body, next, slots));
    setBody(next);
  };

  const tooLong = body.length > MAX_LEN;
  const canPost = body.trim().length > 0 && !tooLong && !post.isPending;
  const dirty = body.length > 0 || mentions.length > 0;

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useUnsavedChangesGuard({
    dirty,
    guardHistory: true,
    onBlocked: (leave) => setPendingLeave(() => leave),
  });

  const submit = async () => {
    // Recipients derive from surviving mention spans, never substring matching.
    const mentionedIds = [...new Set(mentions.map((s) => s.id))];
    try {
      await post.mutateAsync({ body, mentions: mentionedIds });
      setBody('');
      setMentions([]);
    } catch {
      /* surfaced via post.isError */
    }
  };

  return (
    <>
      <div className="space-y-2" onFocus={() => setFocused(true)}>
        <TextArea
          label={t('comments.label', 'Add a comment')}
          placeholder={t('comments.placeholder', 'Write a comment. Type @ to mention a colleague.')}
          value={body}
          onChange={changeBody}
          error={tooLong ? t('comments.tooLong', 'Comments are limited to 4000 characters.') : undefined}
          fullWidth
        />
        {mentionsFull && (
          <p className="text-sm text-muted-foreground">{t('comments.mentionsFull', 'You can mention at most 20 colleagues in one comment.')}</p>
        )}
        {suggestions.length > 0 && !mentionsFull && (
          <ul role="listbox" aria-label={t('comments.mentionList', 'Mention a colleague')} className="rounded-lg border border-border bg-background">
            {suggestions.map((p) => (
              <li key={p.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="w-full px-3 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => pick(p.id, p.full_name)}
                >
                  {p.full_name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {post.isError && <p role="alert" className="text-sm text-destructive-text">{t('comments.postError', "Couldn't post the comment. Try again.")}</p>}
        {deleteError && <p role="alert" className="text-sm text-destructive-text">{t('comments.deleteError', "Couldn't delete the comment.")}</p>}
        <div className="flex justify-end">
          <Button onClick={submit} disabled={!canPost} loading={post.isPending}>
            {post.isPending ? t('comments.posting', 'Posting…') : t('comments.post', 'Post comment')}
          </Button>
        </div>
      </div>
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => {
          const leave = pendingLeave;
          setPendingLeave(null);
          leave?.();
        }}
        onKeepEditing={() => setPendingLeave(null)}
      />
    </>
  );
};

