#!/usr/bin/env node
/**
 * Guard: a migration that restates a function keeps every line of the previous definition, or says what
 * it drops (#2744, architecture pass C1).
 * Why: five migrations in the 15-Dec round (1296, 1325, 1333, 1417, 1450) exist only to put back a change
 * that a parallel lane's whole-body restatement had silently dropped. A reviewer cannot see the change
 * when it is one line inside 30–180 copied lines, and the merge is green either way. This turns the next
 * silent drop into a red check: `create or replace function` is compared with the newest earlier definition
 * of the same name + argument types, and a line of that definition missing from the new body fails.
 *
 * List each removed line as `-- drops: signature(types) | "exact trimmed SQL" | reason`.
 * Use JSON string escaping for SQL containing double quotes or backslashes. Repeat the note for
 * each removed occurrence. Historical prose notes are pinned to their original line sets.
 *
 * HISTORY: migrations numbered below FLOOR (the first one written with this rule in place) are exempt —
 * they are already applied, and retro-fitting a marker into them would rewrite the migration history the
 * readers rely on. They still count as a *previous definition* for everything after them, so the first
 * enforced restatement is compared against the real head. `--floor 0` audits the whole history (it reports
 * the round's drops, both rules; it is not a merge gate).
 *
 * NEW SIGNATURE: from SIGNATURE_FLOOR on, a file that drops one signature of a function and creates another
 * is compared too. The marker names the NEW signature. A new overload beside a kept one is not a restatement.
 *
 * Scope and limits, stated so nobody trusts it further than it goes: it is textual (grep-level, like
 * check-date-formatting), it reads `create [or replace] function` bodies only (a function rewritten by
 * dynamic SQL is invisible: 3047 edits `pg_get_functiondef` text, and a later restatement that loses such
 * an edit passes), it compares trimmed lines with comments and blank
 * lines ignored, and it treats a line recurring twice as a line the restatement must carry twice. A
 * definition whose body is not dollar-quoted (`as '…'`) FAILS rather than being skipped: a guard that
 * silently skips is a false green, and every migration here dollar-quotes.
 *
 * Run: node scripts/check-restated-functions.mjs [--floor N] [--self-test]
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATIONS = path.join(REPO, 'supabase', 'migrations');

/** The first migration written after this guard existed. Below it, history. A migration that is
 *  renumbered (a parallel lane wrote the same number) moves FLOOR with it: the node test pins the
 *  number so a renumber is visible, and the guard keeps comparing every definition it can read. */
export const FLOOR = 1490;

/** The first migration held to the signature rule (#2992): a file that drops `f(a)` and creates `f(a, b)`
 *  restates f, so the new body is compared with the dropped one. Older files are history. */
export const SIGNATURE_FLOOR = 3149;

/** Every forward migration, in apply order (number, then file name). rollback/ is not a forward migration. */
export function listMigrations(dir = MIGRATIONS) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => ({ name: entry.name, number: Number.parseInt(entry.name, 10) }))
    .filter((file) => Number.isFinite(file.number))
    .sort((a, b) => a.number - b.number || a.name.localeCompare(b.name));
}

export function readMigrations(dir = MIGRATIONS) {
  return listMigrations(dir).map((file) => ({ ...file, sql: fs.readFileSync(path.join(dir, file.name), 'utf8') }));
}

/**
 * A copy of `sql` with every `--` comment blanked to spaces, same length, so an index into either
 * addresses the same character. A quote inside a comment (`-- the caller's Draft`) must not be read as a
 * string, and a `-- create or replace function` in prose must not be read as a definition; both are why
 * this runs first. Single-quoted strings are skipped so a `'--'` literal survives. A `--` inside a
 * dollar-quoted body is a real SQL comment and is blanked too: no comment is part of what is compared.
 */
export function blankComments(sql) {
  const out = sql.split('');
  let quoted = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (quoted) {
      if (c === "'") {
        if (sql[i + 1] === "'") i++;
        else quoted = false;
      }
      continue;
    }
    if (c === "'") quoted = true;
    else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') out[i++] = ' ';
      i--; // the loop's own step moves past the newline, which stays
    }
  }
  return out.join('');
}

