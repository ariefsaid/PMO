#!/usr/bin/env node
/**
 * Guard (#2059): the UI stays on ONE button system, ONE avatar, sentence-case labels.
 * Fails on, in app source (tests and vendored reui/shadcn excluded):
 *   uppercase   a CSS `uppercase` class (labels are sentence case; codes are typed in caps)
 *   button      a <Button> className that sets its own height or text size, or a <Link>/<a>/<button>
 *               hand-styled as a button (rounded + border-input or bg-primary): use <Button> /
 *               buttonClasses(variant, size) with the DESIGN.md sizes (default 38px, sm 30px, icon)
 *   button-default a <Button> without an explicit variant (defaults to a filled primary action)
 *   raw-control  a native <input>, <select> or <textarea> outside an approved control exception
 *   avatar      a hand-built initials circle (rounded-full + place-items-center + bg-secondary) or the
 *               retired per-person --avatar-N hues: use <Avatar> from src/components/ui/Avatar
 *   raw-table   a hand-written <table> in app source (pages/src/components; src/components/ui/,
 *               src/components/print/ and the vendored dirs are exempt)
 *   page-spacing a Tailwind padding/margin/gap/space utility inside a string or template literal in
 *               a pmo-portal/pages component (any negative, [arbitrary] or prefixed form counts)
 * Existing exceptions live in ALLOW (path -> rule, reason) or STRUCTURAL_ALLOW (path, rule, exact
 * count, reason); stale or over-count entries fail so an exception cannot silently spread.
 * raw-table and page-spacing are a RATCHET: scripts/ui-handwritten-baseline.json holds today's
 * per-file counts and may only shrink — a file not in the baseline must be at zero, a count above
 * the baseline fails, a count below it fails as stale, --update-handwritten-baseline rewrites the
 * file but never raises a count and never adds a key, and against origin/dev no key may be added
 * and no count may rise (skipped quietly when the ref or the file is absent there).
 *
 * Run: node scripts/check-ui-system.mjs [--self-test] [--update-handwritten-baseline]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative } from 'node:path';
import { createRequire } from 'node:module';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ts = createRequire(resolve(REPO, 'pmo-portal/package.json'))('typescript');
const ROOTS = ['pmo-portal/pages', 'pmo-portal/src', 'pmo-portal/components'];
const SKIP = /(\.test\.|\/__tests__\/|\/reui\/|\/shadcn\/|\.d\.ts$)/;

/** path -> { rule, reason } — each must still match, or the entry is stale. */
export const ALLOW = {
  'pmo-portal/src/components/EnvBadge.tsx': { rule: 'uppercase', reason: 'environment code badge (STAGING), a code not a label' },
  'pmo-portal/src/components/ui/ConfirmDialog.tsx': { rule: 'button', reason: '44px mobile sheet buttons' },
};

