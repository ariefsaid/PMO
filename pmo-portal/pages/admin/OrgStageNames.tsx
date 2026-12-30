import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { saveStageName, validateStageName } from '@/src/lib/db/stageNames';
import { ORG_STAGE_NAMES_KEY, useOrgStageNames } from '@/src/hooks/useOrgStageNames';
import { PIPELINE_STATUSES, projectStatusGroup, type ProjectStatus, type ProjectStatusGroup } from '@/src/lib/db/projectTransitions';
import { STATUS_MAP, shippedStatusLabel } from '@/src/lib/status/statusMap';
import type { StageNameRow } from '@/src/lib/status/orgStageNames';

/**
 * Administration › Project setup › Sales and project stages (#2906 slice 1). An Admin names each stage in
 * English and Bahasa; a blank name keeps the shipped wording. Names only change what people read: stored
 * stages, filters, saved views and reports keep their keys. UX gate only: the Admin-only row policy decides.
 */
const GROUPS: ProjectStatusGroup[] = ['pipeline', 'onHand', 'lost', 'internal'];
const english = (_k: string, d: string) => d;
// Pipeline stages in pipeline order (#1793), then the rest in the shared map's order.
const STAGE_ORDER = [...PIPELINE_STATUSES, ...Object.keys(STATUS_MAP.project).filter((k) => !PIPELINE_STATUSES.includes(k))];
const WIDE_COLUMNS = '@min-[40rem]:grid-cols-[minmax(0,1fr)_repeat(2,minmax(0,1.2fr))]';
type Lang = 'en' | 'id';
type Draft = Record<Lang, string>;
const LANGS: Lang[] = ['en', 'id'];

/** The names a stage's draft would show, per language, for the duplicate check across the whole list. */
function shownName(row: StageNameRow, draft: Draft, lang: Lang, shipped: Record<Lang, (status: string) => string>): string {
  return (draft[lang].trim() || shipped[lang](row.status)).toLowerCase();
}

