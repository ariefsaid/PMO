import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { BUILT_IN_ROLES, builtInRoleName } from '@/src/auth/builtInRoles';
import { useLeaveTypes, useLeaveSettingsMutations } from '@/src/hooks/useLeave';
import { useSupervisorRole, useSetSupervisorRole } from '@/src/hooks/usePhoneCheckIn';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { ListState } from '@/src/components/blocks/ListState';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { useLeaveErrorText } from '../../crews/crewErrors';
import { Button } from '@/src/components/blocks/ActionButton';

export default function PeopleSettings() {
 const { t, i18n } = useTranslation('crews');
 const writeError = useLeaveErrorText();
 const saving = useContext(SettingsSaveContext)?.saving ?? false;
 const may = usePermission();
 const { realRole, effectiveRole } = useEffectiveRole();
 const canLeave = may('manage', 'leaveRequest', { record: { viewOnly: realRole !== effectiveRole } });
 const canPhone = may('manage', 'checkInSettings');
 const types = useLeaveTypes();
 const { createType, archiveType } = useLeaveSettingsMutations();
 const role = useSupervisorRole(canPhone);
 const setRole = useSetSupervisorRole();
 const [name, setName] = useState('');
 const [removed, setRemoved] = useState<string[]>([]);
 const [archiveErrors, setArchiveErrors] = useState<Record<string, string>>({});
 const [choice, setChoice] = useState<string | null>(null);
 const [problem, setProblem] = useState<string | null>(null);
 const [roleProblem, setRoleProblem] = useState(false);
 const leaveDirty = name.trim() !== '' || removed.length > 0;
 const leaveReady = !types.isPending && !types.isError;
 const phoneDirty = choice !== null && choice !== (role.data ?? '');
 const phoneReady = !role.isPending && !role.isError;
 const latestRef = useRef({ canLeave, leaveReady, canPhone, phoneReady });
 useLayoutEffect(() => {
   latestRef.current = { canLeave, leaveReady, canPhone, phoneReady };
 });
 const leaveShared = useSettingsSaveEntry({ dirty: leaveDirty, count: removed.length + (name.trim() ? 1 : 0), invalid: !canLeave || !leaveReady, reset: () => { setName(''); setRemoved([]); setArchiveErrors({}); setProblem(null); }, save: async () => {
   let failure: string | null = null;
   let stopped = false;
   for (const id of removed) {
     if (!latestRef.current.canLeave || !latestRef.current.leaveReady) {
       stopped = true;
       break;
     }
     try { await archiveType.mutateAsync(id); setRemoved((old) => old.filter((x) => x !== id)); } catch (error) { failure = writeError(error); setArchiveErrors((old) => ({ ...old, [id]: failure! })); }
   }
   if (!stopped && name.trim()) {
     if (!latestRef.current.canLeave || !latestRef.current.leaveReady) {
       stopped = true;
     } else {
       try { await createType.mutateAsync(name); setName(''); } catch (error) { failure = writeError(error); }
     }
   }
   setProblem(failure); if (stopped || failure) throw new Error(failure ?? 'Leave settings are not ready');
 }});
 const phoneShared = useSettingsSaveEntry({ dirty: phoneDirty, invalid: !canPhone || !phoneReady, busy: setRole.isPending, reset: () => { setChoice(null); setRoleProblem(false); }, save: async () => {
   if (!latestRef.current.canPhone || !latestRef.current.phoneReady) throw new Error('Phone check-in settings are not ready');
   try { await setRole.mutateAsync(choice || null); setChoice(null); setRoleProblem(false); } catch (error) { setRoleProblem(true); throw error; }
 }});
 return <SettingsSection title={t('administration:peopleSite.leavePhone', 'Leave and phone check-in')}><div className="space-y-3 p-4"><h3 className="font-semibold">{t('leave.switchHeading', 'Leave requests')}</h3>
   {!canLeave && <SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
   {!canLeave && leaveDirty && <p role="status">{t('leave.draftHeld', 'Your leave settings draft is kept. Reset it or resume editing when access returns.')}</p>}
   <p>{t('leave.approvalRouting', 'A pending request goes to the active manager on the person record. If missing or inactive, it goes to an HR Manager, then an Admin. The person on leave and the person who entered the request cannot decide it.')}</p>
   {types.isPending ? <ListState variant="loading" rows={2} /> : types.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void types.refetch()} /> : <>{(types.data ?? []).filter((x) => !x.archived_at && !removed.includes(x.id)).length === 0 && <p>{t('leave.noTypes', 'No leave types yet. Add the types your organisation uses.')}</p>}<ul>{(types.data ?? []).filter((x) => !x.archived_at && !removed.includes(x.id)).map((x) => <li key={x.id}>{x.name} {canLeave && <Button variant="ghost" disabled={saving} onClick={() => setRemoved((old) => [...old, x.id])}>{t('archive', 'Archive')}</Button>}</li>)}</ul>{removed.map((id) => <div key={id}>{types.data?.find((x) => x.id === id)?.name} — {t('archive', 'Archive')} <Button variant="ghost" disabled={saving} onClick={() => setRemoved((old) => old.filter((x) => x !== id))}>{t('administration:pageSave.reset', 'Reset')}</Button><SettingsChangedMark changed={leaveShared} />{archiveErrors[id] && <p role="alert">{archiveErrors[id]}</p>}</div>)}{canLeave && <><TextField label={t('leave.typeName', 'New type')} value={name} disabled={saving} onChange={setName} /><SettingsChangedMark changed={leaveShared && name.trim() !== ''} /></>}</>}
   {problem && <p role="alert">{problem}</p>}
 </div><div className="space-y-3 p-4"><h3 className="font-semibold">{t('checkIn.supervisorRole', 'Who decides outside-area check-ins')}</h3>
   {!canPhone && <SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
   {!canPhone && phoneDirty && <p role="status">{t('checkIn.draftHeld', 'Your check-in approver draft is kept. Reset it or resume editing when access returns.')}</p>}
   {role.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void role.refetch()} /> : <><SelectField label={t('checkIn.supervisorRole', 'Who decides outside-area check-ins')} value={choice ?? role.data ?? ''} disabled={!canPhone || role.isPending || saving} onChange={setChoice} options={[{ value: '', label: t('checkIn.supervisorRoleDefault', "The crew's field controller or a crew manager") }, ...BUILT_IN_ROLES.map((r) => ({ value: r.key, label: builtInRoleName(r.key, i18n.language) }))]} /><SettingsChangedMark changed={phoneShared && phoneDirty} /></>}
   {roleProblem && <p role="alert">{t('administration:pageSave.failed', 'Some changes were not saved. Try again.')}</p>}
 </div></SettingsSection>;
}
