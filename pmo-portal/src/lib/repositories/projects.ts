/** Project repository implementation (ADR-0017 seam). */
import {
  listProjects,
  listProjectsByClient,
  getProject,
  createProject,
  updateProjectHeader,
  updateProjectGoProbability,
  updateProjectGetProbability,
  archiveProject,
  deleteProject,
  setProjectContractValue,
  confirmProjectContractValue,
  getProjectVatEditability,
  listProjectIdentity,
  listProjectPickerOptions,
  searchProjectPickerOptions,
  listProjectIdentitiesByIds,
  listProjectNumbers,
  proposeProjectNumber,
} from '@/src/lib/db/projects';
import { getOpportunity, getOpportunitiesByIds } from '@/src/lib/db/opportunity';
import { getProjectWinEligibility, transitionProject, listPipelineStageConfig } from '@/src/lib/db/projectTransitions';
import { wrap } from './repositoryErrors';
import type { ProjectRepository } from './contracts/projects';
import type { supabase } from '@/src/lib/supabase/client';

/** The same project projections for an explicitly scoped read client. */
export const sessionProjectReads = {
  list: (client: typeof supabase, orgId?: string) => wrap(() => listProjects(undefined, client, orgId)),
  listPickerOptions: (client: typeof supabase) => wrap(() => listProjectPickerOptions(client)),
  getWithRefs: (client: typeof supabase, id: string, orgId?: string) => wrap(() => getProject(id, client, orgId)),
};

export const projectRepository: ProjectRepository = {
  list: (params) => wrap(() => listProjects(params)),
  listByClient: (id) => wrap(() => listProjectsByClient(id)),
  getWithRefs: (id) => wrap(() => getProject(id)),
  listPipelineStageConfig: () => wrap(() => listPipelineStageConfig()),
  listPickerOptions: () => wrap(() => listProjectPickerOptions()),
  searchPickerOptions: (input) => wrap(() => searchProjectPickerOptions(input)),
  identitiesByIds: (ids) => wrap(() => listProjectIdentitiesByIds(ids)),
  listIdentity: () => wrap(() => listProjectIdentity()),
  listNumbers: (ids) => wrap(() => listProjectNumbers(ids)),
  get: (id) => wrap(() => getOpportunity(id)),
  getMany: (ids) => wrap(() => getOpportunitiesByIds(ids)),
  transition: (id, to, opts) => wrap(() => transitionProject(id, to, opts)),
  winEligibility: (id) => wrap(() => getProjectWinEligibility(id)),
  create: (input) => wrap(() => createProject(input)),
  updateHeader: (id, input, opened) => wrap(() => updateProjectHeader(id, input, opened)),
  updateGetProbability: (id, probability) => wrap(() => updateProjectGetProbability(id, probability)),
  updateGoProbability: (id, probability) => wrap(() => updateProjectGoProbability(id, probability)),
  archive: (id) => wrap(() => archiveProject(id)),
  delete: (id) => wrap(() => deleteProject(id)),
  setContractValue: (input) => wrap(() => setProjectContractValue(input)),
  confirmContractValue: (id, value) => wrap(() => confirmProjectContractValue(id, value)),
  getVatEditability: (id) => wrap(() => getProjectVatEditability(id)),
  proposeNumber: (clientId) => wrap(() => proposeProjectNumber(clientId)),
};