const StageNamesCard: React.FC = () => {
  const { t, i18n } = useTranslation('administration');
  const { t: tStatus } = useTranslation('status');
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useOrgStageNames();
  const groupTitle: Record<ProjectStatusGroup, string> = {
    pipeline: t('admin.stageNames.group.pipeline', 'Pipeline'),
    onHand: t('admin.stageNames.group.onHand', 'On hand'),
    lost: t('admin.stageNames.group.lost', 'Lost'),
    internal: t('admin.stageNames.group.internal', 'Internal'),
  };
  const rows = useMemo(
    () => [...(query.data ?? [])].sort((a, b) => STAGE_ORDER.indexOf(a.status) - STAGE_ORDER.indexOf(b.status)),
    [query.data],
  );
  // Only the words this person changed. Every other word follows the stored one, so a save cannot put an old one back (#2989).
  const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // The shipped Bahasa wording for the placeholders: the Bahasa catalogue may not be loaded for an English reader yet.
  const [, bump] = useState(0);
  useEffect(() => { void Promise.resolve(i18n.loadLanguages?.('id')).then(() => bump((n) => n + 1)); }, [i18n]);
  const idT = i18n.getFixedT?.('id', 'status');
  // A stage with no name of its own shows its shipped wording in that language, so it counts as that name.
  const shippedBy: Record<Lang, (status: string) => string> = {
    en: (status) => shippedStatusLabel('project', status, english),
    id: (status) => shippedStatusLabel('project', status, idT ?? english),
  };
  const saved = (r: StageNameRow): Draft => ({ en: r.label_en ?? '', id: r.label_id ?? '' });
  const draftOf = (r: StageNameRow): Draft => ({ ...saved(r), ...drafts[r.status] });
  const changedNames = (r: StageNameRow): Partial<Draft> => {
    const d = draftOf(r), s = saved(r);
    return Object.fromEntries(LANGS.filter((lang) => d[lang].trim() !== s[lang]).map((lang) => [lang, d[lang]]));
  };
  const dirty = rows.filter((r) => Object.keys(changedNames(r)).length > 0);

  const save = async () => {
    const found: Record<string, string> = {};
    for (const r of dirty) {
      const d = draftOf(r);
      const bad = LANGS.map((lang) => {
        const others = rows.filter((o) => o.status !== r.status).map((o) => shownName(o, draftOf(o), lang, shippedBy)).filter(Boolean);
        return validateStageName(d[lang], others);
      }).find(Boolean);
      if (bad) found[r.status] = bad === 'tooLong' ? t('admin.stageNames.tooLong', 'Use 40 characters or fewer') : t('admin.stageNames.duplicate', 'Another stage already has this name');
    }
    setErrors(found);
    if (Object.keys(found).length) return; // nothing is written until every name is acceptable
    setSaving(true);
    const results = await Promise.allSettled(dirty.map((r) => saveStageName(r.status, changedNames(r))));
    const failed: Record<string, string> = {};
    results.forEach((res, i) => {
      if (res.status === 'rejected') {
        const { headline, detail } = classifyMutationError(res.reason);
        failed[dirty[i].status] = detail || headline;
      }
    });
    setErrors(failed);
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([status]) => status in failed)));
    setSaving(false);
    if (results.some((res) => res.status === 'fulfilled')) {
      await qc.invalidateQueries({ queryKey: [...ORG_STAGE_NAMES_KEY] });
      if (!Object.keys(failed).length) toast(t('admin.stageNames.saved', 'Stage names saved'), undefined, 'success');
    }
  };

  const setField = (row: StageNameRow, lang: Lang, value: string) =>
    setDrafts((d) => {
      const { [lang]: _old, ...rest } = d[row.status] ?? {};
      return { ...d, [row.status]: value === saved(row)[lang] ? rest : { ...rest, [lang]: value } };
    });

  return (
    <section id="stage-names" tabIndex={-1} className="@container grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="stage-names-heading">
      <div>
      <h3 id="stage-names-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.stageNames.title', 'Sales and project stages')}</h3>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.stageNames.helper', 'Rename a stage to match your own process. A blank name keeps the shipped name. Records, filters and reports keep working.')}</p>
      </div><div className="min-w-0">
      {query.isError && !query.data ? (
        <ListState variant="error" title={t('admin.stageNames.loadError', 'The stages could not be loaded.')} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <ListState variant="loading" rows={3} />
      ) : (
        <>
          <div aria-hidden="true" className={`mt-4 hidden gap-3 border-b border-border pb-2 text-control text-muted-foreground @min-[40rem]:grid ${WIDE_COLUMNS}`}>
            <span>{t('admin.stageNames.stage', 'Stage')}</span>
            <span>{t('admin.stageNames.english', 'English')}</span>
            <span>{t('admin.stageNames.bahasa', 'Bahasa Indonesia')}</span>
          </div>
          {GROUPS.map((g) => (
            <div key={g} className="mt-4">
              <h4 className="text-control font-semibold text-foreground">{groupTitle[g]}</h4>
              <ul className="divide-y divide-border">
                {rows.filter((r) => projectStatusGroup(r.status as ProjectStatus) === g).map((r) => {
                  const shipped = shippedStatusLabel('project', r.status, tStatus);
                  const d = draftOf(r);
                  const err = errors[r.status];
                  return (
                    <li key={r.status} data-testid={`stage-name-row-${r.status}`} className={`grid gap-2 py-2 @min-[28rem]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @min-[28rem]:gap-3 @min-[40rem]:items-center ${WIDE_COLUMNS}`}>
                      <span className="min-w-0 break-words text-control text-foreground @min-[28rem]:row-span-2 @min-[40rem]:row-span-1">{shipped}</span>
                      <span className="flex items-center gap-2 @min-[28rem]:col-start-2 @min-[40rem]:col-start-auto">
                        <span aria-hidden="true" className="w-6 shrink-0 text-control text-muted-foreground @min-[40rem]:hidden">EN</span>
                        <TextField hideLabel fullWidth wrapperClassName="min-w-0 flex-1" label={t('admin.stageNames.inputEn', '{{stage}}, English name', { stage: shipped })}
                          placeholder={shippedStatusLabel('project', r.status, english)} aria-invalid={Boolean(err) || undefined}
                          value={d.en} onChange={(v) => setField(r, 'en', v)} />
                      </span>
                      <span className="flex items-center gap-2 @min-[28rem]:col-start-2 @min-[40rem]:col-start-auto">
                        <span aria-hidden="true" className="w-6 shrink-0 text-control text-muted-foreground @min-[40rem]:hidden">ID</span>
                        <TextField hideLabel fullWidth wrapperClassName="min-w-0 flex-1" label={t('admin.stageNames.inputId', '{{stage}}, Bahasa Indonesia name', { stage: shipped })}
                          placeholder={shippedStatusLabel('project', r.status, idT ?? english)} aria-invalid={Boolean(err) || undefined}
                          value={d.id} onChange={(v) => setField(r, 'id', v)} />
                      </span>
                      {err && <div className="col-span-full" data-testid={`stage-name-error-${r.status}`}><FieldError id={`stage-name-error-${r.status}`}>{err}</FieldError></div>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="mt-4 flex justify-end">
            <Button variant="primary" disabled={saving || dirty.length === 0} onClick={() => void save()}>{t('admin.stageNames.save', 'Save')}</Button>
          </div>
        </>
      )}
      </div>
    </section>
  );
};

const OrgStageNames: React.FC = () => (usePermission()('manage', 'orgStageNames') ? <StageNamesCard /> : null);
export default OrgStageNames;
