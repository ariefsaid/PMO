import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import type {
  CommentEntityType,
  CommentInput,
  CommentWithAuthor,
} from '@/src/lib/db/comments';

/** Org-scoped comments list for one project/task. */
export function useComments(entityType: CommentEntityType, entityId: string, options?: { enabled?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const viewerId = currentUser?.id;
  return useQuery<CommentWithAuthor[]>({
    // The viewer is part of the key, so a cached answer read for one person never stands in for another person's.
    // Invalidation and every observer still find these rows under the `comments` prefix.
    queryKey: ['comments', orgId, viewerId, entityType, entityId],
    queryFn: () => repositories.comment.list(entityType, entityId),
    enabled: Boolean(orgId) && Boolean(viewerId) && Boolean(entityId) && options?.enabled !== false,
  });
}

export function useCommentMutations(entityType: CommentEntityType, entityId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['comments'] });
  const post = useMutation({
    mutationFn: (input: Pick<CommentInput, 'body' | 'mentions'>) =>
      repositories.comment.create({ entityType, entityId, ...input }),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: (id: string) => repositories.comment.archive(id), onSuccess: invalidate });
  return { post, remove };
}
