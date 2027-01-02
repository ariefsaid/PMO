/** People register repository contract (#2542 follow-up). One-to-one with the DAL. */
import type * as dal from '@/src/lib/db/people';

export interface PeopleRepository {
  list: typeof dal.listPeople;
  listPage: typeof dal.listPeoplePage;
  pageOf: typeof dal.findPersonPage;
  create: typeof dal.createPerson;
  update: typeof dal.updatePerson;
  updateFields: typeof dal.updatePersonFields;
  markLeft: typeof dal.markPersonLeft;
  listHomeProjects: typeof dal.listPersonHomeProjects;
  saveHomeProject: typeof dal.savePersonHomeProject;
  cancelHomeProject: typeof dal.cancelPersonHomeProject;
  checkHomeProjects: typeof dal.checkPeopleHomeProjects;
  applyHomeProjects: typeof dal.applyPeopleHomeProjects;
  saveImportRow: typeof dal.savePersonImportRow;
  leftOut: typeof dal.peopleLeftOut;
}
