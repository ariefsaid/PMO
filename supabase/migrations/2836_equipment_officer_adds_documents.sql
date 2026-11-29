-- 2836_equipment_officer_adds_documents.sql: the equipment officer adds an equipment document (type, number, dates, place, file) to a unit.
-- One equipment-only term on the insert policy, held-only (actor_holds_job_role): a person with no job role gains nothing. The file upload
-- already works through expiry_document_object_renewable (2822); archiving, a person's document, and overwriting or deleting a file stay refused.
-- Policy restated from 2360, every other line kept.
-- Rollback: rollback/2836_equipment_officer_adds_documents_down.sql
alter policy expiry_documents_insert on public.expiry_documents with check (
  org_id = (select public.auth_org_id()) and (select public.is_active_member())
  and ((select public.auth_role()) = 'Admin'
       or ((select public.auth_role()) = 'Project Manager' and subject_kind = 'equipment')
       or (subject_kind = 'equipment' and (select public.actor_holds_job_role('equipment_officer')))        -- mut:eo_doc_add
       or (subject_kind = 'person' and ((not is_medical and (select public.actor_has_person_documents_access()))
         or (is_medical and ((select public.actor_holds_job_role('hr_officer')) or (select public.actor_holds_job_role('hr_manager'))))) /* mut:hr_medical_write */)));
