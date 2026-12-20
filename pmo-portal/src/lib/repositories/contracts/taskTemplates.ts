import type { ApplyTemplateResult, TaskTemplateDetail, TaskTemplateInput, TaskTemplateSummary, TemplatePickerPage, TemplateRecord, TemplateRecordType } from '@/src/lib/db/taskTemplates';

/** #3194 task templates (ADR-0017): Admin saves and archives; delivery roles or a held planner apply. */
export interface TaskTemplateRepository {
  list(): Promise<TaskTemplateSummary[]>;
  get(id: string): Promise<TaskTemplateDetail>;
  save(id: string | null, input: TaskTemplateInput): Promise<string>;
  archive(id: string): Promise<void>;
  saveIfUnchanged(before: TaskTemplateDetail, input: TaskTemplateInput): Promise<string>;
  archiveIfUnchanged(before: TaskTemplateDetail): Promise<void>;
  apply(templateId: string, recordId: string): Promise<ApplyTemplateResult>;
  /** One server-searched page of the org's active templates, for the apply dialog's picker (#3551). */
  searchOptions(input: { query: string; offset: number }): Promise<TemplatePickerPage<TaskTemplateSummary>>;
  /** One server-searched page of one project's applicable records, for the apply dialog's picker (#3551). */
  searchRecords(input: { projectId: string; recordType: TemplateRecordType; query: string; offset: number }): Promise<TemplatePickerPage<TemplateRecord>>;
}