/** Index of the `)` closing the `(` at `open`, or -1. Aware of nesting and of single-quoted strings. */
function closingParen(text, open) {
  let depth = 0;
  let quoted = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "'") {
        if (text[i + 1] === "'") i++;
        else quoted = false;
      }
      continue;
    }
    if (c === "'") quoted = true;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Normalise a parameter list to the function's identity: `p_id uuid, p_note text default ''` -> `uuid,text`. */
export function normaliseArgs(args) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const c of args) {
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += c;
  }
  parts.push(current);
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      // Drop `default …` / `= …` (top level only: a default may contain a comma, already split out of sight).
      const withoutDefault = part.replace(/\bdefault\b[\s\S]*$/i, '').replace(/=(?!=)[\s\S]*$/, '').trim();
      const words = withoutDefault.split(/\s+/);
      // Drop a parameter mode (`out`, `inout`, `variadic`) and the parameter NAME; keep the type.
      while (words.length > 1 && /^(in|out|inout|variadic)$/i.test(words[0])) words.shift();
      if (words.length > 1) words.shift();
      return words.join(' ').toLowerCase().replace(/\s+/g, ' ').replace(/\s*\[\s*\]/g, '[]');
    })
    .join(',');
}

/** The lines of a body that count as content: trimmed, blank and comment-only lines dropped. */
export function bodyLines(body) {
  return body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('--'));
}

/**
 * Every public `create [or replace] function` in one migration text: `{definitions, skipped}` where a
 * definition is {name, args, orReplace, body}. `skipped` names the definitions whose body could not be
 * delimited — the caller fails on a non-empty list rather than pretending it checked them. A function
 * created in another schema (`pg_temp.rls820_wrap`) is not a restated role and is not counted at all.
 * Everything is read from the comment-blanked text, so a body line keeps no comment text to compare.
 */