const STRUCTURAL_ALLOW = [
  { path: 'pmo-portal/src/components/tasks/TaskProofPanel.tsx', rule: 'button-default', count: 1, reason: 'Mark done is the single filled action; Add photo, Add document and Remove are outline or ghost.' },
  { path: 'pmo-portal/pages/project-detail/tabs/DocumentFormModal.tsx', rule: 'raw-control', count: 1, reason: 'Visible file input in the add-document form (pick the file with the document); there is no shared file-picker primitive.' },
  { path: 'pmo-portal/pages/work-order-detail/InspectionsSection.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden report-file input opened by the Attach report button; there is no shared file-picker primitive.' },
  { path: 'pmo-portal/pages/work-order-detail/WorkOrderDocumentActions.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden file input opened by FileCell upload/replace buttons for work-order documents; there is no shared file-picker primitive.' },
  { path: 'pmo-portal/src/components/tasks/TaskProofPanel.tsx', rule: 'raw-control', count: 2, reason: 'Visually hidden file inputs (camera and document) opened by their buttons; there is no shared file-picker primitive for a hidden capture input.' },
  { path: 'pmo-portal/pages/AdministrationExchangeRates.tsx', rule: 'button-default', count: 1, reason: 'Upload rates is the filled create action; the peer action is explicitly outline.' },
  { path: 'pmo-portal/pages/admin/CostAttribution.tsx', rule: 'button-default', count: 1, reason: 'Add rule is the single filled create action for this list.' },
  { path: 'pmo-portal/pages/admin/PersonClearance.tsx', rule: 'button-default', count: 1, reason: 'Record selected is the single filled action once items are ticked; the per-item actions are outline or ghost.' },
  { path: 'pmo-portal/pages/admin/OrgProjectClassificationOptions.tsx', rule: 'button-default', count: 1, reason: 'Save options is the form submit action; the view has no competing filled action.' },
  { path: 'pmo-portal/pages/admin/OrgProjectNumberPattern.tsx', rule: 'button-default', count: 1, reason: 'Save pattern is the form submit action; Cancel is explicitly ghost.' },
  { path: 'pmo-portal/pages/procurement/VendorWithholdingSlipDetails.tsx', rule: 'button-default', count: 1, reason: 'Reload is the sole recovery action in the failed detail state; Close is explicitly outline.' },
  { path: 'pmo-portal/pages/project-detail/ProjectOdooLink.tsx', rule: 'button-default', count: 2, reason: 'Use this plan and Link are primary transitions in mutually exclusive setup states.' },
  { path: 'pmo-portal/pages/project-detail/tabs/DocumentsBulkBar.tsx', rule: 'button-default', count: 1, reason: 'Review change is the filled action only after a bulk status is selected.' },
  { path: 'pmo-portal/pages/project-detail/tabs/TaskRecordDrawer.tsx', rule: 'button-default', count: 1, reason: 'Edit is the drawer header action; Open full page is explicitly outline.' },
  { path: 'pmo-portal/pages/stock/StockReorder.tsx', rule: 'button-default', count: 2, reason: 'Accept suggestion and Save are filled actions in the mutually exclusive view and edit states.' },
  { path: 'pmo-portal/src/components/comments/CommentsSection.tsx', rule: 'button-default', count: 1, reason: 'Post comment is the single filled submit action for the composer.' },
  { path: 'pmo-portal/src/components/integrations/InvoicePairReview.tsx', rule: 'button-default', count: 1, reason: 'Count each once confirms the clear-pairing set; it is the lone filled action in that state.' },
  { path: 'pmo-portal/src/components/integrations/odoo/OdooConnectionCard.tsx', rule: 'button-default', count: 1, reason: 'Activate is the filled transition after selecting the Odoo company.' },
  { path: 'pmo-portal/src/components/integrations/odoo/OdooMapOnce.tsx', rule: 'button-default', count: 1, reason: 'Accept all is the mapping form submit action.' },
  { path: 'pmo-portal/src/components/procurement/ProcurementBlock.tsx', rule: 'button-default', count: 3, reason: 'Approve, New procurement and the drawer main transition are existing screen actions; the procurement render pass still owns their state-by-state primary review.' },
  { path: 'pmo-portal/pages/Administration.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned native control is retained; A1 adds the guard without changing Administration behavior.' },
  { path: 'pmo-portal/pages/MasterData.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned native control is retained; A1 adds the guard without changing Master Data behavior.' },
  { path: 'pmo-portal/pages/MyTasks.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned native control is retained; A1 adds the guard without changing My Tasks behavior.' },
  { path: 'pmo-portal/pages/ProcurementDetails.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned native control is retained; A1 adds the guard without changing procurement detail behavior.' },
  { path: 'pmo-portal/pages/equipment/EquipmentCostingForm.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/expenses/ExpenseClaimFormModal.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/expenses/ExpenseReceiptsCard.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/siteReports/SiteReportPhotos.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden camera/file picker opened by the two photo Buttons; no shared file control exists.' },
  { path: 'pmo-portal/pages/siteReports/SiteCheckpoints.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden camera/file picker opened by the Take photo Button; no shared file control exists.' },
  { path: 'pmo-portal/pages/safetyDays/ToolboxPart.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden file input opened by its button for the attendance photo (#2596); no shared file-picker primitive for a hidden capture input.' },
  { path: 'pmo-portal/pages/quantityChanges/QuantityChangeDetail.tsx', rule: 'raw-control', count: 1, reason: 'Visually hidden file picker opened by the Attach file button; no shared file control exists (same exception as the site report photos).' },
  { path: 'pmo-portal/pages/procurement/LedgerFileCell.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned native control is retained; A1 adds the guard without changing procurement file behavior.' },
  { path: 'pmo-portal/pages/procurement/ProcurementDecisionZone.tsx', rule: 'raw-control', count: 6, reason: 'Existing approval form controls are outside A1 ownership; this guard preserves their behavior and caps the baseline.' },
  { path: 'pmo-portal/pages/procurement/ProcurementFilesSubsection.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/procurement/SubcontractBillLines.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/procurement/VendorBillTaxFields.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/procurement/VendorInvoiceCaptureFields.tsx', rule: 'raw-control', count: 1, reason: 'Existing form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/project-budget/BudgetLineItemEditor.tsx', rule: 'raw-control', count: 6, reason: 'Existing budget editor controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/pages/project-budget/BudgetModeSwitchDialog.tsx', rule: 'raw-control', count: 1, reason: 'Existing budget dialog control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/project-budget/BudgetPasteRowsDialog.tsx', rule: 'raw-control', count: 1, reason: 'Existing budget dialog control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/project-budget/BudgetVersionActions.tsx', rule: 'raw-control', count: 1, reason: 'Existing budget action control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/project-budget/DistributionGrid.tsx', rule: 'raw-control', count: 8, reason: 'Existing budget distribution controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/pages/project-detail/MilestoneStrip.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned control is retained; A1 adds the guard without changing milestone behavior.' },
  { path: 'pmo-portal/pages/project-detail/WorkOrderAcceptanceModal.tsx', rule: 'raw-control', count: 1, reason: 'Existing screen-owned control is retained; A1 adds the guard without changing acceptance behavior.' },
  { path: 'pmo-portal/pages/project-detail/budget/BudgetVersionsDrawer.tsx', rule: 'raw-control', count: 2, reason: 'Existing budget drawer controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/pages/project-detail/tabs/DocumentsBulkBar.tsx', rule: 'raw-control', count: 1, reason: 'Existing bulk status control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/project-detail/tabs/DocumentsDialogs.tsx', rule: 'raw-control', count: 1, reason: 'Existing document dialog control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/pages/sales/DealParts.tsx', rule: 'raw-control', count: 2, reason: 'Existing sales form controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/src/auth/authFormPrimitives.tsx', rule: 'raw-control', count: 1, reason: 'Auth form primitive is outside this task scope and its native field remains untouched.' },
  { path: 'pmo-portal/src/components/builder/AIComposerModal.tsx', rule: 'raw-control', count: 1, reason: 'Existing builder composer control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/src/components/builder/PanelEditorForm.tsx', rule: 'raw-control', count: 1, reason: 'Existing builder form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/src/components/import/procurementCycle/ProcurementCycleImportWizard.tsx', rule: 'raw-control', count: 2, reason: 'Existing import wizard controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/src/components/integrations/TaskListMatchReview.tsx', rule: 'raw-control', count: 2, reason: 'Existing integration review controls are outside A1 ownership and are retained as shipped.' },
  { path: 'pmo-portal/src/components/legal/AnalyticsOptOutToggle.tsx', rule: 'raw-control', count: 1, reason: 'The native toggle input supplies the existing consent control semantics; this is outside A1 ownership.' },
  { path: 'pmo-portal/src/components/panel/ArtifactSlot.tsx', rule: 'raw-control', count: 1, reason: 'Existing artifact input is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/src/components/panel/QuestionChips.tsx', rule: 'raw-control', count: 3, reason: 'The question card owns its native option radios and free-text answer field; there is no shared radio-field primitive.' },
  { path: 'pmo-portal/src/components/ui/DataTableDesktop.tsx', rule: 'raw-control', count: 1, reason: 'The shared table owns its native selection control to preserve the browser checkbox semantics.' },
  { path: 'pmo-portal/src/components/ui/DateField.tsx', rule: 'raw-control', count: 2, reason: 'DateField owns the typed input and the coarse-pointer native date input that implement the shared date field.' },
  { path: 'pmo-portal/src/components/ui/FormFields.tsx', rule: 'raw-control', count: 6, reason: 'FormFields owns the native input, select and textarea elements that implement the shared field primitives.' },
  { path: 'pmo-portal/src/components/ui/TableControls.tsx', rule: 'raw-control', count: 1, reason: 'SearchMini owns the native search input so browser search semantics stay inside the shared control.' },
  { path: 'pmo-portal/components/project-status/ProjectTransitionConfirm.tsx', rule: 'raw-control', count: 1, reason: 'Existing transition form control is outside A1 ownership and is retained as shipped.' },
  { path: 'pmo-portal/components/project-status/WinDetailsFields.tsx', rule: 'raw-control', count: 1, reason: 'Existing win detail controls are outside A1 ownership and are retained as shipped.' },
];

