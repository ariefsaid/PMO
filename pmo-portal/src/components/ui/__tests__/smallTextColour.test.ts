import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

/**
 * #2090: words on a screen take `text-destructive-text` or `text-success-text`. The plain
 * `text-destructive` and `text-success` hues are for marks: icons, dots and the required asterisk.
 *
 * The check reads the className of each JSX element outside the vendored library parts. A class
 * passed through a constant or another prop is not seen here.
 */
const APP_ROOT = process.cwd();
const LIBRARY = /^src\/components\/(shadcn|reui)\//;
const RAW_HUE = /(?:^|\s)text-(?:destructive|success)(?=\s|$)/;

/** Files that another open change owns, or whose text is not small. Remove an entry once its file is clean. */
const EXEMPT: Array<{ file: RegExp; reason: string }> = [
  { file: /^src\/auth\//, reason: 'the sign-in screens change on their own branch' },
  { file: /^pages\/(Approvals\.tsx|work-order-detail\/|work-orders\/WorkOrdersBoard\.tsx)/, reason: 'open work on approvals and work orders' },
  { file: /^pages\/procurement\/(ProcurementDecisionZone|detail\/ProcurementDetailPanels)\.tsx$/, reason: 'open work on the procurement record' },
  { file: /^src\/components\/blocks\/figures\/KPITile\.tsx$/, reason: 'a tile figure is large text' },
  { file: /^src\/components\/blocks\/BreakdownTable\.tsx$/, reason: 'the work order plan test, in the folder above, names its class' },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : walk(full);
    return /\.tsx$/.test(name) && !/\.(test|spec|stories)\.tsx$/.test(name) ? [full] : [];
  });
}

/** The lines where an element that holds words takes a raw status hue. */
export function rawHueOnWords(source: string): number[] {
  const file = ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines: number[] = [];
  const holdsRawHue = (node: ts.Node): boolean =>
    ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && RAW_HUE.test(node.text)) ||
    (ts.forEachChild(node, (child) => holdsRawHue(child) || undefined) ?? false);
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node)) {
      const attributes = node.openingElement.attributes.properties.filter(ts.isJsxAttribute);
      const named = (name: string) => attributes.find((a) => a.name.getText(file) === name);
      const className = named('className');
      const asterisk = node.children.map((c) => c.getText(file)).join('').trim() === '*';
      if (className && !named('aria-hidden') && !asterisk && holdsRawHue(className)) {
        lines.push(file.getLineAndCharacterOfPosition(className.getStart(file)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

describe('#2090: small status text uses the text token of its hue', () => {
  it('finds a raw hue on words and leaves marks alone', () => {
    expect(rawHueOnWords('const a = <p role="alert" className="text-sm text-destructive">{error}</p>;')).toEqual([1]);
    expect(rawHueOnWords("const a = <span className={cn('tabular', over && 'text-destructive')}>{v}</span>;")).toEqual([1]);
    expect(rawHueOnWords('const a = <b className={`mt-1 ${ok ? "text-success" : ""}`}>{v}</b>;')).toEqual([1]);
    expect(rawHueOnWords('const a = <p className="text-destructive-text"><Icon name="alert" className="text-destructive" />{e}</p>;')).toEqual([]);
    expect(rawHueOnWords('const a = <span className="ml-0.5 text-destructive">*</span>;')).toEqual([]);
    expect(rawHueOnWords('const a = <span aria-hidden className="text-destructive">!</span>;')).toEqual([]);
  });

  it('no screen puts a raw hue on words', () => {
    const files = ['src', 'pages'].flatMap((d) => walk(join(APP_ROOT, d)));
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.flatMap((abs) => {
      const file = relative(APP_ROOT, abs);
      const source = readFileSync(abs, 'utf8');
      if (LIBRARY.test(file) || EXEMPT.some((e) => e.file.test(file)) || !/text-(destructive|success)(?!-)/.test(source)) return [];
      return rawHueOnWords(source).map((line) => `${file}:${line}`);
    });
    expect(offenders, 'Use text-destructive-text or text-success-text on words').toEqual([]);
  });
});
