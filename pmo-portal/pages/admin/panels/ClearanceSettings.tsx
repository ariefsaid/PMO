import { SwitchState } from '@/src/components/admin/SwitchState';
import { Switch } from '@/src/components/blocks/Switch';
import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { usePermission } from '@/src/auth/usePermission';
import { useClearanceItems, useClearanceItemMutations } from '@/src/hooks/useClearance';
import { useDocumentTypes } from '@/src/hooks/useDocumentExpiry';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { ListState } from '@/src/components/blocks/ListState';
import { TextField, SelectField } from '@/src/components/blocks/fields';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { parseTargetDays } from '@/src/lib/checklistDue';
import type { ClearanceItemRow } from '@/src/lib/repositories/clearance';

type Draft = { item: ClearanceItemRow; archived?: boolean; fresh?: boolean; target: string; error?: boolean };
export default function ClearanceSettings() {
 const { t } = useTranslation('administration');
 const enabled = useOrgSwitch('clearance');
 if (enabled.isPending) return <ListState variant="loading" rows={3} />;
 if (enabled.isError) return <ListState variant="error" title={t('clearance.setting.loadError', 'This setting could not be loaded.')} onRetry={() => void enabled.refetch()} />;
 if (!enabled.data) return <ListState variant="empty" title={t('clearance.off.title', 'The clearance checklist is not turned on')} sub={t('clearance.off.sub', 'An Admin can turn it on under Modules, in People and crews.')} />;
 return <ClearanceItemsSettings />;
}
function ClearanceItemsSettings() {
 const { t } = useTranslation('administration');
 const saving = useContext(SettingsSaveContext)?.saving ?? false;
 const canManage = usePermission()('manage', 'clearanceItem');
 const q = useClearanceItems(); const docs = useDocumentTypes('person');
 const { create, update } = useClearanceItemMutations();
 const [drafts, setDrafts] = useState<Record<string, Draft>>({});
 const [name, setName] = useState('');
 const [serial, setSerial] = useState(0);
 const [archiving, setArchiving] = useState<ClearanceItemRow | null>(null);
 const dirty = Object.keys(drafts).length > 0 || name.trim() !== '';
 const ready = !q.isPending && !q.isError;
 const invalid = !canManage || !ready || !!name.trim() || Object.values(drafts).some((d) => !d.archived && (!d.item.name.trim() || parseTargetDays(d.target) === undefined));
 const latestRef = useRef({ canManage, ready });
 useLayoutEffect(() => {
   latestRef.current = { canManage, ready };
 });
 useSettingsSaveEntry({ dirty, count: Object.keys(drafts).length + (name.trim() ? 1 : 0), invalid, reset: () => { setDrafts({}); setName(''); }, save: async () => {
   let failed = false;
   let stopped = false;
   for (const [id, draft] of Object.entries(drafts)) {
     if (!latestRef.current.canManage || !latestRef.current.ready) {
       stopped = true;
       break;
     }
     const { item, fresh, archived, target } = draft;
     try {
       if (fresh) await create.mutateAsync({ name: item.name, is_required: item.is_required, sort_order: item.sort_order, document_type_id: item.document_type_id, target_days: parseTargetDays(target) });
       else await update.mutateAsync({ id, patch: archived ? { archived_at: new Date().toISOString() } : { name: item.name, is_required: item.is_required, document_type_id: item.document_type_id, target_days: parseTargetDays(target) } });
       setDrafts((old) => { const next = { ...old }; delete next[id]; return next; });
     } catch { failed = true; setDrafts((old) => ({ ...old, [id]: { ...old[id], error: true } })); }
   }
   if (stopped || failed) throw new Error('Checklist save failed');
 }});
 const edit = (item: ClearanceItemRow, patch: Partial<Draft>) => setDrafts((old) => ({ ...old, [item.id]: { ...(old[item.id] ?? { item, target: item.target_days == null ? '' : String(item.target_days) }), ...patch } }));
 const items = [...(q.data ?? []), ...Object.values(drafts).filter((d) => d.fresh).map((d) => d.item)];
 return <SettingsSection title={t('clearance.items.heading', 'Checklist items')}>
 {!canManage && <SettingsReadOnlyNotice>{t('orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
 {!canManage && dirty && <p role="status">{t('clearance.items.draftHeld', 'Your checklist draft is kept. Reset it or resume editing when access returns.')}</p>}
 {q.isPending ? <ListState variant="loading" rows={3} /> : q.isError ? <ListState variant="error" title={t('clearance.items.loadError', 'The checklist items could not be loaded.')} onRetry={() => void q.refetch()} /> : <>
 {items.map((original) => { const d = drafts[original.id]; const item = d?.item ?? original; if (d?.archived) return <div key={item.id}>{item.name} — {t('clearance.items.archive', 'Archive')} <Button variant="ghost" disabled={saving} onClick={() => setDrafts((old) => { const next = { ...old }; delete next[item.id]; return next; })}>{t('pageSave.reset', 'Reset')}</Button><SettingsChangedMark changed={!!d} />{d.error && <p role="alert">{t('pageSave.failed', 'Some changes were not saved. Try again.')}</p>}</div>;
 const baselineTarget = original.target_days == null ? '' : String(original.target_days);
 const targetValue = d?.target ?? baselineTarget;
 const initialRequired = d?.fresh ? true : original.is_required;
 return <React.Fragment key={item.id}><SettingFieldRow label={t('clearance.items.name', 'Item name')} mark={<SettingsChangedMark changed={!!d && (d.fresh || item.name !== original.name)} />}><TextField label={t('clearance.items.name', 'Item name')} hideLabel value={item.name} disabled={!canManage || saving} onChange={(v) => edit(item, { item: { ...item, name: v } })} /></SettingFieldRow>
 <SettingFieldRow label={t('clearance.items.target', 'Target (days)')} mark={<SettingsChangedMark changed={!!d && targetValue !== baselineTarget} />}><TextField label={t('clearance.items.target', 'Target (days)')} hideLabel value={targetValue} disabled={!canManage || saving} onChange={(v) => edit(item, { target: v })} error={d && parseTargetDays(d.target) === undefined ? t('clearance.items.errTarget', 'Use a whole number of days from 1 to 365, or leave it blank.') : undefined} /></SettingFieldRow>
 <SettingFieldRow label={t('clearance.items.documentType', 'Takes its dates from this document')} mark={<SettingsChangedMark changed={!!d && item.document_type_id !== (d.fresh ? null : original.document_type_id)} />}><SelectField label={t('clearance.items.documentType', 'Takes its dates from this document')} hideLabel value={item.document_type_id ?? ''} disabled={!canManage || saving} onChange={(v) => edit(item, { item: { ...item, document_type_id: v || null } })} options={[{ value: '', label: t('clearance.items.noDocumentType', 'None: record the date on the checklist') }, ...(docs.data ?? []).filter((x) => !x.is_medical).map((x) => ({ value: x.id, label: x.name }))]} /></SettingFieldRow>
 <SettingFieldRow label={t('clearance.items.required', 'Required to be cleared')} mark={<SettingsChangedMark changed={!!d && item.is_required !== initialRequired} />} error={d?.error ? t('pageSave.failed', 'Some changes were not saved. Try again.') : undefined}><span className="flex items-center gap-3"><Switch checked={item.is_required} onChange={(v) => edit(item, { item: { ...item, is_required: v } })} disabled={!canManage || saving} label={t('clearance.items.required', 'Required to be cleared')} /><SwitchState checked={item.is_required} /></span>{canManage && <Button variant="ghost" disabled={saving} onClick={() => setArchiving(item)}>{t('clearance.items.archive', 'Archive')}</Button>}</SettingFieldRow></React.Fragment>; })}
 {canManage && <SettingFieldRow label={t('clearance.items.name', 'Item name')} mark={<SettingsChangedMark changed={name.trim() !== ''} />}><TextField label={t('clearance.items.name', 'Item name')} hideLabel value={name} disabled={saving} onChange={setName} /><Button className="mt-2" variant="outline" disabled={saving || !name.trim()} onClick={() => { const id = `new-${serial}`; const item = { id, name, is_required: true, sort_order: Math.max(0, ...items.map((x) => x.sort_order)) + 1, document_type_id: null, target_days: null }; setDrafts((old) => ({ ...old, [id]: { item, target: '', fresh: true } })); setSerial(serial + 1); setName(''); }}>{t('clearance.items.add', 'Add item')}</Button></SettingFieldRow>}
 {archiving && <ConfirmDialog open title={t('clearance.items.archiveTitle', 'Archive this item?')} description={t('clearance.items.archiveBody', 'It leaves every checklist and no longer counts toward being cleared. Dates already recorded are kept.')} confirmLabel={t('clearance.items.archive', 'Archive')} cancelLabel={t('clearance.cancel', 'Cancel')} onCancel={() => setArchiving(null)} onConfirm={() => { const item = archiving; if (drafts[item.id]?.fresh) setDrafts((old) => { const next = { ...old }; delete next[item.id]; return next; }); else edit(item, { archived: true }); setArchiving(null); }} />}
 </>}
 </SettingsSection>;
}