// -- handwritten ratchet (raw-table / page-spacing): per-file counts may only go down ---------------
const BASELINE_FILE = 'scripts/ui-handwritten-baseline.json';
const RATCHET_RULES = ['raw-table', 'page-spacing'];
const RAW_TABLE_EXCLUDE = /^pmo-portal\/src\/components\/(?:ui|print)\//; // the shared grid and print-only markup own their tables
const PAGES_SCOPE = /^pmo-portal\/pages\//; // page-spacing is a page-file rule
const SPACING_PROPS = 'p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y';

const RULES = {
  button: (line) =>
    /<Button\b[^>]*className="[^"]*(?<![-\w])(h-\d|h-\[|text-xs|text-sm|text-\[)/.test(line) ||
    /<(Link|a|button)\b[^>]*className="[^"]*\brounded-(md|lg)\b[^"]*(border-input|bg-primary\b)/.test(line),
  avatar: (line) =>
    /--avatar-\d|avatarHue/.test(line) ||
    (/rounded-full/.test(line) && /place-items-center|items-center justify-center/.test(line) && /\bsize-\d/.test(line) && /bg-secondary\b/.test(line) && /text-\[|font-(bold|semibold)/.test(line)),
};

/** Read JSX opening tags without stopping at `>` inside a quoted value or brace expression. */
function findOpeningTags(source, tagName) {
  const startPattern = new RegExp(`<${tagName}\\b(?=[\\s/>])`, 'g');
  const openings = [];
  let match;

  while ((match = startPattern.exec(source))) {
    let index = startPattern.lastIndex;
    let expressionDepth = 0;
    let quote = null;
    let escaped = false;

    for (; index < source.length; index += 1) {
      const character = source[index];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === quote) quote = null;
        continue;
      }
      if (character === '"' || character === "'" || character === '`') {
        quote = character;
        continue;
      }
      if (character === '{') {
        expressionDepth += 1;
        continue;
      }
      if (character === '}' && expressionDepth > 0) {
        expressionDepth -= 1;
        continue;
      }
      if (character === '>' && expressionDepth === 0) break;
    }

    if (index < source.length) {
      openings.push({
        attributes: source.slice(startPattern.lastIndex, index),
        line: source.slice(0, match.index).split('\n').length,
      });
    }
  }

  return openings;
}

