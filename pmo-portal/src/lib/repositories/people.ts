/** People register repository (#2542 follow-up, ADR-0017): the API seam over the DAL. */
import * as dal from '@/src/lib/db/people';
import { wrap } from './repositoryErrors';
import type { PeopleRepository } from './contracts/people';

export const peopleRepository: PeopleRepository = {
  list: (status) => wrap(() => dal.listPeople(status)),
  listPage: (input) => wrap(() => dal.listPeoplePage(input)),
  pageOf: (input) => wrap(() => dal.findPersonPage(input)),
  create: (input) => wrap(() => dal.createPerson(input)),
  update: (id, input, opened) => wrap(() => dal.updatePerson(id, input, opened)),
  updateFields: (id, input) => wrap(() => dal.updatePersonFields(id, input)),
  markLeft: (id, leftOn) => wrap(() => dal.markPersonLeft(id, leftOn)),
  listHomeProjects: (personId) => wrap(() => dal.listPersonHomeProjects(personId)),
  saveHomeProject: (input) => wrap(() => dal.savePersonHomeProject(input)),
  cancelHomeProject: (id) => wrap(() => dal.cancelPersonHomeProject(id)),
  checkHomeProjects: (rows) => wrap(() => dal.checkPeopleHomeProjects(rows)),
  applyHomeProjects: (rows) => wrap(() => dal.applyPeopleHomeProjects(rows)),
  saveImportRow: (record, row) => wrap(() => dal.savePersonImportRow(record, row)),
  leftOut: (from, to) => wrap(() => dal.peopleLeftOut(from, to)),
};
