import type { TFunction } from 'i18next';
import { repositories } from '@/src/lib/repositories';
import type { PersonListRow } from '@/src/lib/db/people';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { HomeProjectImportAnswer, HomeProjectImportRow } from '@/src/lib/dailyProfit/contract';
import { formatDay } from '@/src/lib/format';
import type { ImportDescriptor, ImportField, MatchExisting, RowCase, RowOutcome, ServerRow, ServerRows } from './types';
import { keyText, labelOf, makeField, requiredText } from './importShared';
import { makeRefLookup } from './refLookup';

type Cells = Record<string, string>;
/** The two calls of the home project columns. `check` writes nothing. `apply` saves, and answers unchanged for a row it saved before. */
export interface HomeProjectCalls {
  check: (rows: HomeProjectImportRow[]) => Promise<HomeProjectImportAnswer[]>;
  apply: (rows: HomeProjectImportRow[]) => Promise<HomeProjectImportAnswer[]>;
}
/** What the import does with the person or the machine of a row, before its home project. */
export interface SubjectPart {
  case: RowCase; effect: string;
  /** Absent when nothing of the person or the machine changes. `save` is for a row without a home project. */
  write?: {
    save: () => Promise<unknown>;
    /** The person or the machine and the home project, together or not at all. */
    saveWithHome: (row: HomeProjectImportRow) => Promise<HomeProjectImportAnswer>;
  };
  /** This row is saved, so the next row of the same person or machine sees its values. */
  accept?: () => void;
}
/** The saved records, read once for each call. `isNew`: no live record has the code of this row. */
export interface Subjects { isNew: (cells: Cells) => boolean; decide: (cells: Cells) => SubjectPart }

/** Small enough that an interrupted save keeps most of its progress. The database takes at most 500 rows in one call. */
const ROWS_PER_CALL = 200;
/** What decides first when the two parts of a row differ. */
const WORST_FIRST: readonly RowCase[] = ['refused', 'changed', 'new', 'unchanged'];
const orNull = (raw: string | undefined) => (raw ?? '').trim() || null;
/** The database refused this row. Any other failure leaves the row unknown, and the whole call is sent again. */
const refusedByDatabase = (err: unknown) => /^(22|23|42|P0)[0-9A-Z]{3}$/.test(String((err as { code?: unknown } | null)?.code ?? ''));

/** The two optional columns, for a caller who may set a home project. */
export function homeProjectFields<Input>(t?: TFunction): ImportField<Input>[] {
  const L = labelOf(t);
  return [
    makeField<Input>('homeProject', L('dailyProfit:home.import.columnProject', 'Home project'), false, () => null,
      { aliases: ['Home project', 'Proyek penempatan'], previewSize: 150, hint: L('dailyProfit:home.import.hintProject', 'Optional. The code of the project that pays on a working day without a field record. Blank leaves the home project as it is.') }),
    makeField<Input>('homeProjectFrom', L('dailyProfit:home.import.columnStart', 'Home project start'), false, () => null,
      { aliases: ['Home project start', 'Mulai proyek penempatan'], previewSize: 120, hint: L('dailyProfit:home.import.hintStart', 'Optional. Year-month-day, for example 2026-12-01. Needed when a home project is given.') }),
  ];
}
export const HOME_PROJECT_EXAMPLE = { homeProject: 'PRJ-0001', homeProjectFrom: '2026-12-01' };

/**
 * The rows of an import with a home project: the person or machine part is decided here, the home project part by the
 * database, and the worse of the two is the case of the row. Rows of one code are decided in order: the second sees the first.
 */