export function scan(path, text) {
  const hits = [];
  // Password guidance may say "uppercase"; only a class declaration is a style violation.
  if (/\buppercase\b/.test(text)) {
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const variables = new Map();
    const collect = (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) variables.set(node.name.text, node.initializer);
      ts.forEachChild(node, collect);
    };
    collect(source);
    const containsUppercase = (node, seen = new Set()) => {
      if (!node) return false;
      if (ts.isIdentifier(node) && variables.has(node.text) && !seen.has(node.text)) {
        seen.add(node.text);
        return containsUppercase(variables.get(node.text), seen);
      }
      if (ts.isStringLiteralLike(node) || [ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail].includes(node.kind)) return /\buppercase\b/.test(node.text);
      if (ts.isPropertyAssignment(node) && /\buppercase\b/.test(node.name.getText(source))) return true;
      return Boolean(ts.forEachChild(node, (child) => containsUppercase(child, seen)));
    };
    const visit = (node) => {
      if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && node.name.getText(source).replace(/['"]/g, '') === 'className' && containsUppercase(node.initializer)) {
        hits.push({ path, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, rule: 'uppercase' });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  text.split('\n').forEach((line, i) => {
    for (const [rule, test] of Object.entries(RULES)) if (test(line)) hits.push({ path, line: i + 1, rule });
  });
  for (const opening of findOpeningTags(text, 'Button')) {
    if (!/(?:^|\s)variant\s*=/.test(opening.attributes)) {
      hits.push({ path, line: opening.line, rule: 'button-default' });
    }
  }
  for (const tagName of ['input', 'select', 'textarea']) {
    for (const opening of findOpeningTags(text, tagName)) {
      hits.push({ path, line: opening.line, rule: 'raw-control' });
    }
  }
  if (/\.tsx$/.test(path) && !SKIP.test(path)) {
    if (!RAW_TABLE_EXCLUDE.test(path)) {
      for (const opening of findOpeningTags(text, 'table')) hits.push({ path, line: opening.line, rule: 'raw-table' });
    }
    if (PAGES_SCOPE.test(path)) {
      const literals = [];
      const collect = (node) => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || [ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail].includes(node.kind)) literals.push(node);
        ts.forEachChild(node, collect);
      };
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      collect(source);
      // One occurrence per utility token; variant prefixes (md:, hover:) and `!` just precede it, so
      // they change nothing. The raw slice keeps delimiters, so a dynamic `p-${n}` tail counts too.
      const spacing = new RegExp(`(?<![\\w-])-?(?:${SPACING_PROPS})-\\S+`, 'g');
      for (const node of literals) {
        const start = node.getStart(source);
        const raw = text.slice(start, node.getEnd());
        const base = source.getLineAndCharacterOfPosition(start).line + 1;
        let newlines = 0;
        let prev = 0;
        for (const match of raw.matchAll(spacing)) {
          for (let i = prev; i < match.index; i += 1) if (raw[i] === '\n') newlines += 1;
          prev = match.index;
          hits.push({ path, line: base + newlines, rule: 'page-spacing' });
        }
      }
    }
  }
  return hits;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name) && !SKIP.test(p)) out.push(p);
  }
  return out;
}

