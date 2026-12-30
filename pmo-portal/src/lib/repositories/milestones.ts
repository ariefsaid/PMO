/** Delivery milestones and task groups. Kept apart from work orders: the project list reads delivery figures without the work-order code. */
import { listTaskGroups, createTaskGroup, updateTaskGroup, deleteTaskGroup } from '@/src/lib/db/taskGroups';
import {
  listMilestones,
  getProjectsDelivery,
  getProjectsDeliverySummary,
  getProjectMilestoneOverview,
  getProjectsMilestoneDates,
  listCalendarPhases,
  createMilestone,
  updateMilestone,
  deleteMilestone,
  updateTaskMilestone,
} from '@/src/lib/db/milestones';
import { wrap } from './repositoryErrors';
import type { MilestoneRepository } from './contracts/workOrders';

export const milestoneRepository: MilestoneRepository = {
  list: (projectId) => wrap(() => listMilestones(projectId)),
  deliveryForProjects: (ids) => wrap(() => getProjectsDelivery(ids)),
  deliverySummaryForProjects: (ids, signal) => wrap(() => getProjectsDeliverySummary(ids, signal)),
  managementOverviewForProjects: (ids) => wrap(() => getProjectMilestoneOverview(ids)),
  milestoneDatesForProjects: (ids, range) => wrap(() => (range ? getProjectsMilestoneDates(ids, range) : getProjectsMilestoneDates(ids))),
  listCalendarPhases: (window) => wrap(() => listCalendarPhases(window)),
  create: (input, projectId) => wrap(() => createMilestone(input, projectId)),
  update: (id, patch) => wrap(() => updateMilestone(id, patch)),
  delete: (id) => wrap(() => deleteMilestone(id)),
  setTaskMilestone: (taskId, milestoneId) => wrap(() => updateTaskMilestone(taskId, milestoneId)),
  listTaskGroups: (projectId) => wrap(() => listTaskGroups(projectId)),
  createTaskGroup: (input, projectId) => wrap(() => createTaskGroup(input, projectId)),
  updateTaskGroup: (id, patch) => wrap(() => updateTaskGroup(id, patch)),
  deleteTaskGroup: (id) => wrap(() => deleteTaskGroup(id)),
};
