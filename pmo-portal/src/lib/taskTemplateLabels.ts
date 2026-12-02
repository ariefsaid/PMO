import type { TFunction } from 'i18next';
import type { TemplateAutoEvent, TemplateRecordType } from '@/src/lib/db/taskTemplates';

/**
 * #3194 names for what a task template is about, its fields and triggers, in the `tasks` namespace. Every key is a literal
 * `t()` call (the i18n completeness gate collects only literals).
 */
export function recordTypeLabel(t: TFunction, type: TemplateRecordType): string {
  switch (type) {
    case 'project': return t('tasks:templates.about.project', 'Project');
    case 'work_order': return t('tasks:templates.about.work_order', 'Work order');
    case 'purchase': return t('tasks:templates.about.purchase', 'Purchase');
    case 'claim': return t('tasks:templates.about.claim', 'Claim');
  }
}

export function autoEventLabel(t: TFunction, event: TemplateAutoEvent | null): string {
  switch (event) {
    case 'work_order_captured': return t('tasks:templates.trigger.work_order_captured', 'When a work order is captured');
    case 'project_created': return t('tasks:templates.trigger.project_created', 'When a project is created');
    default: return t('tasks:templates.trigger.none', 'On demand');
  }
}

export function recordFieldLabel(t: TFunction, key: string): string {
  switch (key) {
    case 'project_manager': return t('tasks:templates.field.project_manager', 'Project manager');
    case 'deputy_project_manager': return t('tasks:templates.field.deputy_project_manager', 'Deputy project manager');
    case 'responsible_person': return t('tasks:templates.field.responsible_person', 'Responsible person');
    case 'requester': return t('tasks:templates.field.requester', 'Requester');
    case 'creator': return t('tasks:templates.field.creator', 'Created by');
    case 'start': return t('tasks:templates.field.start', 'Start date');
    case 'end': return t('tasks:templates.field.end', 'End date');
    case 'contract_date': return t('tasks:templates.field.contract_date', 'Contract date');
    case 'order_date': return t('tasks:templates.field.order_date', 'Order date');
    case 'applied': return t('tasks:templates.field.applied', 'Day applied');
    default: return key;
  }
}
