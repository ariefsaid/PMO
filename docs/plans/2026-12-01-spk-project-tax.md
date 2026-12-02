# SPK project tax

1. Add failing component regressions for missing setup, inherited facts, zero, switches and delayed loading in WorkOrderFormModal.taxFromProject.test.tsx.
2. Replace editable tax controls with a summary and setup notice in pages/project-detail/WorkOrderFormModal.tsx; calculate directly from current project facts using existing parser. Keep body editing unchanged.
3. Mount WorkOrderListsProvider in pages/work-orders/NewWorkOrderModal.tsx and prove create payload selections. Translate notice in public/locales/{en,id}/project.json.
4. Run scoped guards, typecheck, touched eslint/tests and affected-e2e analysis; run browser proofs on the test box after committing and pushing.

AC-SPKT-001..003 owned by component tests; role screen journey covers authored draft. Batch: spk-project-tax local branch, sole writer, scoped proofs owned by worker; push and PR to dev under the takeover brief; no merge.


Owner-approved recovery: pass the existing project query refetch through WorkOrdersBoard → NewWorkOrderModal → WorkOrderFormModal; preserve mounted draft on refresh errors when cached project choices exist. Add loading, retryable error and preserved-input component regressions. Job journey opens the actual project link, a separate Administrator saves tax through the existing contract editor and SoD confirmation, then the author returns and refreshes explicitly. AC-SPKT-005/006 owned by component tests.


Verification commands (from pmo-portal unless stated):
- npm run typecheck
- npm run check:guards
- npx eslint --max-warnings=0 pages/project-detail/WorkOrderFormModal.tsx pages/project-detail/__tests__/WorkOrderFormModal.taxFromProject.test.tsx pages/project-detail/__tests__/WorkOrderFormModal.project.test.tsx pages/project-detail/__tests__/WorkOrderFormModal.areaGroup.test.tsx pages/project-detail/__tests__/WorkOrderForms.test.tsx pages/work-orders/NewWorkOrderModal.tsx pages/work-orders/NewWorkOrderModal.test.tsx pages/work-orders/WorkOrdersBoard.tsx e2e/AC-SPKT-JOB-001-project-tax.spec.ts
- npx vitest run pages/project-detail/__tests__/WorkOrderFormModal.taxFromProject.test.tsx pages/project-detail/__tests__/WorkOrderFormModal.project.test.tsx pages/project-detail/__tests__/WorkOrderFormModal.areaGroup.test.tsx pages/project-detail/__tests__/WorkOrderForms.test.tsx pages/work-orders/NewWorkOrderModal.test.tsx --maxWorkers=1
- Repository root: node scripts/affected-e2e.mjs (selection only; broad selection remains CI-owned)
- Test box: pmo-test-box ariefsaid/spk-project-tax unit <touched test files>
- Test box: pmo-test-box ariefsaid/spk-project-tax e2e <affected specs>

Takeover: PM role owns the inherited-tax creation journey; existing creation journeys use configured project tax instead of removed inputs. No Mac database operations.
