// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * #2984: the app decides what to say from a refusal's code, never from its wording or from a constraint name. A reworded message
 * or a renamed index would otherwise drop the person to a generic sentence. `parseRefusal` and `classifyMutationError` are the
 * one place that reads message text. Everything else asks them, or reads `code` and `details`.
 */
const ROOT = resolve(__dirname, '../../..');
const CLASSIFIER = ['src/lib/classifyMutationError.ts', 'src/lib/refusals.ts'];
const GENERATED = 'src/lib/supabase/database.types.ts';

/** How many matches each file still has. Lower an entry when you remove one, delete it at zero. Never raise or add one. */
const REMAINING: Record<string, number> = {
  // Database refusals. Unless the server already sends a detail, each waits for a code, detail or hint of its own.
  'pages/admin/People.tsx': 2,
  'pages/admin/SafetyLists.tsx': 1,
  'pages/admin/StockIssueCostSettings.tsx': 2,
  'pages/admin/useRuleErrorCopy.ts': 1,
  'pages/approvals/ReopenableApprovedSection.tsx': 3,
  'pages/crews/HeadCountSection.tsx': 1,
  'pages/crews/crewErrors.ts': 4,
  'pages/equipment/MachineStatusSection.tsx': 1,
  'pages/safetyDays/SafetyDayForm.tsx': 2,
  'pages/stock/StockWorkOrderTransfer.tsx': 2,
  'src/lib/adapterSeam/dispatch.ts': 9,
  'src/lib/adapterSeam/dispatchClient.ts': 1,
  'src/lib/adapterSeam/pushErrorCopy.ts': 2,
  'src/lib/db/budgets.ts': 1,
  'src/lib/db/workOrders.ts': 1,
  'src/lib/imprestRefusal.ts': 1,
  'src/lib/invite/inviteHandler.ts': 1,
  'src/lib/subcontracts/certificateErrors.ts': 1,
  // Refusals that already name a `FAMILY_CODE:`: `parseRefusal` can read these.
  'pages/admin/TaskTemplates.tsx': 3,
  'pages/crews/AttendanceTick.tsx': 1,
  'pages/crews/manpowerErrors.ts': 1,
  'pages/materialRequests/useMaterialRequestText.ts': 1,
  'pages/project-detail/tabs/CreateFromTemplateDialog.tsx': 1,
  'src/lib/db/usageStandards.ts': 1,
  // Text from the browser, the sign-in service, storage, an accounting system or this app itself.
  'pages/Approvals.tsx': 1,
  'pages/UserViewRenderer.tsx': 1,
  'pages/stock/StockMovementForm.tsx': 1,
  'src/auth/AuthProvider.tsx': 1,
  'src/auth/LoginPage.tsx': 4,
  'src/auth/UpdatePasswordPage.tsx': 6,
  'src/auth/serviceMessage.ts': 6,
  'src/components/fx/FxRateUpload.tsx': 1,
  'src/components/panel/AssistantPanel.tsx': 2,
  'src/hooks/useSaveErrorLine.ts': 1,
  'src/hooks/useWaitingForYouDetails.ts': 1,
  'src/lib/adapterSeam/erpnext/client.ts': 1,
  'src/lib/adapterSeam/erpnext/connectAdapter.ts': 2,
  'src/lib/adapterSeam/erpnext/erpReason.ts': 1,
  'src/lib/adapterSeam/odoo/client.ts': 2,
  'src/lib/analytics/openAttribution.ts': 5,
  'src/lib/chunkReload.ts': 1,
  'src/lib/db/orgPlan.ts': 2,
  'src/lib/supabase/readTimeoutFetch.ts': 1,
  'src/lib/uploadTransport.ts': 11,
};

const MIGRATIONS = resolve(ROOT, '../supabase/migrations');
const CONSTRAINT_DDL = /\b(?:create\s+unique\s+index(?:\s+concurrently)?(?:\s+if\s+not\s+exists)?|constraint)\s+"?([a-z0-9]+(?:_[a-z0-9]+)+)"?/gi;
function constraintNames(): Set<string> {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'));
  return new Set(files.flatMap((f) =>
    [...readFileSync(join(MIGRATIONS, f), 'utf8').replace(/--.*$/gm, '').matchAll(CONSTRAINT_DDL)].map((m) => m[1].toLowerCase())));
}

const TEXT_NAME = /^(message|msg|headline|rawDetail)$/;
const SAME_TEXT = new Set(['toLowerCase', 'toUpperCase', 'trim', 'replace', 'slice', 'substring', 'toString']);
const MATCHERS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'match', 'search']);
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);
const EITHER_SIDE = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.PlusToken]);