export function parseDefinitions(sql) {
  const text = blankComments(sql);
  const definitions = [];
  const skipped = [];
  const head = /create\s+(or\s+replace\s+)?function\s+(?:([a-z_][a-z0-9_]*)\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
  for (const match of text.matchAll(head)) {
    if ((match[2] ?? 'public').toLowerCase() !== 'public') continue;
    const name = match[3].toLowerCase();
    const open = match.index + match[0].length - 1;
    const close = closingParen(text, open);
    if (close < 0) {
      skipped.push(name);
      continue;
    }
    const args = normaliseArgs(text.slice(open + 1, close));
    const rest = text.slice(close + 1);
    const tag = rest.match(/\$([a-z_]*)\$/i);
    const bodyStart = tag ? close + 1 + tag.index + tag[0].length : -1;
    const bodyEnd = tag ? text.indexOf(tag[0], bodyStart) : -1;
    if (bodyEnd < 0) {
      skipped.push(name);
      continue;
    }
    definitions.push({ name, args, orReplace: Boolean(match[1]), body: text.slice(bodyStart, bodyEnd) });
  }
  return { definitions, skipped };
}

/** Line counts a multiset is short by, in order of first appearance. */
export function droppedLines(before, after) {
  const have = new Map();
  for (const line of after) have.set(line, (have.get(line) ?? 0) + 1);
  const missing = [];
  for (const line of before) {
    const left = have.get(line) ?? 0;
    if (left > 0) have.set(line, left - 1);
    else missing.push(line);
  }
  return missing;
}

/** `-- drops: <reason>` markers with a non-empty reason. */
export function dropMarkers(sql) {
  return [...sql.matchAll(/^[ \t]*--[ \t]*drops:[ \t]*(.*)$/gim)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

const historicalDrops = new Set(JSON.parse(fs.readFileSync(
  new URL('./restated-function-history.json', import.meta.url), 'utf8',
)));

function dropFingerprint(file, key, previous, missing) {
  return createHash('sha256').update(JSON.stringify([file, key, previous, missing])).digest('hex');
}

function listedDrops(markers, key) {
  const listed = [];
  for (const marker of markers) {
    const match = /^(.*?) \| ("(?:[^"\\]|\\.)*") \| (\S.*)$/.exec(marker);
    if (match?.[1] !== key) continue;
    try {
      listed.push(JSON.parse(match[2]));
    } catch {
      // Malformed JSON cannot exempt a line.
    }
  }
  return listed;
}

/** The functions a file drops: [{name, args}], args normalised, or null when the drop names no signature. */
function droppedSignatures(sql) {
  const drop = /drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*(?:\(([^)]*)\))?/gi;
  return [...blankComments(sql).matchAll(drop)].map((match) => ({
    name: match[1].toLowerCase(),
    args: match[2] === undefined ? null : normaliseArgs(match[2]),
  }));
}

/**
 * The definition that a new signature replaces: the newest one this file drops and does not create again.
 * A drop may spell a type another way than the create did (`timestamptz`, `timestamp with time zone`), so
 * a drop that matches no known signature falls back to the newest definition of that name.
 */
function replacedSignature(name, seen, drops, created) {
  const mine = drops.filter((drop) => drop.name === name);
  if (mine.length === 0) return undefined;
  const newest = (keys) => keys
    .filter((key) => seen.has(key) && !created.has(key))
    .map((key) => seen.get(key))
    .sort((a, b) => b.number - a.number)[0];
  return newest(mine.map((drop) => `${name}(${drop.args})`))
    ?? newest([...seen.keys()].filter((key) => key.startsWith(`${name}(`)));
}

/**
 * files: [{name, number, sql}] in apply order. Returns {problems, exemptions, checked, scanned, unread}.
 * A problem is a line the restated body dropped without the file carrying a marker; an exemption is the
 * same, with the marker present (reported so the CI log shows it); `unread` names a definition the guard
 * could not delimit — a hole, reported as a problem by `run` rather than skipped.
 */
export function analyze(files, { floor = FLOOR, signatureFloor = SIGNATURE_FLOOR } = {}) {
  const problems = [];
  const exemptions = [];
  const unread = [];
  const seen = new Map();
  let checked = 0;
  for (const file of files) {
    const markers = dropMarkers(file.sql);
    const droppedNames = new Set(
      [...file.sql.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi)]
        .map((match) => match[1].toLowerCase()),
    );
    const { definitions, skipped } = parseDefinitions(file.sql);
    for (const name of skipped) unread.push(`supabase/migrations/${file.name} ${name}(…): its body is not dollar-quoted, so a restatement of it could not be compared`);
    const created = new Set(definitions.map((definition) => `${definition.name}(${definition.args})`));
    const drops = file.number >= signatureFloor ? droppedSignatures(file.sql) : [];
    for (const definition of definitions) {
      const key = `${definition.name}(${definition.args})`;
      const previous = seen.get(key) ?? replacedSignature(definition.name, seen, drops, created);
      const restates = definition.orReplace || droppedNames.has(definition.name);
      if (previous && restates) {
        const lines = bodyLines(definition.body);
        const missing = droppedLines(previous.lines, lines);
        if (missing.length > 0 && file.number >= floor) {
          const report = (drops) => `${file.name} ${key} drops ${drops.length} line${drops.length === 1 ? '' : 's'} of its definition in ${previous.file}: ${drops.map((line) => JSON.stringify(line)).join(', ')}`;
          const fingerprint = dropFingerprint(file.name, key, previous.file, missing);
          if (markers.length && historicalDrops.has(fingerprint)) {
            exemptions.push(`${report(missing)} — historical -- drops: note`);
          } else {
            const unlisted = droppedLines(missing, listedDrops(markers, key));
            const listed = droppedLines(missing, unlisted);
            if (listed.length) exemptions.push(`${report(listed)} — listed in -- drops: notes`);
            if (unlisted.length) problems.push(`supabase/migrations/${report(unlisted)} — add \`-- drops: ${key} | "exact trimmed SQL" | <reason>\` for each intentional removal`);
          }
        }
        checked++;
      }
      seen.set(key, { file: file.name, number: file.number, lines: bodyLines(definition.body) });
    }
  }
  problems.sort();
  exemptions.sort();
  unread.sort();
  return { problems, exemptions, unread, checked, scanned: files.length };
}

