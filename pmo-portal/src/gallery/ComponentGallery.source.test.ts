// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import id from './locales/id.json';

const COMPONENTS = resolve(__dirname, '../components');
const FOLDERS = ['shadcn', 'reui', 'blocks', 'templates'] as const;

/** A file that another part draws. It is seen on the page inside that part. */
const DRAWN_INSIDE: Record<string, string> = {
  'blocks/fields/DateFieldCalendar': 'blocks/fields/DateField',
  'blocks/fields/PickerField': 'blocks/fields/DateField',
  'blocks/fields/PickerGrid': 'blocks/fields/TimeField',
  'templates/table/DataTableDesktop': 'templates/table/DataTable',
  'templates/table/DataTableGrid': 'templates/table/DataTable',
  'templates/table/DataTableMobile': 'templates/table/DataTable',
  'templates/table/DataTableShared': 'templates/table/DataTable',
};

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? (name === '__tests__' ? [] : walk(path)) : [path];
});

/** True when the file itself exports a component (a capitalised name that is not a CONSTANT). */
export function exportsComponent(source: string): boolean {
  const names = [
    ...[...source.matchAll(/^export (?:default )?(?:const|function|class) (\w+)/gm)].map((m) => m[1]),
    ...[...source.matchAll(/^export default (\w+)/gm)].map((m) => m[1]),
    // `export { A, B }` with no `from`: a barrel only passes on what other files hold.
    ...[...source.matchAll(/^export \{([^}]*)\}(?!\s*from)/gm)].flatMap((m) => m[1].split(',').map((name) => name.trim().split(' as ').pop() ?? '')),
  ];
  return names.some((name) => /^[A-Z]\w*[a-z]/.test(name));
}

/** The part a component file belongs to, or null when the file is no part. */
export function partOf(file: string, source: string): string | null {
  if (!file.endsWith('.tsx') || /\.(test|spec|stories)\./.test(file)) return null;
  const path = file.replace(/\.tsx$/, '').replace(/\/index$/, '');
  const [folder, group, ...rest] = path.split('/');
  // A ReUI folder is one library component delivered in several files.
  if (folder === 'reui' && rest.length) return `reui/${group}`;
  // A file directly in a folder is a catalogue piece, whatever it exports (docs/ui-catalog.md).
  if (!rest.length && !file.endsWith('/index.tsx')) return path;
  return exportsComponent(source) ? path : null;
}

const parts = [...new Set(FOLDERS.flatMap((folder) => walk(join(COMPONENTS, folder)))
  .map((file) => partOf(relative(COMPONENTS, file), readFileSync(file, 'utf8')))
  .filter((part): part is string => part !== null))].sort();

const sources = walk(__dirname).filter((file) => file.endsWith('.tsx') && !file.includes('.test.')).map((file) => ({ file, text: readFileSync(file, 'utf8') }));
const shown = sources.flatMap(({ text }) => [...text.matchAll(/\bid: '((?:shadcn|reui|blocks|templates)\/[^']+)'/g)].map((m) => m[1]));
const imported = new Set(sources.flatMap(({ file, text }) => [...text.matchAll(/from '([^']+)'/g)].map((m) =>
  relative(COMPONENTS, m[1].startsWith('@/') ? resolve(__dirname, '../..', m[1].slice(2)) : resolve(dirname(file), m[1])))));

export const missingParts = (all: readonly string[], onPage: readonly string[]): string[] =>
  all.filter((part) => !onPage.includes(part) && !(part in DRAWN_INSIDE));

describe('component gallery covers every shared part (#2494)', () => {
  it('reads all four folders', () => {
    for (const folder of FOLDERS) expect(parts.filter((part) => part.startsWith(`${folder}/`)).length, folder).toBeGreaterThan(4);
  });

  it('names a planted part that the page does not show', () => {
    expect(partOf('blocks/NewPart.tsx', 'export const NewPart = () => null;')).toBe('blocks/NewPart');
    expect(partOf('blocks/fields/NewField.tsx', 'function NewField() {}\nexport { NewField };')).toBe('blocks/fields/NewField');
    expect(partOf('reui/tree/tree-row.tsx', '')).toBe('reui/tree');
    expect(partOf('blocks/fields/helpers.tsx', 'export const useThing = 1;\nexport const LIMIT = 2;')).toBeNull();
    expect(partOf('blocks/fields/index.tsx', "export { NewField } from './NewField';")).toBeNull();
    expect(partOf('blocks/NewPart.test.tsx', 'export const NewPart = 1;')).toBeNull();
    expect(missingParts([...parts, 'blocks/NewPart'], shown)).toContain('blocks/NewPart');
  });

  it('shows every shared part', () => {
    expect(missingParts(parts, shown), 'Add an entry for each part to a file in src/gallery/parts/').toEqual([]);
  });

  it('shows no part twice and none that is gone', () => {
    expect(shown.filter((part, index) => shown.indexOf(part) !== index)).toEqual([]);
    expect(shown.filter((part) => !parts.includes(part))).toEqual([]);
    expect(Object.entries(DRAWN_INSIDE).filter(([part, owner]) => !parts.includes(part) || !shown.includes(owner))).toEqual([]);
  });

  it('draws each part from its own file, not from a copy', () => {
    const drawn = (part: string) => imported.has(part) || [...imported].some((path) => path.startsWith(`${part}/`))
      // A part may come through its folder's index, which must then pass it on.
      || (imported.has(dirname(part)) && ['index.tsx', 'index.ts'].some((name) => existsSync(join(COMPONENTS, dirname(part), name))
        && readFileSync(join(COMPONENTS, dirname(part), name), 'utf8').includes(`./${part.split('/').pop()}'`)));
    expect(shown.filter((part) => !drawn(part))).toEqual([]);
  });

  it('has the same wording keys in English and Indonesian, none empty', () => {
    const keys = (value: object, prefix = ''): string[] => Object.entries(value).flatMap(([key, entry]) =>
      typeof entry === 'object' ? keys(entry, `${prefix}${key}.`) : entry.trim() ? [`${prefix}${key}`] : []);
    expect(keys(id)).toEqual(keys(en));
  });

  it('is linked from the screen workflow', () => {
    expect(readFileSync(resolve(__dirname, '../../../docs/ux/screen-workflow.md'), 'utf8')).toContain('/component-gallery');
  });
});
