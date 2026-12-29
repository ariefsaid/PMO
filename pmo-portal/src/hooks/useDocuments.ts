import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  repositories,
  type ProjectDocumentRow,
  type ProjectDocumentInput,
  type DocStatus,
} from '@/src/lib/repositories';
import type { DocumentRegisterPage, DocumentRegisterPageOptions } from '@/src/lib/repositories/types';
import { projectDocumentsQuery } from '@/src/lib/routeQueries/projectArea';
import { useAuth } from '@/src/auth/useAuth';
import { AppError } from '@/src/lib/appError';
import type { MicrosoftReferenceInput } from '@/src/lib/m365/reference';

/**
 * Per-project document register over the repository seam (ADR-0017). queryKey is
 * org-scoped (orgId first) so cache is tenant-scoped — prevents cross-org bleed on
 * impersonation / account-switch (defence-in-depth; RLS is the enforcement authority).
 * Disabled until both orgId and projectId are present.
 */
export function useDocuments(projectId: string, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery<ProjectDocumentRow[]>({
    ...projectDocumentsQuery(orgId, projectId),
    enabled: enabled && Boolean(orgId && projectId),
  });
}

export function useDocumentRegisterPage(projectId: string, options: DocumentRegisterPageOptions) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery<DocumentRegisterPage>({
    queryKey: ['project-documents', orgId, projectId, 'register', options],
    queryFn: () => repositories.document.listRegisterPage(projectId, options),
    enabled: Boolean(orgId && projectId),
  });
}

/**
 * One work order's slice of its project's register: the documents filed on the order plus the named linked ones
 * (acceptance and claim documents). The key extends the project register's key, so every existing
 * `['project-documents', orgId, projectId]` invalidation refreshes it too.
 */
export function useWorkOrderDocuments(projectId: string, workOrderId: string | undefined, linkedIds: string[], enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const linked = [...new Set(linkedIds)].sort();
  return useQuery<ProjectDocumentRow[]>({
    queryKey: ['project-documents', orgId, projectId, 'work-order', workOrderId, linked],
    queryFn: () => repositories.document.listForWorkOrder(projectId, workOrderId as string, linked),
    enabled: Boolean(orgId && projectId && workOrderId) && enabled,
  });
}

export interface UpdateDocumentArgs {
  id: string;
  input: ProjectDocumentInput;
  /** Move the document's whole revision lineage to this category after the edit (#2579); never a single-row category write. */
  refileTo?: string;
}

export interface LinkArgs {
  id: string;
  reference: MicrosoftReferenceInput;
}

export interface TransitionDocumentArgs {
  id: string;
  status: DocStatus;
}

/**
 * Document create / update / status-transition / delete mutations over the repository
 * seam, scoped to one project. Each invalidates the project's org-scoped
 * `['project-documents', orgId, projectId]` query on success so the register refetches.
 * `create` stamps the CURRENT USER id as `author_id` (never supplied by the form) —
 * the basis for the approver-≠-author SoD on the status workflow. Errors propagate as
 * `AppError` (code preserved) for the caller to classify via `classifyMutationError`.
 */
export function useDocumentMutations(projectId: string) {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ['project-documents', orgId, projectId] });

  const create = useMutation({
    mutationFn: (input: ProjectDocumentInput) =>
      repositories.document.create(projectId, input, currentUser?.id ?? null),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: async ({ id, input, refileTo }: UpdateDocumentArgs) => {
      await repositories.document.update(id, input);
      if (refileTo) {
        try { await repositories.documentCategory.refileLineage(id, refileTo); }
        catch {
          await invalidate();
          throw new AppError('Document metadata saved; category move failed', 'DOCUMENT_REFILE_PARTIAL');
        }
      }
    },
    onSuccess: invalidate,
  });

  const transition = useMutation({
    mutationFn: ({ id, status }: TransitionDocumentArgs) =>
      repositories.document.transition(id, status),
    onSuccess: invalidate,
  });

  // Bulk status change: the writes run together, so each skips its own refetch; the caller refreshes once.
  const bulkTransition = useMutation({
    mutationFn: ({ id, status }: TransitionDocumentArgs) => repositories.document.transition(id, status),
  });

  const remove = useMutation({
    mutationFn: (id: string) => repositories.document.delete(id),
    onSuccess: invalidate,
  });

  // #3515: the failed-upload clean-up. Any role that can add a document may take away its own empty Draft.
  const discard = useMutation({
    mutationFn: (id: string) => repositories.document.discardEmptyDraft(id),
    onSuccess: invalidate,
  });

  // Reference link/unlink over the repository seam: one ordinary UPDATE each, no optimistic
  // overwrite — the register refetches, so a failed collision keeps the row's current source.
  const link = useMutation({
    mutationFn: ({ id, reference }: LinkArgs) => repositories.document.linkMicrosoftDocument(id, reference),
    onSuccess: invalidate,
  });

  const unlink = useMutation({
    mutationFn: (id: string) => repositories.document.unlinkMicrosoftDocument(id),
    onSuccess: invalidate,
  });

  return { create, update, transition, bulkTransition, refresh: invalidate, remove, discard, link, unlink };
}
