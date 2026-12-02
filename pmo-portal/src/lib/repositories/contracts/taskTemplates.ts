import type { ApplyTemplateResult, TemplateRecord, TemplateRecordType, TaskTemplateDetail, TaskTemplateInput, TaskTemplateSummary } from '@/src/lib/db/taskTemplates';

/** #3194 task templates (ADR-0017): Admin saves and archives; delivery roles or a held planner apply. */
export interface TaskTemplateRepository {
  list(): Promise<TaskTemplateSummary[]>;
  get(id: string): Promise<TaskTemplateDetail>;
  save(id: string | null, input: TaskTemplateInput): Promise<string>;
  archive(id: string): Promise<void>;
  apply(templateId: string, recordId: string): Promise<ApplyTemplateResult>;
  records(projectId: string, recordType: TemplateRecordType): Promise<TemplateRecord[]>;
}