export function evaluate(hits) {
  const used = new Set();
  const failures = [];
  const structuralHits = new Map();
  const structuralAllow = new Map(STRUCTURAL_ALLOW.map((entry) => [`${entry.path}#${entry.rule}`, entry]));

  for (const h of hits) {
    if (RATCHET_RULES.includes(h.rule)) continue; // ratchet rules are checked against the baseline, not the allowlists
    if (h.rule === 'button-default' || h.rule === 'raw-control') {
      const key = `${h.path}#${h.rule}`;
      const group = structuralHits.get(key) ?? [];
      group.push(h);
      structuralHits.set(key, group);
      continue;
    }
    const a = ALLOW[h.path];
    if (a && a.rule === h.rule) used.add(h.path);
    else failures.push(`${h.path}:${h.line} ${h.rule}`);
  }
  for (const p of Object.keys(ALLOW)) if (!used.has(p)) failures.push(`${p} stale allowlist entry (${ALLOW[p].rule})`);

  for (const [key, matches] of structuralHits) {
    const allowed = structuralAllow.get(key);
    if (!allowed) {
      for (const hit of matches) failures.push(`${hit.path}:${hit.line} ${hit.rule}`);
      continue;
    }
    if (matches.length < allowed.count) {
      failures.push(`${allowed.path} stale allowlist entry (${allowed.rule}; expected ${allowed.count}, found ${matches.length})`);
    }
    for (const hit of matches.slice(allowed.count)) {
      failures.push(`${hit.path}:${hit.line} ${hit.rule} (allowlist cap ${allowed.count}; ${allowed.reason})`);
    }
  }

  for (const [key, allowed] of structuralAllow) {
    if (!structuralHits.has(key)) {
      failures.push(`${allowed.path} stale allowlist entry (${allowed.rule}; ${allowed.reason})`);
    }
  }
  return failures;
}

/** Per-file occurrence counts for the ratchet rules: { path -> { rule -> n } }. */
export function handwrittenCounts(hits) {
  const counts = {};
  for (const h of hits) {
    if (!RATCHET_RULES.includes(h.rule)) continue;
    const rules = (counts[h.path] ??= {});
    rules[h.rule] = (rules[h.rule] ?? 0) + 1;
  }
  return counts;
}