export function homeProjectRows(calls: HomeProjectCalls, readSubjects: () => Promise<Subjects>, t?: TFunction): ServerRows {
  const L = labelOf(t);
  const fill = (key: string, english: string, values: Record<string, string>) =>
    (t ? String(t(key, { ...values, defaultValue: english, interpolation: { escapeValue: false } })) : english.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] ?? ''));
  const nothing = L('dailyProfit:home.import.effect.unchanged', 'Nothing changes');

  const refusal = (a: HomeProjectImportAnswer): string => {
    switch (a.reason) {
      case 'unknown_person': return L('dailyProfit:home.import.reason.unknown_person', 'No such person or machine');
      case 'vendor_worker': return L('dailyProfit:home.import.reason.vendor_worker', "A vendor's worker has no home project");
      case 'unknown_project': return L('dailyProfit:home.import.reason.unknown_project', 'Project not found');
      case 'project_closed': return L('dailyProfit:home.import.reason.project_closed', 'Project is closed');
      case 'project_missing': return L('dailyProfit:home.import.reason.project_missing', 'Home project is missing');
      case 'start_missing': return L('dailyProfit:home.import.reason.start_missing', 'Home project start is missing');
      case 'bad_start': return L('dailyProfit:home.import.reason.bad_start', 'Start date is not valid');
      case 'not_after_current': return fill('dailyProfit:home.import.reason.not_after_current', 'Start must be {{date}} or later', { date: formatDay(a.first_allowed) });
      case 'no_right': return L('dailyProfit:home.import.reason.no_right', 'Your role may not set a home project');
      default: return L('dailyProfit:home.import.refusedOther', 'This row cannot be saved');
    }
  };
  const homeEffect = (a: HomeProjectImportAnswer, sent: HomeProjectImportRow): string => {
    if (a.case === 'refused') return refusal(a);
    if (a.case === 'unchanged') return '';
    const values = { project: sent.project_code ?? '', date: formatDay(sent.starts_on) };
    if (a.earlier_project && a.ends_on) return fill('dailyProfit:home.import.effect.changed', '{{project}} pays from {{date}}. {{earlier}} pays until {{until}}.', { ...values, earlier: a.earlier_project, until: formatDay(a.ends_on) });
    return fill('dailyProfit:home.import.effect.new', '{{project}} pays from {{date}}', values);
  };
  const ask = async (send: HomeProjectCalls['check'], sent: HomeProjectImportRow[]) => {
    const answers = new Map((sent.length ? await send(sent) : []).map((a) => [a.index, a]));
    for (const row of sent) if (!WORST_FIRST.includes(answers.get(row.index)?.case as RowCase)) throw new Error('The server did not answer every row.');
    return answers;
  };
  const outcome = (index: number, part: Pick<SubjectPart, 'case' | 'effect'>, a?: HomeProjectImportAnswer, sent?: HomeProjectImportRow): RowOutcome => {
    const home = a && sent ? { case: a.case, effect: homeEffect(a, sent) } : { case: 'unchanged' as const, effect: '' };
    const verdict = WORST_FIRST.find((c) => c === part.case || c === home.case)!;
    // A refused row says only why: nothing else of it happens.
    const said = [part, home].filter((p) => verdict !== 'refused' || p.case === 'refused').map((p) => p.effect).filter(Boolean);
    return { index, case: verdict, effect: said.join(' · ') || nothing };
  };
  const decide = async (rows: ServerRow[]) => {
    const subjects = await readSubjects();
    const sent = new Map(rows.filter((row) => orNull(row.cells.homeProject) || orNull(row.cells.homeProjectFrom)).map((row): [number, HomeProjectImportRow] => [row.index, {
      index: row.index, code: row.cells.code.trim(), project_code: orNull(row.cells.homeProject), starts_on: orNull(row.cells.homeProjectFrom), new_person: subjects.isNew(row.cells),
    }]));
    const answers = await ask(calls.check, [...sent.values()]);
    return rows.map((row) => {
      const part = subjects.decide(row.cells);
      const now = outcome(row.index, part, answers.get(row.index), sent.get(row.index));
      if (now.case !== 'refused') part.accept?.();
      return { index: row.index, part, sent: sent.get(row.index), answer: answers.get(row.index), now };
    });
  };

  return {
    batchSize: ROWS_PER_CALL,
    groupOf: (c) => keyText(c.code),
    orderOf: (c) => (c.homeProjectFrom ?? '').trim(),
    check: async (rows) => (await decide(rows)).map((d) => d.now),
    save: async (rows) => {
      const done: RowOutcome[] = [];
      let decided = await decide(rows);
      for (let at = 0; at < rows.length; at += 1) {
        const { index, part, sent, now } = decided[at];
        if (now.case === 'refused' || now.case === 'unchanged') { done.push(now); continue; }
        /** Nothing of this row is saved, so a later row of the same code is decided again without it. */
        const refuse = async (effect: string) => {
          done.push({ index, case: 'refused', effect });
          const later = rows.slice(at + 1);
          if (later.some((row) => keyText(row.cells.code) === keyText(rows[at].cells.code))) decided = [...decided.slice(0, at + 1), ...await decide(later)];
        };
        try {
          if (!sent) { await part.write?.save(); done.push(now); continue; }
          const { write } = part;
          const send: HomeProjectCalls['apply'] = write ? async ([row]) => [await write.saveWithHome(row)] : calls.apply;
          const applied = (await ask(send, [{ ...sent, new_person: false }])).get(index)!;
          if (applied.case === 'refused') await refuse(refusal(applied));
          // The same row saved by someone else in between: the home project is as the file says.
          else done.push(applied.case === 'unchanged' ? now : outcome(index, part, applied, sent));
        } catch (err) {
          if (!refusedByDatabase(err)) throw err;
          const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
          await refuse([headline, detail].filter(Boolean).join(' '));
        }
      }
      return done;
    },
    confirmLabel: (count) => (t ? t('dailyProfit:home.import.confirm', { count, defaultValue_one: 'Save {{count}} row', defaultValue_other: 'Save {{count}} rows' }) : `Save ${count} rows`),
    resultLabels: {
      new: L('dailyProfit:home.import.result.new', 'New'),
      changed: L('dailyProfit:home.import.result.changed', 'Changed'),
      unchanged: L('dailyProfit:home.import.result.unchanged', 'No change'),
      refused: L('dailyProfit:home.import.result.refused', 'Refused'),
    },
  };
}

