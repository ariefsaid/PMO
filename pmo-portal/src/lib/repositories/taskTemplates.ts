import { saveTaskTemplateIfUnchanged, archiveTaskTemplateIfUnchanged, applyTaskTemplate, archiveTaskTemplate, getTaskTemplate, listTaskTemplates, saveTaskTemplate, searchTaskTemplatePickerOptions, searchTemplateRecords } from '@/src/lib/db/taskTemplates';
import type { TaskTemplateRepository } from './contracts/taskTemplates';

export const taskTemplateRepository: TaskTemplateRepository = {
  list: listTaskTemplates, get: getTaskTemplate, save: saveTaskTemplate, archive: archiveTaskTemplate, apply: applyTaskTemplate,
  saveIfUnchanged: saveTaskTemplateIfUnchanged, archiveIfUnchanged: archiveTaskTemplateIfUnchanged,
  searchOptions: searchTaskTemplatePickerOptions, searchRecords: searchTemplateRecords,
};