/** Ratchet enforcement: zero off-baseline, never above the baseline, stale below it. */
export function evaluateHandwritten(hits, baseline) {
  const counts = handwrittenCounts(hits);
  const failures = [];
  for (const path of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
    for (const rule of RATCHET_RULES) {
      const actual = counts[path]?.[rule] ?? 0;
      const allowed = Number(baseline[path]?.[rule] ?? 0);
      if (!baseline[path]) {
        if (actual > 0) failures.push(`${path}: ${rule} ${actual} occurrence(s), but the file is not in ${BASELINE_FILE} and must be at zero — use the shared grid (src/components/ui/DataTable) for tables, or put spacing in a shared layout component under src/components/ui/, not in the page.`);
      } else if (actual > allowed) {
        const remedy = rule === 'raw-table' ? 'use the shared grid (src/components/ui/DataTable) instead of a hand-written table' : 'put spacing in a shared layout component under src/components/ui/, not in the page';
        failures.push(`${path}: ${rule} ${actual} vs baseline ${allowed} — lower it: ${remedy}.`);
      } else if (actual < allowed) {
        failures.push(`${path}: ${rule} ${actual} vs baseline ${allowed} — the baseline is stale (counts may only shrink); run node scripts/check-ui-system.mjs --update-handwritten-baseline.`);
      }
    }
  }
  return failures;
}

/** The next baseline: today's counts, but never above the existing ones and never a new key. */
export function updateBaseline(existing, counts) {
  if (existing === null) return JSON.parse(JSON.stringify(counts)); // first introduction: bootstrap with today's counts
  const next = {};
  for (const [path, rules] of Object.entries(existing)) {
    const merged = {};
    for (const rule of RATCHET_RULES) {
      const kept = Math.min(Number(rules[rule] ?? 0), counts[path]?.[rule] ?? 0);
      if (kept > 0) merged[rule] = kept;
    }
    if (Object.keys(merged).length) next[path] = merged;
  }
  return next;
}

/** Errors when the head baseline adds a key or raises a count against the base (origin/dev) one. */
export function compareHandwritten(base, head) {
  const errors = [];
  for (const [path, rules] of Object.entries(head)) {
    const baseRules = base?.[path];
    if (!baseRules) {
      errors.push(`${path}: added to ${BASELINE_FILE} (not on the base)`);
      continue;
    }
    for (const rule of RATCHET_RULES) {
      const headCount = Number(rules[rule] ?? 0);
      const baseCount = Number(baseRules[rule] ?? 0);
      if (headCount > baseCount) errors.push(`${path}: ${rule} count risen ${baseCount} -> ${headCount}`);
    }
  }
  return errors;
}

/** One summary line: the two app-wide totals. */
function summaryLine(counts) {
  const total = (rule) => Object.values(counts).reduce((sum, rules) => sum + (rules[rule] ?? 0), 0);
  const files = (rule) => Object.values(counts).filter((rules) => (rules[rule] ?? 0) > 0).length;
  return `handwritten ratchet totals: raw-table ${total('raw-table')} in ${files('raw-table')} file(s), page-spacing ${total('page-spacing')} in ${files('page-spacing')} file(s)`;
}