/** What the people import sends: code and name, and the optional job title and manager (an app user's id). */
interface PeopleImportInput { code: string; name: string; job_title?: string; manager_id?: string }
/** An active app user a person can be managed by; matched by sign-in email. */
export interface ManagerChoice { id: string; email: string }
export interface PeopleImportDeps {
  /** Live people only (the register's default list): a code used only by a former person is new, never reactivated. */
  people: () => Promise<PersonListRow[]>;
  /** Active members of the organisation. */
  managers: readonly ManagerChoice[];
  /**
   * Who may set the manager link (1930): an Admin or the people team; only an Admin names themselves. Absent = no refusal at
   * preview (the database still refuses). `self` is the signed-in person's id.
   */
  managerRule?: { may: boolean; maySelf: boolean; self: string | null };
  /** Only for a caller who may set a home project: the two columns, and a preview and a save that the database decides. */
  homeProject?: HomeProjectCalls;
}

const norm = (v: string | undefined) => (v ?? '').trim().toLowerCase();

/**
 * People import (#2530, FR-IMT-012; update mode FR-PIU): matched by person code. A row whose code is a live person's updates
 * that person's display name, job title and manager; any other row adds a person. A blank cell, or a column not in the
 * file, leaves the stored value alone, so the import never clears a field and never archives anyone. The manager is
 * named by the manager's sign-in email and must be an active member. No salary, contact, tax, bank or location data,
 * and no login link: those are never read from a file. Writes go through the people repository under the caller's RLS.
 */