/** The --self-test: fixtures through the same functions the real run uses, both directions. */
export function selfTestProblems() {
  const failures = [];
  const fn = (body, extra = '') => `${extra}create or replace function public.t_fn(p_id uuid) returns boolean
language plpgsql stable security invoker set search_path=public as $$
${body}
$$;`;
  const at = (number, sql) => ({ name: `${number}_t.sql`, number, sql });
  const check = (label, condition, detail = '') => {
    if (!condition) failures.push(`${label}${detail ? ` (${detail})` : ''}`);
  };
  const kept = analyze([at(1490, fn('begin\n  return true;\nend;')), at(1491, fn('begin\n  return true;\nend;'))]);
  check('kept body passes', kept.problems.length === 0, kept.problems.join('; '));
  const dropped = analyze([at(1490, fn('begin\n  return true;\n  return false;\nend;')), at(1491, fn('begin\n  return true;\nend;'))]);
  check('planted drop is caught', dropped.problems.length === 1, `problems=${dropped.problems.length}`);
  check('planted drop names the line', /return false/.test(dropped.problems[0] ?? ''), dropped.problems[0] ?? '');
  const excused = analyze([
    at(1490, fn('begin\n  return true;\n  return false;\nend;')),
    at(1491, fn('begin\n  return true;\nend;', '-- drops: t_fn(uuid) | "return false;" | the second arm became a registry row\n')),
  ]);
  check('marker exempts it', excused.problems.length === 0 && excused.exemptions.length === 1, excused.problems.join('; '));
  const partial = analyze([
    at(1490, fn('begin\n  perform 1;\n  return false;\nend;')),
    at(1491, fn('begin\nend;', '-- drops: t_fn(uuid) | "return false;" | moved to the caller\n')),
  ]);
  check('marker leaves unlisted drops red', partial.problems.length === 1 && /perform 1/.test(partial.problems[0]));
  const branch = "begin\n  if p_id is null then raise exception 'no id'; end if;\n  return true;\nend;";
  const resigned = (body) => `drop function public.t_fn(uuid);\n${fn(body).replace('(p_id uuid)', '(p_id uuid, p_note text)')}`;
  const moved = analyze([at(SIGNATURE_FLOOR - 1, fn(branch)), at(SIGNATURE_FLOOR, resigned('begin\n  return true;\nend;'))]);
  check('a branch dropped under a new signature is caught', moved.problems.length === 1 && /no id/.test(moved.problems[0]), moved.problems.join('; '));
  const carried = analyze([at(SIGNATURE_FLOOR - 1, fn(branch)), at(SIGNATURE_FLOOR, resigned(branch))]);
  check('a new signature that keeps every line passes', carried.problems.length === 0, carried.problems.join('; '));
  const history = analyze([at(1413, fn('begin\n  return true;\n  return false;\nend;')), at(1417, fn('begin\n  return true;\nend;'))]);
  check('below-floor restatement is history', history.problems.length === 0, history.problems.join('; '));
  const unreadable = analyze([at(1490, "create or replace function public.t_fn(p_id uuid) returns boolean language sql as 'select true';")]);
  check('an unreadable definition is reported, not skipped', unreadable.unread.length === 1, `unread=${unreadable.unread.length}`);
  return failures;
}

export function run({ floor = FLOOR, signatureFloor = SIGNATURE_FLOOR } = {}) {
  const result = analyze(readMigrations(), { floor, signatureFloor });
  for (const line of result.exemptions) console.log(`• exempt ${line}`);
  for (const line of result.unread) console.error(`✗ ${line}`);
  for (const problem of result.problems) console.error(`✗ ${problem}`);
  if (result.unread.length > 0) {
    console.error(`✗ restated-function guard: ${result.unread.length} definition(s) could not be read — dollar-quote the body (\`as $$ … $$\`) so a restatement can be compared`);
    return 1;
  }
  if (result.problems.length > 0) {
    console.error(`✗ restated-function guard: ${result.problems.length} restatement(s) dropped unlisted lines`);
    return 1;
  }
  console.log(
    `✓ restated-function guard: ${result.checked} restatement(s) checked across ${result.scanned} migrations, ` +
      `${result.exemptions.length} exempt by marker (floor ${floor})`,
  );
  return 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    const failures = selfTestProblems();
    if (failures.length > 0) {
      console.error(`✗ restated-function guard self-test: ${failures.join('; ')}`);
      process.exitCode = 1;
    } else console.log('✓ restated-function guard self-test: drop caught (same and new signature), marker honoured, history skipped');
  } else {
    const floorAt = argv.indexOf('--floor');
    const floor = floorAt >= 0 ? Number.parseInt(argv[floorAt + 1], 10) : FLOOR;
    if (!Number.isFinite(floor)) {
      console.error('✗ restated-function guard: --floor needs a migration number');
      process.exitCode = 1;
    } else process.exitCode = run({ floor, signatureFloor: floorAt >= 0 ? floor : SIGNATURE_FLOOR });
  }
}