function selfTest() {
  const bad = {
    uppercase: '<p className="text-[11px] uppercase tracking-wide">Status</p>',
    uppercaseDynamic: '<p className={cn("text-control", active && "uppercase")}>Status</p>',
    uppercaseVariable: 'const labelClass = "uppercase"; <p className={labelClass}>Status</p>',
    uppercaseMultiline: '<p className={cn(\n"uppercase"\n)}>Status</p>',
    button: '<Button variant="outline" className="h-9 px-2">Go</Button>',
    buttonDefault: '<Button onClick={save}>Save</Button>',
    nativeInput: '<input type="text" aria-label="Name" />',
    nativeSelect: '<select aria-label="Status"><option>Open</option></select>',
    nativeTextarea: '<textarea aria-label="Notes" />',
    button2: '<Link className="rounded-md border border-input px-3" to="/x">Go</Link>',
    avatar: '<span className="grid size-6 place-items-center rounded-full bg-secondary text-[11px] font-bold">RK</span>',
    avatar2: "style={{ background: 'hsl(var(--avatar-2))' }}",
  };
  const good = ['<Button variant="outline" size="sm" className="w-full">Go</Button>', '<span className="rounded-full bg-primary size-2" />', '<p className="text-control">Use uppercase and lowercase letters.</p>'];
  const structuralRules = {
    buttonDefault: 'button-default',
    nativeInput: 'raw-control',
    nativeSelect: 'raw-control',
    nativeTextarea: 'raw-control',
  };
  for (const [k, line] of Object.entries(bad)) {
    const hits = scan('x.tsx', line);
    if (!hits.length) throw new Error(`self-test: ${k} not caught`);
    if (structuralRules[k] && !hits.some((hit) => hit.rule === structuralRules[k])) {
      throw new Error(`self-test: ${k} did not trigger ${structuralRules[k]}`);
    }
  }
  for (const line of good) if (scan('x.tsx', line).length) throw new Error(`self-test: false positive on ${line}`);
  if (!evaluate([]).some((f) => f.includes('stale'))) throw new Error('self-test: stale entry not caught');

  // -- handwritten ratchet: raw-table / page-spacing -------------------------------------------
  const pagesPath = 'pmo-portal/pages/Demo.tsx';
  for (const [name, p, src] of [
    ['raw-table in a page', pagesPath, '<table className="w-full"><tbody /></table>'],
    ['raw-table in src outside ui/print', 'pmo-portal/src/components/finance/X.tsx', '<table />'],
  ]) {
    if (!scan(p, src).some((h) => h.rule === 'raw-table')) throw new Error(`self-test: ${name} not caught`);
  }
  for (const p of ['pmo-portal/src/components/ui/T.tsx', 'pmo-portal/src/components/print/Label.tsx', 'pmo-portal/src/components/reui/T.tsx', 'pmo-portal/src/components/shadcn/T.tsx', 'pmo-portal/pages/T.test.tsx', 'pmo-portal/src/x/table.ts']) {
    if (scan(p, '<table />').some((h) => h.rule === 'raw-table')) throw new Error(`self-test: raw-table must not fire in ${p}`);
  }
  const spacingSample = '<div className="p-2 m-4 md:px-3 hover:py-1 -mt-2 pe-[10px] gap-x-2 space-y-1">x</div>';
  const spacingInPage = scan(pagesPath, spacingSample).filter((h) => h.rule === 'page-spacing');
  if (spacingInPage.length !== 8) throw new Error(`self-test: page-spacing must count each occurrence (responsive/state, negative, arbitrary), got ${spacingInPage.length}`);
  if (scan(pagesPath, 'const c = `p-${size}`;').filter((h) => h.rule === 'page-spacing').length !== 1) throw new Error('self-test: dynamic template-string spacing must count');
  for (const p of ['pmo-portal/src/lib/x.tsx', 'pmo-portal/pages/T.test.tsx', 'pmo-portal/pages/sub/x.ts']) {
    if (scan(p, spacingSample).some((h) => h.rule === 'page-spacing')) throw new Error(`self-test: page-spacing must not fire in ${p}`);
  }
  // a file not in the baseline must have zero
  let f = evaluateHandwritten([{ path: pagesPath, line: 3, rule: 'raw-table' }, { path: pagesPath, line: 3, rule: 'raw-table' }], {});
  if (f.length !== 1 || !f[0].includes(pagesPath) || !f[0].includes('raw-table 2') || !f[0].includes('DataTable')) throw new Error(`self-test: not-in-baseline must fail naming the remedy, got: ${f[0]}`);
  if (evaluateHandwritten([], {}).length) throw new Error('self-test: a tree at zero passes an empty baseline');
  // a count above its baseline fails, naming file, rule, baseline and actual, and says what to do instead
  const threeSpacing = Array.from({ length: 3 }, () => ({ path: pagesPath, line: 3, rule: 'page-spacing' }));
  f = evaluateHandwritten(threeSpacing, { [pagesPath]: { 'page-spacing': 1, 'raw-table': 0 } });
  if (f.length !== 1 || !f[0].includes('page-spacing 3 vs baseline 1') || !f[0].includes('shared layout component')) throw new Error(`self-test: over-baseline message, got: ${f[0]}`);
  if (evaluateHandwritten(threeSpacing, { [pagesPath]: { 'page-spacing': 3 } }).length) throw new Error('self-test: a file at its baseline must pass');
  // a count below its baseline is stale and names the update command
  f = evaluateHandwritten([], { [pagesPath]: { 'page-spacing': 4 } });
  if (f.length !== 1 || !f[0].includes('page-spacing 0 vs baseline 4') || !f[0].includes('--update-handwritten-baseline')) throw new Error(`self-test: stale message, got: ${f[0]}`);
  // --update-handwritten-baseline never raises a count and never adds a key
  let updated = updateBaseline({ [pagesPath]: { 'raw-table': 1 } }, { [pagesPath]: { 'raw-table': 3 }, 'pmo-portal/pages/New.tsx': { 'page-spacing': 2 } });
  if (JSON.stringify(updated) !== JSON.stringify({ [pagesPath]: { 'raw-table': 1 } })) throw new Error(`self-test: update must never raise a count or add a key, got ${JSON.stringify(updated)}`);
  updated = updateBaseline({ [pagesPath]: { 'raw-table': 3, 'page-spacing': 2 } }, { [pagesPath]: { 'page-spacing': 1 } });
  if (JSON.stringify(updated) !== JSON.stringify({ [pagesPath]: { 'page-spacing': 1 } })) throw new Error(`self-test: update must lower to today and drop zeros, got ${JSON.stringify(updated)}`);
  if (JSON.stringify(updateBaseline(null, { [pagesPath]: { 'raw-table': 2 } })) !== JSON.stringify({ [pagesPath]: { 'raw-table': 2 } })) throw new Error('self-test: the first update bootstraps with today\u2019s counts');
  // against the base no key may be added and no count may rise — including the mutation case
  if (compareHandwritten({ [pagesPath]: { 'raw-table': 2 } }, { [pagesPath]: { 'raw-table': 1 } }).length) throw new Error('self-test: a shrunk baseline must pass against the base');
  f = compareHandwritten({ [pagesPath]: { 'raw-table': 1 } }, { [pagesPath]: { 'raw-table': 2 } });
  if (f.length !== 1 || !f[0].includes('raw-table') || !f[0].includes('risen')) throw new Error(`self-test: mutation — a raised baseline count must be rejected against the base, got: ${f[0]}`);
  f = compareHandwritten({ [pagesPath]: { 'raw-table': 1 } }, { [pagesPath]: { 'raw-table': 1 }, 'pmo-portal/pages/New.tsx': { 'page-spacing': 1 } });
  if (f.length !== 1 || !f[0].includes('added')) throw new Error(`self-test: a key added against the base must be rejected, got: ${f[0]}`);
  console.log('check-ui-system self-test ok');
}