export function makePeopleImportDescriptor(deps: PeopleImportDeps, t?: TFunction): ImportDescriptor<PeopleImportInput> {
  const L = labelOf(t);
  const managerLabel = L('import:people.manager_id', 'Manager email');
  const managerByEmail = makeRefLookup(deps.managers.filter((m) => m.email).map((m) => ({ id: m.id, name: m.email })), managerLabel);
  const emailOf = (id: string | null | undefined) => deps.managers.find((m) => m.id === id)?.email;
  const F = (key: string, en: string, id: string, required: boolean, validate: (r: string) => string | null, hint?: string, inRowTitle = false) =>
    makeField<PeopleImportInput>(key, L(`import:people.${key}`, en), required, validate, { aliases: [en, id], ...(inRowTitle ? { inRowTitle } : {}), ...(hint ? { hint } : {}) });
  const optionalText = (max: number, tooLong: string) => (raw: string): string | null => (raw.trim().length > max ? tooLong : null);
  const fieldLabel = (key: string, en: string) => L(`import:people.${key}`, en);

  /** What a row changes of a saved person. A blank cell changes nothing. */
  const changedFields = (p: PersonListRow, c: Cells) => {
    const name = c.name.trim();
    const title = (c.job_title ?? '').trim();
    const manager = managerByEmail(c.manager_id ?? '').id;
    return {
      ...(name !== '' && name !== p.name ? { name } : {}),
      ...(title !== '' && title !== (p.job_title ?? '') ? { job_title: title } : {}),
      ...(manager && manager !== p.manager_id ? { manager_id: manager } : {}),
    };
  };

  const matchExisting: MatchExisting = {
    load: async () => (await deps.people()).map((p): [string, unknown] => [norm(p.code), p]),
    keyOf: (c) => norm(c.code),
    changes: (record, c) => {
      const p = record as PersonListRow;
      const out: { field: string; from: string; to: string }[] = [];
      const name = c.name.trim();
      if (name !== '' && name !== p.name) out.push({ field: fieldLabel('name', 'Display name'), from: p.name, to: name });
      const title = (c.job_title ?? '').trim();
      if (title !== '' && title !== (p.job_title ?? '')) out.push({ field: fieldLabel('job_title', 'Job title'), from: p.job_title ?? '', to: title });
      const manager = managerByEmail(c.manager_id ?? '').id;
      if (manager && manager !== p.manager_id) out.push({ field: managerLabel, from: emailOf(p.manager_id) ?? '', to: (c.manager_id ?? '').trim() });
      return out;
    },
    update: (record, c) => {
      const p = record as PersonListRow;
      return repositories.people.updateFields(p.id, changedFields(p, c));
    },
    refuse: (record, c) => {
      const rule = deps.managerRule;
      const manager = managerByEmail(c.manager_id ?? '').id;
      if (!rule || !manager || manager === (record as PersonListRow | undefined)?.manager_id) return null;
      if (!rule.may) return { manager_id: L('import:people.error.managerRight', "Only an Admin or the people team (HR) can set a person's direct manager. Leave the manager email blank.") };
      if (!rule.maySelf && manager === rule.self) return { manager_id: L('import:people.error.managerSelf', "Only an Admin can make themselves a person's direct manager. Name another manager.") };
      return null;
    },
    noChange: L('import:people.noChange', 'Already in the register with these values.'),
    unavailable: L('import:people.unavailable', 'Could not read the people register, so changes cannot be previewed. Try again.'),
    nothingToDo: L('import:people.nothingToDo', 'Nothing to add or change: every row matches the register.'),
  };
  const toInput = (c: Cells): PeopleImportInput => {
    const title = (c.job_title ?? '').trim();
    const manager = managerByEmail(c.manager_id ?? '').id;
    return { code: c.code.trim(), name: c.name.trim(), ...(title ? { job_title: title } : {}), ...(manager ? { manager_id: manager } : {}) };
  };
  const create = (input: PeopleImportInput) => repositories.people.create(input);
  /** The same match, changes and writes as the preview without home projects. */
  const readPeople = async (): Promise<Subjects> => {
    /** `saved.id` is filled when this import adds the person, so a later row of the file can update them. */
    const people = new Map([...await matchExisting.load()].map(([key, record]) => [key, { record: record as PersonListRow, saved: { id: (record as PersonListRow).id } }]));
    const isNew = (c: Cells) => !people.has(matchExisting.keyOf(c));
    const decide = (c: Cells): SubjectPart => {
      const known = people.get(matchExisting.keyOf(c));
      const record = known?.record;
      const saved = known?.saved ?? { id: '' };
      const accept = () => {
        const { name, job_title = record?.job_title ?? null, manager_id = record?.manager_id ?? null } = toInput(c);
        people.set(matchExisting.keyOf(c), { saved, record: { id: saved.id, code: c.code.trim(), profile_id: null, archived_at: null, ...record, name, job_title, manager_id } });
      };
      const refused = matchExisting.refuse?.(record, c);
      if (refused) return { case: 'refused', effect: Object.values(refused).join(' ') };
      if (record === undefined) return { case: 'new', effect: L('dailyProfit:home.import.effect.addPerson', 'Adds this person'), accept,
        write: {
          save: async () => { saved.id = (await create(toInput(c))).id; },
          saveWithHome: async (row) => {
            const { id, home } = await repositories.people.saveImportRow(toInput(c), row);
            saved.id = id ?? '';
            return home;
          },
        } };
      const changes = matchExisting.changes(record, c);
      if (changes.length === 0) return { case: 'unchanged', effect: '' };
      return { case: 'changed', accept,
        write: {
          save: () => repositories.people.updateFields(saved.id, changedFields(record, c)),
          saveWithHome: async (row) => (await repositories.people.saveImportRow({ id: saved.id, code: record.code, ...changedFields(record, c) }, row)).home,
        },
        effect: changes.map(({ field, from, to }) => (t ? String(t('dailyProfit:home.import.effect.change', '{{field}}: {{from}} → {{to}}', { field, from: from || '—', to, interpolation: { escapeValue: false } })) : `${field}: ${from || '—'} → ${to}`)).join(', ') };
    };
    return { isNew, decide };
  };

  return {
    entity: 'People',
    entityDisplay: L('import:entity.people', 'people'),
    entityDisplayOne: L('import:entity.person', 'person'),
    rowTitle: (c) => [c.code, c.name].map((v) => (v ?? '').trim()).filter(Boolean).join(' · '),
    template: { version: 3, example: { code: 'E-0001', name: L('import:people.exampleName', 'Sample Person'), job_title: 'Foreman', manager_id: '', ...(deps.homeProject ? HOME_PROJECT_EXAMPLE : {}) } },
    fields: [
      F('code', 'Employee code', 'Kode karyawan', true, requiredText(L('import:people.error.code', 'Employee code is required.'), 40, L('import:people.error.codeLong', 'Employee code is too long.')), L('import:people.codeHint', 'Your own code for the person. A code already in the register updates that person; a new code adds one.'), true),
      F('name', 'Display name', 'Nama tampilan', true, requiredText(L('import:people.error.name', 'Display name is required.'), 120, L('import:people.error.nameLong', 'Display name is too long.')), undefined, true),
      F('job_title', 'Job title', 'Jabatan', false, optionalText(120, L('import:people.error.jobTitleLong', 'Job title is too long.')), L('import:people.jobTitleHint', 'Optional. Blank leaves the stored job title as it is.')),
      F('manager_id', 'Manager email', 'Email manajer', false, (raw) => managerByEmail(raw).error, L('import:people.managerHint', "Optional. The manager's sign-in email; they must be an active user. Blank leaves the stored manager as it is.")),
      ...(deps.homeProject ? homeProjectFields<PeopleImportInput>(t) : []),
    ],
    validateSheet: (rows) => {
      const first = new Map<string, number>();
      return rows.map((c, i) => {
        let key = norm(c.code);
        if (key === '') return {};
        // With a home project a person may have a row for each start.
        if (deps.homeProject) key = `${key}|${(c.homeProjectFrom ?? '').trim()}`;
        const at = first.get(key);
        if (at === undefined) { first.set(key, i); return {}; }
        return { code: L('import:people.error.repeat', 'This employee code already appears in row {n}.').replace('{n}', String(at + 2)) };
      });
    },
    matchExisting,
    ...(deps.homeProject ? { serverRows: homeProjectRows(deps.homeProject, readPeople, t) } : {}),
    toInput,
    create,
  };
}
