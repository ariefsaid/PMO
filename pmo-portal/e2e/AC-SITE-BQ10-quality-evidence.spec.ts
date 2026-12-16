// @e2e-isolation: self-isolated — owns a QC login, work order, current quality step and approved project document.
import {signIn,pickComboboxOption,exactly} from './helpers';
import {test,expect} from '@playwright/test';
import {siteRole,siteWorkOrder} from './support/siteRoleJourney';
import {ORG_ID,PM_ID,inDays,need} from './support/jobJourney';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';
// Two journeys share one setup: QC files the evidence; Finance follows each claim to it.
// Split from one test that ran past the 30 s budget in CI (docs/e2e-parallel-conventions.md).
async function setup(){
 const actor=await siteRole('quality_inspector');const db=actor.db;const fixture=await siteWorkOrder(db);const must=need('AC-SITE-BQ10');
 const step=must('quality step',await db.from('work_order_billing_steps').insert({org_id:ORG_ID,work_order_id:fixture.wo,project_id:fixture.project,position:1,name:'Quality evidence',owner_role_key:'quality_inspector',started_on:inDays(0)}).select('id').single()).id;
 const document=must('proof',await db.from('project_documents').insert({id:fixture.run,org_id:ORG_ID,project_id:fixture.project,category:'Acceptance',title:`Quality proof ${fixture.run}`,status:'Approved',author_id:PM_ID,file_path:`${ORG_ID}/${fixture.project}/${fixture.run}/quality.pdf`}).select('id').single()).id;
 return {actor,db,fixture,must,step,document,cleanup:async()=>{await fixture.cleanup();await actor.cleanup();}};
}
test.setTimeout(90_000);
test('AC-SITE-BQ10 QC attaches evidence once to its owned work-order quality step',async({page})=>{
 const {actor,db,fixture,must,step,document,cleanup}=await setup();
 try{
  await actor.login(page);await page.goto(`/work-orders/${fixture.wo}`);await openWorkOrderArea(page,'billing');
  const row=page.getByTestId('wo-billing-step').filter({hasText:'Quality evidence'});await expect(row).toBeVisible({timeout:30_000});
  const update=await openRowUpdate(page,'Quality evidence');
  await pickComboboxOption(update,page,/^Additional document/,exactly(`Quality proof ${fixture.run}`));await update.getByRole('button',{name:'Attach additional document'}).click();
  await expect(update.getByRole('link',{name:`Quality proof ${fixture.run}`})).toBeVisible();await page.reload();await openWorkOrderArea(page,'billing');await expect(page.getByRole('link',{name:`Quality proof ${fixture.run}`})).toBeVisible();
  const evidence=must('evidence saved once',await db.from('work_order_billing_step_documents').select('document_id,attached_by').eq('step_id',step).single());expect(evidence.document_id).toBe(document);expect(evidence.attached_by).toBe(actor.id);
 }finally{await cleanup();}
});
test('AC-SITE-BQ10 Finance follows each claim to the QC evidence on the work order',async({page})=>{
 const {actor,db,fixture,must,step,document,cleanup}=await setup();
 try{
  // The evidence QC filed (the first journey proves filing on screen): the row attach_work_order_step_document writes.
  must('evidence',await db.from('work_order_billing_step_documents').insert({org_id:ORG_ID,step_id:step,work_order_id:fixture.wo,position:1,name:`Quality proof ${fixture.run}`,required:false,document_id:document,attached_by:actor.id,attached_at:new Date().toISOString()}).select('id').single());
  const claims=[]; for(let index=0;index<2;index++) claims.push(must('claim',await db.from('progress_claims').insert({org_id:ORG_ID,project_id:fixture.project,work_order_id:fixture.wo,kind:'progress',currency:'IDR',gross_amount:1000,created_at:`2026-01-${14+index}T12:00:00Z`,created_by:PM_ID}).select('id,work_order_id').single()));
  // QC owns filing; Finance owns opening each claim and following its evidence doorway.
  await signIn(page,'finance@acme.test');
  for(const [index,claim] of claims.entries()){
   if(index===0) await page.goto(`/projects/${fixture.project}/contract?open=${claim.id}&openType=billingClaim`);
   else {
    // The work-order claims list exposes dates; use distinct fixture dates to open the other claim.
    await page.getByRole('link',{name:'Claims and invoices',exact:true}).click();
    await page.getByRole('button',{name:/^Open Progress claim from 15 Jan(?: 2026)?$/}).click();
   }
   await expect(page).toHaveURL(new RegExp(`open=${claim.id}`));
   const claimSection=page.locator(`[aria-labelledby="billing-stages-${claim.id}"]`);
   await expect(claimSection).toBeVisible({timeout:30_000});
   const doorway=claimSection.getByTestId('claim-wo-steps').getByRole('link',{name:"Open the work order's billing steps"});
   await expect(doorway).toHaveAttribute('href',`/work-orders/${fixture.wo}/billing`);
   await doorway.click();await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/billing$`));await expect(page.getByRole('tab',{name:'Billing'})).toHaveAttribute('aria-selected','true');
   await expect(page.getByRole('link',{name:`Quality proof ${fixture.run}`})).toHaveAttribute('href',`/projects/${fixture.project}/documents?open=${document}`);
  }
 }finally{await cleanup();}
});
