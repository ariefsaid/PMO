import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImportWizard } from '@/src/components/import';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useUsers } from '@/src/hooks/useUsers';
import { useVendorOptions } from '@/src/hooks/useFkOptions';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import { CREW_QUERY_ROOTS, useCrews } from '@/src/hooks/useCrews';
import { makeCrewImportDescriptor, makeCrewMemberImportDescriptor } from '@/src/lib/import';
import { crewRepository } from '@/src/lib/repositories/crews';

/** Reads the lists the crews import checks names against, then opens the wizard (mounted only once the person picks it). */
const CrewImportRun: React.FC<{ onClose: (changed: boolean) => void }> = ({ onClose }) => {
  const { t } = useTranslation(['import', 'crews']);
  const users = useUsers();
  const vendors = useVendorOptions();
  const disciplines = useCostDisciplines();
  const descriptor = useMemo(() => makeCrewImportDescriptor({
    disciplines: (disciplines.data ?? []).map((d) => ({ id: d.id, name: d.name })),
    controllers: (users.data ?? []).filter((u) => u.status === 'active').map((u) => ({ id: u.id, name: u.full_name ?? u.email ?? u.id })),
    vendors: (vendors.data ?? []).map((v) => ({ id: v.value, name: v.sub ?? v.label })),
    existingCodes: async () => (await crewRepository.list()).map((c) => c.code),
  }, t), [disciplines.data, users.data, vendors.data, t]);
  if (users.isPending || vendors.isPending || disciplines.isPending) return null;
  return <ImportWizard descriptor={descriptor} onClose={onClose} />;
};

const CrewMemberImportRun: React.FC<{ onClose: (changed: boolean) => void }> = ({ onClose }) => {
  const { t } = useTranslation(['import', 'crews']);
  const orgId = useAuth().currentUser?.org_id;
  const crews = useCrews();
  const workers = useQuery({ queryKey: ['crew-import-workers', orgId], queryFn: () => crewRepository.workerRefs(), enabled: Boolean(orgId) });
  const roles = useQuery({ queryKey: ['crew-import-roles', orgId], queryFn: () => crewRepository.allRoles(), enabled: Boolean(orgId) });
  const descriptor = useMemo(() => makeCrewMemberImportDescriptor({
    crews: (crews.data ?? []).map((c) => ({ id: c.id, code: c.code })),
    workers: workers.data ?? [],
    roles: roles.data ?? [],
    existing: () => crewRepository.allMembers(),
  }, t), [crews.data, workers.data, roles.data, t]);
  if (crews.isPending || workers.isPending || roles.isPending) return null;
  return <ImportWizard descriptor={descriptor} onClose={onClose} />;
};

/**
 * "Import crews" and "Import crew members" on the Crews page (#2551). The reference lists (disciplines, users,
 * vendors, people, roles) are read once through the repository seam and RLS scopes them; nothing carries an org id.
 * They are read when a person picks an import, not when the page opens: the whole people directory and the
 * companies list are large and the page itself shows neither.
 * The buttons render only for those who may create a crew (the wizard's own gate); RLS stays the authority.
 */
export const CrewImports: React.FC = () => {
  const { t } = useTranslation(['import', 'crews']);
  const may = usePermission();
  const [importing, setImporting] = useState<'crew' | 'members' | null>(null);
  const allowed = may('create', 'crew');
  const qc = useQueryClient();
  if (!allowed) return null;
  const refresh = () => { void Promise.all([...CREW_QUERY_ROOTS, 'crew-import-workers', 'crew-import-roles'].map((r) => qc.invalidateQueries({ queryKey: [r] }))); };
  const close = (changed: boolean) => { setImporting(null); if (changed) refresh(); };
  return (
    <>
      <RecordMenu label={t('import:import', 'Import')} ariaLabel={t('import:import', 'Import')} items={[
        { key: 'crew', label: t('crews:importCrews', 'Import crews'), onSelect: () => setImporting('crew') },
        { key: 'members', label: t('crews:importMembers', 'Import crew members'), onSelect: () => setImporting('members') },
      ]} />
      {importing === 'crew' && <CrewImportRun onClose={close} />}
      {importing === 'members' && <CrewMemberImportRun onClose={close} />}
    </>
  );
};
