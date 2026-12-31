import type { SiteReportForm } from './siteReportForm';

/**
 * Device-side copy of an unsaved site report form, and the one request id a "Start report" retry reuses.
 * The saved draft and its photos live on the server (`dsr_save_draft`, photo uploads write at once); this
 * only keeps what the person typed since the last save, so a closed tab or a phone call does not lose it.
 * Keys carry organisation and user, so a shared phone never offers one person another's text.
 */
const PREFIX = 'pmo:dsr:v1';
export const SITE_REPORT_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface DraftScope { orgId: string; userId: string; reportId: string }
/** `baseRevision` is the report's updated_at when the person began editing: the revision a save must be based on. */
export interface StoredDraft { form: SiteReportForm; baseSig: string; baseRevision: string | null; savedAt: number }

const draftKey = (s: DraftScope) => `${PREFIX}:draft:${s.orgId}:${s.userId}:${s.reportId}`;

function store(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

const isForm = (f: unknown): f is SiteReportForm => {
  const x = f as Partial<SiteReportForm> | null;
  return !!x && typeof x === 'object'
    && ['startTime', 'endTime', 'weatherId', 'weatherNote', 'note', 'crewId', 'personId', 'areaId'].every((k) => typeof (x as Record<string, unknown>)[k] === 'string')
    && (x.foremanPersonId === undefined || typeof x.foremanPersonId === 'string')
    && Array.isArray(x.progress) && Array.isArray(x.idle) && Array.isArray(x.consumables);
};

export function loadSiteReportDraft(scope: DraftScope, now = Date.now()): StoredDraft | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(draftKey(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredDraft>;
    if (!isForm(v.form) || typeof v.baseSig !== 'string' || typeof v.savedAt !== 'number' || now - v.savedAt > SITE_REPORT_DRAFT_MAX_AGE_MS) {
      s.removeItem(draftKey(scope));
      return null;
    }
    return { form: v.form, baseSig: v.baseSig, baseRevision: typeof v.baseRevision === 'string' ? v.baseRevision : null, savedAt: v.savedAt };
  } catch { return null; }
}

export function saveSiteReportDraft(scope: DraftScope, draft: Omit<StoredDraft, 'savedAt'>, now = Date.now()): void {
  try { store()?.setItem(draftKey(scope), JSON.stringify({ ...draft, savedAt: now })); } catch { /* storage full or blocked: the in-page form still holds the text */ }
}

/** Removes this report's copy only. Another report's copy is a different key. */
export function clearSiteReportDraft(scope: DraftScope): void {
  try { store()?.removeItem(draftKey(scope)); } catch { /* nothing to clear */ }
}

// ── "Start report" request id ────────────────────────────────────────────────
export interface NewReportScope { orgId: string; userId: string; workOrderId: string; workDate: string; /** The foreman: a second foreman's create must not replay the first foreman's report. */ foremanPersonId?: string | null }
const newKey = (s: NewReportScope) => `${PREFIX}:new:${s.orgId}:${s.userId}:${s.workOrderId}:${s.workDate}${s.foremanPersonId ? `:${s.foremanPersonId}` : ''}`;

/** One id per person, work order and date, kept until the create is known to have worked: a retry after a lost reply returns the same report. */
export function newReportRequestId(scope: NewReportScope): string {
  const s = store();
  try {
    const found = s?.getItem(newKey(scope));
    if (found) return found;
  } catch { /* fall through to a fresh id */ }
  const id = crypto.randomUUID();
  try { s?.setItem(newKey(scope), id); } catch { /* a fresh id each time is the old behaviour */ }
  return id;
}

export function clearNewReportRequestId(scope: NewReportScope): void {
  try { store()?.removeItem(newKey(scope)); } catch { /* nothing to clear */ }
}

// ── "Start report" choices ───────────────────────────────────────────────────
/** What the person picked in the Start report dialog, kept so an interruption does not lose it. One per organisation and user. */
export interface NewReportChoices { projectId: string; project: { id: string; name: string; short_name: string | null; code: string | null } | null; workOrderId: string; workDate: string; crewId: string | null; personId: string; foremanPersonId?: string }
export interface NewReportFormScope { orgId: string; userId: string }
const choicesKey = (s: NewReportFormScope) => `${PREFIX}:new-choices:${s.orgId}:${s.userId}`;

export function loadNewReportChoices(scope: NewReportFormScope, now = Date.now()): NewReportChoices | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(choicesKey(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<NewReportChoices> & { savedAt?: number };
    const ok = ['projectId', 'workOrderId', 'workDate', 'personId'].every((k) => typeof (v as Record<string, unknown>)[k] === 'string')
      && (v.crewId === null || typeof v.crewId === 'string') && typeof v.savedAt === 'number' && now - v.savedAt <= SITE_REPORT_DRAFT_MAX_AGE_MS;
    if (!ok) { s.removeItem(choicesKey(scope)); return null; }
    const p = v.project as NewReportChoices['project'] | undefined;
    const project = p && typeof p.id === 'string' && p.id === v.projectId && typeof p.name === 'string'
      ? { id: p.id, name: p.name, short_name: typeof p.short_name === 'string' ? p.short_name : null, code: typeof p.code === 'string' ? p.code : null } : null;
    return { projectId: v.projectId!, project, workOrderId: v.workOrderId!, workDate: v.workDate!, crewId: v.crewId ?? null, personId: v.personId!, ...(typeof v.foremanPersonId === 'string' && v.foremanPersonId ? { foremanPersonId: v.foremanPersonId } : {}) };
  } catch { return null; }
}

export function saveNewReportChoices(scope: NewReportFormScope, c: NewReportChoices, now = Date.now()): void {
  try { store()?.setItem(choicesKey(scope), JSON.stringify({ ...c, savedAt: now })); } catch { /* the open dialog still holds them */ }
}

export function clearNewReportChoices(scope: NewReportFormScope): void {
  try { store()?.removeItem(choicesKey(scope)); } catch { /* nothing to clear */ }
}
