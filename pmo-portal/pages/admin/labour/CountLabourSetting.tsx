import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { DateField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { countLabourAddress, useLabourCountState } from '@/src/hooks/useLabourInProjectCost';
import { formatDay } from '@/src/lib/format';

/**
 * The setting "Count labour in project cost": its state in a word. It has no switch, because nothing changes before the
 * effect page. `canManage` is for Admin and Finance; an Executive reads the state.
 */
export default function CountLabourSetting({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation('labourCost');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data, isError, refetch } = useLabourCountState();
  const [from, setFrom] = useState('');
  const [asked, setAsked] = useState(false);

  let body: React.ReactNode;
  if (isError) body = <ListState variant="error" quiet title={t('counting.loadError', 'The setting could not be read.')} retryLabel={t('counting.retry', 'Try again')} onRetry={() => void refetch()} />;
  else if (!data) body = <div className="w-full"><ListState variant="loading" rows={2} /></div>;
  else {
    const counted = data.state === 'counted';
    const word = counted ? t('counting.state.counted', 'Counted since {{date}}', { date: formatDay(data.from) })
      : data.state === 'off' ? t('counting.state.off', 'Not counted yet') : t('counting.state.blocked', 'Not counted');
    const line = data.state === 'ledger' ? t('counting.reason.ledger', 'Salaries already come from the accounting system. Adding hours would count them twice.')
      : data.state === 'money_off' ? t('counting.reason.moneyOff', 'Turn on cost in money first.')
        : counted ? [data.changedBy, data.changedAt && formatDay(data.changedAt)].filter(Boolean).join(', ')
          : t('counting.forWhom', 'For organisations that do not record salaries in an accounting system.');
    body = <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-control font-medium">{t('counting.title', 'Count labour in project cost')}</span>
        <StatusPill variant={counted ? 'won' : 'neutral'}>{word}</StatusPill>
      </div>
      {line && <p className="text-control text-muted-foreground">{line}</p>}
      {canManage && data.state === 'off' && <>
        <DateField label={t('counting.from', 'Count hours from')} required value={from} onChange={setFrom}
          error={asked && !from ? t('counting.fromMissing', 'Choose a start date') : undefined} />
        <Button variant="primary" onClick={() => { if (from) navigate(countLabourAddress({ kind: 'change', from }, params)); else setAsked(true); }}>
          {t('counting.seeEffect', 'See the effect on projects')}
        </Button>
      </>}
      {canManage && counted && <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => navigate(countLabourAddress({ kind: 'change', from: data.from ?? '' }, params))}>{t('counting.changeDate', 'Change date')}</Button>
        <Button variant="outline" onClick={() => navigate(countLabourAddress({ kind: 'stop' }, params))}>{t('counting.stop', 'Stop counting')}</Button>
      </div>}
    </>;
  }
  return <SettingRow label={t('counting.projectCost', 'Project cost')}>{body}</SettingRow>;
}
