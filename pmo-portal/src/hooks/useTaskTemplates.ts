import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { TaskTemplateInput, TemplateRecordType } from '@/src/lib/db/taskTemplates';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

/** #3194 the organisation's task templates; org-scoped keys. */
export function useTaskTemplates() {
  return useOrgQuery(['taskTemplates'], () => repositories.taskTemplate.list());
}

export function useTaskTemplate(id: string | null) {
  return useOrgQuery(['taskTemplate', id], () => repositories.taskTemplate.get(id!), { enabled: Boolean(id) });
}

export function useSaveTaskTemplate() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['taskTemplates', orgId] });
    void qc.invalidateQueries({ queryKey: ['taskTemplate', orgId] });
  };
  const save = useMutation({ mutationFn: ({ id, input }: { id: string | null; input: TaskTemplateInput }) => repositories.taskTemplate.save(id, input), onSuccess: invalidate });
  const archive = useMutation({ mutationFn: (id: string) => repositories.taskTemplate.archive(id), onSuccess: invalidate });
  return { save, archive };
}

/** Apply a template on a record of this project; refreshes the project's tasks and task groups. */
export function useApplyTaskTemplate(projectId: string) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ templateId, recordId }: { templateId: string; recordId: string }) => repositories.taskTemplate.apply(templateId, recordId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      void qc.invalidateQueries({ queryKey: ['task-groups', orgId, projectId] });
    },
  });
}

/** The records of this project a template of this type can be applied to. */
export function useTemplateRecords(projectId: string, recordType: TemplateRecordType | null) {
  return useOrgQuery(['taskTemplateRecords', projectId, recordType], () => repositories.taskTemplate.records(projectId, recordType!), { enabled: Boolean(projectId && recordType) });
}
