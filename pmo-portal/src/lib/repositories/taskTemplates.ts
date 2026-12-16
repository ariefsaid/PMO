import { applyTaskTemplate, archiveTaskTemplate, getTaskTemplate, listTaskTemplates, saveTaskTemplate, searchTaskTemplatePickerOptions, searchTemplateRecords } from '@/src/lib/db/taskTemplates';
import type { TaskTemplateRepository } from './contracts/taskTemplates';

export const taskTemplateRepository: TaskTemplateRepository = {
  list: listTaskTemplates, get: getTaskTemplate, save: saveTaskTemplate, archive: archiveTaskTemplate, apply: applyTaskTemplate,
  searchOptions: searchTaskTemplatePickerOptions, searchRecords: searchTemplateRecords,
};
