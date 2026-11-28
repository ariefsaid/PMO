import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { checkActionTarget, GLOBAL_DENY_COLUMN } from './rules.ts';

Deno.test('AC-ACG-004 closed targets and transitions', () => {
  for (const name of ['approve','reject','return','decide','post','pay','cancel','void','delete','archive','activate','release','reverse']) {
    assertStringIncludes(checkActionTarget({ target: `x_${name}_y`, fixed: {} }) ?? '', 'closed');
  }
  for (const target of ['set_project_contract_value','user_settings','transition_project','transition_work_order']) {
    assertStringIncludes(checkActionTarget({ target, fixed: { p_to: 'Submitted' } }) ?? '', 'closed');
  }
  assertEquals(checkActionTarget({ target: 'transition_expense_claim', fixed: { p_to: 'Submitted' } }), undefined);
  assertStringIncludes(checkActionTarget({ target: 'transition_expense_claim', fixed: { p_to: 'Approved' } }) ?? '', 'Submitted');
  assertStringIncludes(checkActionTarget({ target: 'operator_fn', fixed: {} }, ['operator_fn']) ?? '', 'closed');
});
Deno.test('AC-ACG-006 global denied columns', () => {
  for (const name of ['org_id','import_batch_id','imported_at','import_key','client_request_id','file_url','storage_path','external_link','access_token','secret','email','phone']) assertEquals(GLOBAL_DENY_COLUMN.test(name), true, name);
  assertEquals(GLOBAL_DENY_COLUMN.test('name'), false);
});