/** The places in `source` that compare message text, or name a database constraint. A foreign-key hint in a select (`!name`) is not one. */
function findTextMatches(source: string, constraints: ReadonlySet<string>): string[] {
  const file = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const textNames = new Set<string>();
  const isText = (n: ts.Expression): boolean => {
    if (ts.isIdentifier(n)) return TEXT_NAME.test(n.text) || textNames.has(n.text);
    if (ts.isPropertyAccessExpression(n)) return TEXT_NAME.test(n.name.text) || (n.name.text === 'text' && /refusal$/i.test(n.expression.getText(file)));
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return isText(n.expression);
    if (ts.isBinaryExpression(n)) return EITHER_SIDE.has(n.operatorToken.kind) && (isText(n.left) || isText(n.right));
    if (ts.isConditionalExpression(n)) return isText(n.whenTrue) || isText(n.whenFalse);
    if (ts.isTemplateExpression(n)) return n.templateSpans.some((s) => isText(s.expression));
    if (!ts.isCallExpression(n)) return false;
    if (ts.isIdentifier(n.expression)) return n.expression.text === 'String' && n.arguments.some(isText);
    return ts.isPropertyAccessExpression(n.expression) && SAME_TEXT.has(n.expression.name.text) && isText(n.expression.expression);
  };
  const isMatch = (n: ts.Node): boolean => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { name, expression } = n.expression;
      if (MATCHERS.has(name.text)) return isText(expression) || n.arguments.some(isText);
      return (name.text === 'test' || name.text === 'exec') && n.arguments.some(isText);
    }
    if (ts.isBinaryExpression(n) && EQUALITY.has(n.operatorToken.kind)) {
      const literal = (e: ts.Expression) => ts.isStringLiteralLike(e) && e.text !== '';
      return (literal(n.left) && isText(n.right)) || (literal(n.right) && isText(n.left));
    }
    if (ts.isStringLiteralLike(n) || ts.isRegularExpressionLiteral(n)) {
      return [...n.text.toLowerCase().matchAll(/(!?)([a-z0-9]+(?:_[a-z0-9]+)+)/g)].some(([, hint, word]) => !hint && constraints.has(word));
    }
    return false;
  };
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && isText(n.initializer)) textNames.add(n.name.text);
    ts.forEachChild(n, collect);
  };
  collect(file);
  const found: string[] = [];
  const visit = (n: ts.Node): void => {
    if (isMatch(n)) found.push(`${file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1}: ${n.getText(file).slice(0, 120)}`);
    else ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const path = join(dir, e.name);
  if (e.isDirectory()) return ['__tests__', '__fixtures__', 'testing', 'test'].includes(e.name) ? [] : sources(path);
  return /\.tsx?$/.test(e.name) && !/\.(test|spec|d)\.tsx?$/.test(e.name) ? [path] : [];
});

describe('#2984 refusals are told apart by code, not by wording', () => {
  const constraints = constraintNames();

  it.each([
    ["if (err.message.includes('already used')) x();"],
    ["const m = String((err as E)?.message ?? '').toLowerCase(); if (/already used/.test(m)) x();"],
    ["if (KNOWN.includes(error.message)) x();"],
    ["if (message === 'already used') x();"],
    ["const INDEX = 'people_code_live';"],
    ["const INDEX = /people_code_live/;"],
  ])('finds a planted match: %s', (source) => {
    expect(findTextMatches(source, constraints)).toHaveLength(1);
  });

  it.each([
    ["if (err.code === '23505') x();"],
    ["if (parseRefusal(err)?.code === 'PRC_SUPPLIER_SET') x();"],
    ["if (typeof err.message === 'string' && err.message !== '') x(err.message);"],
    ["db.from('tasks').select('id, parent:tasks!people_code_live(id)');"],
    ["// people_code_live is the index behind this 23505"],
  ])('leaves a code read alone: %s', (source) => {
    expect(findTextMatches(source, constraints)).toEqual([]);
  });

  it('no file outside the classifier adds a match, and the recorded list only gets shorter', { timeout: 60_000 }, () => {
    const found: Record<string, string[]> = {};
    for (const path of [...sources(join(ROOT, 'pages')), ...sources(join(ROOT, 'src'))]) {
      const name = relative(ROOT, path);
      if (name === GENERATED || CLASSIFIER.includes(name)) continue;
      const matches = findTextMatches(readFileSync(path, 'utf8'), constraints);
      if (matches.length > 0) found[name] = matches;
    }
    const changed = [...new Set([...Object.keys(found), ...Object.keys(REMAINING)])]
      .filter((name) => (found[name]?.length ?? 0) !== (REMAINING[name] ?? 0))
      .map((name) => `${name}: recorded ${REMAINING[name] ?? 0}, found ${found[name]?.length ?? 0}\n  ${(found[name] ?? []).join('\n  ')}`);
    expect(changed, 'More than recorded: read the refusal by `code` or `parseRefusal`. Fewer: lower the entry in REMAINING.').toEqual([]);
  });
});
