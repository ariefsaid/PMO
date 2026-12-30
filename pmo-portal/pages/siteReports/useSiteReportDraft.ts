import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import { attachLineIds, sameSiteReportContent, siteReportFormFromDetail, type SiteReportForm } from './siteReportForm';
import { clearSiteReportDraft, loadSiteReportDraft, saveSiteReportDraft } from './siteReportDraftStore';

interface DraftState {
  /** org:user:report this state belongs to. State for another scope is never used or saved. */
  scopeKey: string;
  form: SiteReportForm;
  dirty: boolean;
  restored: { stale: boolean } | null;
  /** The server form when the person began editing, to tell later whether the report moved. */
  baseSig: string;
  /** The report's updated_at when the person began editing: the revision the next save is based on. */
  baseRevision: string | null;
}

/**
 * The editor's form state with a device copy of unsaved edits. Until the person edits, the form follows the server's
 * report; from the first edit it keeps the typed text across a reload, a failed save or a closed tab. The copy goes only
 * after a confirmed save (`markSaved`) or a deliberate `discard` of that one report.
 * All state belongs to one org, user and report. When any of the three changes on the same mounted component the state is
 * rebuilt at once, in the same render, so a form typed under one scope can never be saved under the next.
 */
export function useSiteReportDraft({ orgId, userId, reportId, editable, detail }: {
  orgId: string | undefined; userId: string | null; reportId: string; editable: boolean; detail: DsrReportDetail;
}) {
  const scopeKey = `${orgId ?? ''}:${userId ?? ''}:${reportId}`;
  const serverForm = useMemo(() => siteReportFormFromDetail(detail), [detail]);
  const serverSig = useMemo(() => JSON.stringify(serverForm), [serverForm]);
  const serverRevision = detail.report.updated_at ?? null;

  const build = (): DraftState => {
    const loaded = editable && orgId && userId ? loadSiteReportDraft({ orgId, userId, reportId }) : null;
    // A draft stored before line ids existed gets the ids of the server lines with the same item and stage.
    const stored = loaded ? { ...loaded, form: attachLineIds(loaded.form, serverForm) } : null;
    if (!stored) return { scopeKey, form: serverForm, dirty: false, restored: null, baseSig: serverSig, baseRevision: serverRevision };
    const revisionChanged = serverRevision !== null && stored.baseRevision !== serverRevision;
    // A reload can interrupt the confirmation of an accepted save. If the persisted contents match
    // the device copy, the next write can use the revision of the report just read.
    const storedMatchesNewer = revisionChanged && stored.baseRevision !== null && sameSiteReportContent(stored.form, serverForm);
    return {
      scopeKey, form: stored.form, dirty: true,
      baseSig: storedMatchesNewer ? serverSig : stored.baseSig,
      baseRevision: storedMatchesNewer ? serverRevision : stored.baseRevision,
      restored: { stale: !storedMatchesNewer && (stored.baseSig !== serverSig || stored.baseRevision === null || revisionChanged) },
    };
  };
  const [held, setHeld] = useState<DraftState>(build);
  let state = held;
  if (held.scopeKey !== scopeKey) { state = build(); setHeld(state); }

  const patch = useCallback((p: Partial<DraftState> | ((s: DraftState) => Partial<DraftState>)) =>
    setHeld((s) => (s.scopeKey !== scopeKey ? s : { ...s, ...(typeof p === 'function' ? p(s) : p) })), [scopeKey]);

  // Not editing: follow the server's report and its revision.
  useEffect(() => {
    if (!state.dirty) patch({ form: serverForm, baseSig: serverSig, baseRevision: serverRevision });
  }, [state.dirty, serverForm, serverSig, serverRevision, patch]);
  useEffect(() => {
    if (state.dirty && editable && orgId && userId) {
      saveSiteReportDraft({ orgId, userId, reportId }, { form: state.form, baseSig: state.baseSig, baseRevision: state.baseRevision });
    }
  }, [state.dirty, state.form, state.baseSig, state.baseRevision, editable, orgId, userId, reportId]);

  const clear = useCallback(() => { if (orgId && userId) clearSiteReportDraft({ orgId, userId, reportId }); }, [orgId, userId, reportId]);
  const update = useCallback((p: Partial<SiteReportForm>) => patch((s) => ({ form: { ...s.form, ...p }, dirty: true })), [patch]);
  /** A save the server confirmed. `revision` is the report's new updated_at when the caller has read it. */
  const markSaved = useCallback((revision?: string | null) => {
    clear();
    patch(revision === undefined ? { dirty: false, restored: null } : { dirty: false, restored: null, baseRevision: revision });
  }, [clear, patch]);
  const discard = useCallback(() => {
    clear();
    patch({ form: serverForm, dirty: false, restored: null, baseSig: serverSig, baseRevision: serverRevision });
  }, [clear, patch, serverForm, serverSig, serverRevision]);
  /** Keep the typed text and base the next save on `revision` (the person chose to overwrite the newer version). */
  const rebase = useCallback((revision: string | null) => patch({ baseRevision: revision, restored: null }), [patch]);

  return { form: state.form, update, dirty: state.dirty, restored: state.restored, revision: state.baseRevision, markSaved, discard, rebase };
}
