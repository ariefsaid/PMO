import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import { siteReportFormFromDetail, type SiteReportForm } from './siteReportForm';
import { clearSiteReportDraft, loadSiteReportDraft, saveSiteReportDraft } from './siteReportDraftStore';

/**
 * The editor's form state with a device copy of unsaved edits. Until the person edits, the form follows the
 * server's report; from the first edit it keeps the typed text across a reload, a failed save or a closed tab.
 * `markSaved` (after a save the server confirmed) and `discard` (the person's choice) are the only ways the copy goes.
 * `restored.stale` is set when the server's report changed after the copy was made.
 */
export function useSiteReportDraft({ orgId, userId, reportId, editable, detail }: {
  orgId: string | undefined; userId: string | null; reportId: string; editable: boolean; detail: DsrReportDetail;
}) {
  const serverForm = useMemo(() => siteReportFormFromDetail(detail), [detail]);
  const serverSig = useMemo(() => JSON.stringify(serverForm), [serverForm]);
  const [initial] = useState(() => (editable && orgId && userId ? loadSiteReportDraft({ orgId, userId, reportId }) : null));
  const [form, setForm] = useState<SiteReportForm>(initial?.form ?? serverForm);
  const [dirty, setDirty] = useState(initial !== null);
  const [restored, setRestored] = useState<{ stale: boolean } | null>(initial ? { stale: initial.baseSig !== serverSig } : null);
  const baseSig = useRef(initial?.baseSig ?? serverSig);

  useEffect(() => { if (!dirty) { setForm(serverForm); baseSig.current = serverSig; } }, [dirty, serverForm, serverSig]);
  useEffect(() => {
    if (dirty && editable && orgId && userId) saveSiteReportDraft({ orgId, userId, reportId }, { form, baseSig: baseSig.current });
  }, [dirty, editable, form, orgId, userId, reportId]);

  const clear = useCallback(() => { if (orgId && userId) clearSiteReportDraft({ orgId, userId, reportId }); }, [orgId, userId, reportId]);
  const update = useCallback((patch: Partial<SiteReportForm>) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); }, []);
  const markSaved = useCallback(() => { clear(); setDirty(false); setRestored(null); }, [clear]);
  const discard = useCallback(() => { clear(); setForm(serverForm); baseSig.current = serverSig; setDirty(false); setRestored(null); }, [clear, serverForm, serverSig]);

  return { form, update, dirty, restored, markSaved, discard };
}
