import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { BUILT_IN_ROLES, builtInRoleName } from '@/src/auth/builtInRoles';
import { useLeaveTypes, useLeaveSettingsMutations } from '@/src/hooks/useLeave';
import { useSupervisorRole, useSetSupervisorRole } from '@/src/hooks/usePhoneCheckIn';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { ListState } from '@/src/components/blocks/ListState';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';

export default function PeopleSettings() {
 const { t, i18n } = useTranslation('crews');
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
 const [choice, setChoice] = useState<string | null>(null);
 const [problem, setProblem] = useState(false);
 const [roleProblem, setRoleProblem] = useState(false);
 useSettingsSaveEntry({ dirty: canLeave && (name.trim() !== '' || removed.length > 0), reset: () => { setName(''); setRemoved([]); setProblem(false); }, save: async () => {
   let failed = false;
   for (const id of removed) { try { await archiveType.mutateAsync(id); setRemoved((old) => old.filter((x) => x !== id)); } catch { failed = true; } }
   if (name.trim()) { try { await createType.mutateAsync(name); setName(''); } catch { failed = true; } }
   setProblem(failed); if (failed) throw new Error('Leave type save failed');
 }});
 useSettingsSaveEntry({ dirty: canPhone && choice !== null && choice !== (role.data ?? ''), busy: setRole.isPending, reset: () => { setChoice(null); setRoleProblem(false); }, save: async () => {
   try { await setRole.mutateAsync(choice || null); setChoice(null); setRoleProblem(false); } catch (error) { setRoleProblem(true); throw error; }
 }});
 return <div className="space-y-4"><SettingsSection title={t('leave.switchHeading', 'Leave requests')}>
   <p>{t('leave.approvalRouting', 'A pending request goes to the active manager on the person record. If missing or inactive, it goes to an HR Manager, then an Admin. The person on leave and the person who entered the request cannot decide it.')}</p>
   {types.isPending ? <ListState variant="loading" rows={2} /> : types.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void types.refetch()} /> : <><ul>{(types.data ?? []).filter((x) => !x.archived_at && !removed.includes(x.id)).map((x) => <li key={x.id}>{x.name} {canLeave && <Button variant="ghost" onClick={() => setRemoved((old) => [...old, x.id])}>{t('archive', 'Archive')}</Button>}</li>)}</ul>{canLeave && <TextField label={t('leave.typeName', 'New type')} value={name} onChange={setName} />}</>}
   {problem && <p role="alert">{t('administration:pageSave.failed', 'Some changes were not saved. Try again.')}</p>}
 </SettingsSection><SettingsSection title={t('checkIn.supervisorRole', 'Who decides outside-area check-ins')}>
   {role.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void role.refetch()} /> : <SelectField label={t('checkIn.supervisorRole', 'Who decides outside-area check-ins')} value={choice ?? role.data ?? ''} disabled={!canPhone || role.isPending} onChange={setChoice} options={[{ value: '', label: t('checkIn.supervisorRoleDefault', "The crew's field controller or a crew manager") }, ...BUILT_IN_ROLES.map((r) => ({ value: r.key, label: builtInRoleName(r.key, i18n.language) }))]} />}
   {roleProblem && <p role="alert">{t('administration:pageSave.failed', 'Some changes were not saved. Try again.')}</p>}
 </SettingsSection></div>;
}
