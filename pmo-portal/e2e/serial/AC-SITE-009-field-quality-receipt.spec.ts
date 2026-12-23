// @e2e-isolation: serial — restores transfer mode; posted stock records remain isolated to this run's new items and locations.
import { test, expect } from '@playwright/test';
import { serviceClient, need, ORG_ID } from '../support/jobJourney';
import { jobRoleUser } from '../support/jobRole';
import { closeShortfalls, setTransferMode } from '../support/transferJourney';
const db=serviceClient('AC-SITE-009'); const must=need('AC-SITE-009');
test('AC-SITE-009 the field receiver counts nine of ten and records the required quality result', async ({page}) => {
 await page.setViewportSize({width:390,height:844});
 const run=crypto.randomUUID(); const users:string[]=[]; const actors: Awaited<ReturnType<typeof jobRoleUser>>[]=[];
 const setting=must('setting',await db.from('organizations').select('stock_transfer_mode').eq('id',ORG_ID).single());
 let sentTransfer='';
 try {
  for(const [suffix,role,key] of [['sender','Admin',null],['receiver','Engineer','field_user']] as const) {
   const actor = await jobRoleUser({ jobRole: key ?? 'administrator', role, org: ORG_ID, service: db, run: `${suffix}-${run}`, displayName: suffix });
   users.push(actor.id); actors.push(actor);
   if (key === null) must('legacy sender role', await db.from('profiles').update({ built_in_role: null }).eq('id', actor.id).select('id').single());
  }
  const sender=serviceClient('AC-SITE-009 setup');
  const signed = await sender.auth.signInWithPassword({email:actors[0].email,password:actors[0].password}); if(signed.error) throw signed.error;
  must('transfer mode',await sender.rpc('set_stock_transfer_mode',{p_mode:'two_step'}));
  const unit=must('unit',await db.from('stock_units').insert({org_id:ORG_ID,code:run.slice(0,8),name:'Piece',whole_only:true}).select('id').single()).id;
  const item=must('item',await db.from('stock_items').insert({org_id:ORG_ID,code:run.slice(0,8),name:`Goods ${run}`,unit_id:unit,needs_quality_check:true}).select('id').single()).id;
  const wh:string[]=[]; for(const name of ['Origin','Destination']) wh.push(must('location',await db.from('stock_warehouses').insert({org_id:ORG_ID,code:`${name}-${run.slice(0,8)}`,name:`${name} ${run}`,kind:'central'}).select('id').single()).id);
  must('opening stock',await sender.rpc('create_stock_document',{p_header:{kind:'receive',warehouse_id:wh[0]},p_lines:[{item_id:item,quantity:10,unit_cost:0,rejected:0}],p_post:true}));
  const transfer=must('send',await sender.rpc('send_stock_transfer',{p_header:{warehouse_id:wh[0],to_warehouse_id:wh[1],to_user_id:users[1]},p_lines:[{item_id:item,quantity:10}],p_client_request_id:crypto.randomUUID()}));
  sentTransfer=transfer as string;
  await page.goto('/login'); await page.getByLabel(/email/i).fill(actors[1].email); await page.getByLabel(/password/i).fill(actors[1].password); await page.getByRole('button',{name:/sign in/i}).click(); await expect(page).toHaveURL(/\/my$/);
  await page.getByRole('region', { name: 'A delivery for you' }).getByRole('link',{name:/Count and confirm/}).click(); await expect(page).toHaveURL(new RegExp(`/stock/transfers/${transfer}$`)); await expect(page.getByText(`Goods ${run}`,{exact:false})).toBeVisible();
  await page.getByRole('textbox',{name:'Counted',exact:true}).fill('9'); await page.getByRole('textbox',{name:'Accepted',exact:true}).fill('9');
  await page.getByRole('combobox',{name:/quality/i}).selectOption('pass'); await page.getByRole('button',{name:'Confirm receipt',exact:true}).click();
  await expect(page.getByRole('button',{name:'Confirm receipt',exact:true})).toHaveCount(0);
  await page.reload(); await expect(page.getByText(/1 (\S+ )?short/)).toBeVisible();
  const line=must('count saved',await db.from('stock_transfer_lines').select('qty_counted,qty_accepted,quality_result').eq('transfer_id',transfer).single());
  expect(Number(line.qty_counted)).toBe(9); expect(Number(line.qty_accepted)).toBe(9); expect(line.quality_result).toBe('pass');
 } finally {
  // An open shortfall makes the app refuse every later switch back to one-step, so the Admin closes it first.
  if(sentTransfer) await closeShortfalls(db,sentTransfer);
  await setTransferMode(setting.stock_transfer_mode==='two_step'?'two_step':'one_step');
  if(users.length) await db.from('profiles').update({status:'inactive'}).in('id',users);
 }
});
