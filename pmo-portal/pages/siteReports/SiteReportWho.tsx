import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectField } from '@/src/components/blocks/fields';
import { CrewPicker, PersonPicker } from './CrewPersonPickers';
import { useAuth } from '@/src/auth/useAuth';
import { useCrews } from '@/src/hooks/useCrews';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import { repositories } from '@/src/lib/repositories';
import type { SiteReportForm } from './siteReportForm';

interface Props {
  form: Pick<SiteReportForm, 'crewId' | 'personId' | 'areaId' | 'foremanPersonId'>;
  editable: boolean;
  onChange: (patch: Partial<SiteReportForm>) => void;
  /** Read as plain text, label above value, in the left column of the check and validate screens (sr-check, sr-validate). */
  plain?: boolean;
}

/**
 * Who the report is for and which area prices it (docs/specs/site-report-crew-link.spec.md, areas-and-area-rates.spec.md).
 * Both are optional: a report may name a crew, or a named person when no crew applies, and may name an area that overrides its
 * work order's area for the rate. The section stays out of the way of a read-only report with no link, and the area choice stays
 * out of the way of an organisation with no areas.
 */
export const SiteReportWho: React.FC<Props> = ({ form, editable, onChange, plain = false }) => {
  const { t } = useTranslation('siteReport');
  const orgId = useAuth().currentUser?.org_id;
  // The crew and people lists are read when a picker opens, or when a saved choice needs its name (#3757).
  const [crewsOpened, setCrewsOpened] = useState(false);
  const [peopleOpened, setPeopleOpened] = useState(false);
  const [foremenOpened, setForemenOpened] = useState(false);
  const wantCrews = (editable && crewsOpened) || Boolean(form.crewId);
  const crews = useCrews(wantCrews);
  const people = useQuery({
    queryKey: ['daily-site-reports', orgId, 'lookup', 'link-people'],
    queryFn: () => repositories.dailySiteReport.listLinkPeople(),
    enabled: Boolean(orgId) && ((editable && peopleOpened) || Boolean(form.personId)),
    staleTime: 300_000,
  });
  // The foreman picker reads the member-readable directory: the id and the name only.
  const foremen = useQuery({
    queryKey: ['daily-site-reports', orgId, 'lookup', 'foremen'],
    queryFn: () => repositories.dailySiteReport.listForemanChoices(),
    enabled: Boolean(orgId) && ((editable && foremenOpened) || Boolean(form.foremanPersonId)),
    staleTime: 300_000,
  });
  const { liveAreas, areas } = useWorkOrderLists();
  const areaOptions = useMemo(() => {
    const live = liveAreas.map((a) => ({ value: a.id, label: a.name }));
    const kept = form.areaId && !live.some((o) => o.value === form.areaId) ? areas.filter((a) => a.id === form.areaId).map((a) => ({ value: a.id, label: a.name })) : [];
    return [...live, ...kept];
  }, [liveAreas, areas, form.areaId]);
  const showArea = areaOptions.length > 0;
  if (!editable && !form.crewId && !form.personId && !form.areaId && !form.foremanPersonId) return null;
  if (plain) {
    const facts = [
      { key: 'foreman', label: t('who.foreman', 'Foreman'), value: foremen.data?.find((f) => f.id === form.foremanPersonId)?.name ?? '—' },
      ...(form.crewId ? [{ key: 'crew', label: t('who.crew', 'Crew'), value: crews.data?.find((c) => c.id === form.crewId)?.name ?? '—' }] : []),
      ...(form.personId ? [{ key: 'person', label: t('who.person', 'Person (when no crew applies)'), value: people.data?.find((p) => p.id === form.personId)?.name ?? '—' }] : []),
      { key: 'area', label: t('who.area', 'Rate area'), value: form.areaId ? (areaOptions.find((a) => a.value === form.areaId)?.label ?? '—') : t('who.areaDefault', "The work order's area") },
    ];
    return (
      <RecordSection title={t('who.title', 'Foreman, crew and area')} data-testid="dsr-who-plain">
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {facts.map((f) => <div key={f.key}><dt className="text-muted-foreground">{f.label}</dt><dd className="text-foreground">{f.value}</dd></div>)}
        </dl>
      </RecordSection>
    );
  }
  return (
    <RecordSection title={t('who.title', 'Foreman, crew and area')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <PersonPicker onOpen={() => setForemenOpened(true)} label={t('who.foreman', 'Foreman')} value={form.foremanPersonId ?? ''} disabled={!editable} people={foremen.data ?? []}
          read={{ pending: foremen.isPending, error: foremen.isError, retry: () => { if (!foremen.isFetching) void foremen.refetch(); } }}
          onChange={(v) => onChange({ foremanPersonId: v })}
          helper={editable ? t('who.foremanHelp', 'Each foreman has one report for a work order and day. The foreman cannot validate or return the report.') : undefined} />
        <CrewPicker onOpen={() => setCrewsOpened(true)} value={form.crewId} disabled={!editable} crews={crews.data ?? []}
          read={{ pending: crews.isPending, error: crews.isError, retry: () => { if (!crews.isFetching) void crews.refetch(); } }}
          onChange={(v) => onChange(v ? { crewId: v, personId: '' } : { crewId: '' })} />
        <PersonPicker onOpen={() => setPeopleOpened(true)} value={form.personId} disabled={!editable || Boolean(form.crewId)} people={people.data ?? []}
          read={{ pending: people.isPending, error: people.isError, retry: () => { if (!people.isFetching) void people.refetch(); } }}
          onChange={(v) => onChange({ personId: v })}
          helper={form.crewId ? t('who.personHelp', 'A report names a crew or a person, not both. Clear the crew to name a person.') : undefined} />
        {showArea && (
          <SelectField label={t('who.area', 'Rate area')} value={form.areaId} disabled={!editable} onChange={(v) => onChange({ areaId: v })}
            options={[{ value: '', label: t('who.areaDefault', "The work order's area") }, ...areaOptions]}
            helper={t('who.areaHelp', "Prices the report's lines at that area's rates. Leave it to use the work order's area.")} />
        )}
      </div>
    </RecordSection>
  );
};
