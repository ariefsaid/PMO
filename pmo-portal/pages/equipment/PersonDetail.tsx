import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { usePersonChecklist } from '@/src/hooks/useClearance';
import { usePerson } from '@/src/hooks/useDocumentExpiry';
import { HomeProjectSection } from '@/pages/people/HomeProjectSection';
import { ExpiryDocumentsCard } from './ExpiryDocumentsCard';
import { usePermission } from '@/src/auth/usePermission';
import { MarkLeftDialog } from '../admin/MarkLeftDialog';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';

/** A person's record (#2542): name, code and their expiring documents. The roster increment extends it. */
const PersonDetail: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { personId = '' } = useParams();
  const q = usePerson(personId);
  const [leaving, setLeaving] = useState(false);
  const mayMarkLeft = usePermission()('archive', 'person');
  // #2707: the checklist link exists only while the organisation setting is on and the role may read it.
  const clearanceOn = useOrgSwitch('clearance').data === true;
  const mayViewClearance = usePermission()('view', 'personClearance');
  const showClearance = clearanceOn && mayViewClearance;
  const checklist = usePersonChecklist(personId, showClearance);
  // The trail: the shell's breadcrumb carries it on a desktop; on a phone this is the way back (map #3277 rule 9).
  const back = <BackBar phoneOnly label={t('equipment:people.title', 'People')} onBack={() => navigate('/people')} />;
  if (q.isPending) return <>{back}<ListState variant="loading" rows={3} /></>;
  if (q.isError) return <>{back}<ListState variant="error" title={t('equipment:people.error', 'This person could not be loaded.')}
    sub={t('equipment:expiry.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('equipment:usage.retry', 'Retry')} /></>;
  if (!q.data) return <>{back}<ListState variant="empty" framed title={t('equipment:people.notFound', 'This person was not found')}
    sub={t('equipment:people.notFoundSub', 'They may have been archived, or you may not have access.')}
    action={{ label: t('equipment:people.openExpiring', 'Open expiring documents'), onClick: () => navigate('/equipment/expiring') }} /></>;
  return (
    <RecordShell
      trail={[{ label: t('equipment:people.title', 'People'), href: '/people' }, { label: q.data.name }]}
      back={{ label: t('equipment:people.title', 'People'), onBack: () => navigate('/people') }}
      items={[]} value="" onChange={() => undefined}
      ariaLabel={t('equipment:people.sections', 'Person sections')} idBase="equipment-person"
      /* One header: name, the on-record state, the code; Mark as left is a record action in the menu. */
      header={<RecordHeader panelInset clampNameOnMobile actionsOnTitleRow name={q.data.name}
        status={<StatusPill variant="neutral">{t('equipment:people.active', 'Active')}</StatusPill>}
        meta={<span className="record-id">{q.data.code}</span>}
        menuItems={mayMarkLeft ? [{ key: 'left', label: t('administration:people.markLeft', 'Mark as left'), danger: true, onSelect: () => setLeaving(true) }] : undefined}
        menuLabel={t('equipment:people.actions', 'Person actions')} />}>
      <RecordStack>
      <HomeProjectSection person={q.data} />
      {/* Walk H2: the checklist read as an empty heading when it was a text link; it is a section with its progress and an Open action. */}
      {showClearance && (
        <RecordSection data-testid="person-clearance-section"
          title={t('administration:clearance.person.link', 'Cleared-for-site checklist')}
          actions={<Link to={`/clearance/${q.data.id}`} className={buttonClasses('outline', 'sm')}>{t('administration:clearance.person.open', 'Open checklist')}</Link>}>
          <p className="text-control text-muted-foreground">
            {checklist.isPending ? t('common:ui.listState.loading', 'Loading…')
              : checklist.isError ? t('administration:clearance.person.loadError', 'This checklist could not be loaded.')
              : t('administration:clearance.person.progress', '{{done}} of {{count}} done', { done: checklist.data.filter((r) => r.state === 'done' || r.state === 'expiring').length, count: checklist.data.length })}
          </p>
        </RecordSection>
      )}
      <ExpiryDocumentsCard kind="person" subjectId={q.data.id} />
      </RecordStack>
      <MarkLeftDialog person={leaving ? q.data : null} onClose={() => setLeaving(false)} />
    </RecordShell>
  );
};
export default PersonDetail;