if (process.argv.includes('--self-test')) selfTest();
else if (process.argv.includes('--update-handwritten-baseline')) {
  const hits = ROOTS.flatMap((r) => walk(join(REPO, r))).flatMap((f) => scan(relative(REPO, f), readFileSync(f, 'utf8')));
  const counts = handwrittenCounts(hits);
  const existingPath = join(REPO, BASELINE_FILE);
  const existing = existsSync(existingPath) ? JSON.parse(readFileSync(existingPath, 'utf8')) : null;
  writeFileSync(existingPath, JSON.stringify(updateBaseline(existing, counts), null, 2) + '\n');
  console.log(`${BASELINE_FILE} updated (${existing ? 'never raised a count, never added a key' : 'bootstrapped with today\u2019s counts'})`);
  console.log(summaryLine(counts));
} else {
  const hits = ROOTS.flatMap((r) => walk(join(REPO, r))).flatMap((f) => scan(relative(REPO, f), readFileSync(f, 'utf8')));
  const failures = evaluate(hits);
  const counts = handwrittenCounts(hits);
  const baselinePath = join(REPO, BASELINE_FILE);
  if (existsSync(baselinePath)) {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    failures.push(...evaluateHandwritten(hits, baseline));
    // Against origin/dev the committed baseline may never add a key or raise a count; skipped
    // quietly when the ref or the file is absent there (same git-show approach as the layout guard).
    const ref = process.env.UI_HANDWRITTEN_BASE || 'origin/dev';
    if (spawnSync('git', ['cat-file', '-e', `${ref}:${BASELINE_FILE}`], { cwd: REPO }).status === 0) {
      const base = JSON.parse(spawnSync('git', ['show', `${ref}:${BASELINE_FILE}`], { cwd: REPO, encoding: 'utf8' }).stdout);
      failures.push(...compareHandwritten(base, baseline).map((error) => `${error} (against ${ref})`));
    }
  } else {
    failures.push(`${BASELINE_FILE} is missing; run node scripts/check-ui-system.mjs --update-handwritten-baseline`);
  }
  console.log(summaryLine(counts));
  if (failures.length) {
    console.error('UI system guard failed (#2059):\n' + failures.map((f) => '  ' + f).join('\n'));
    process.exit(1);
  }
  console.log('check-ui-system ok');
}
