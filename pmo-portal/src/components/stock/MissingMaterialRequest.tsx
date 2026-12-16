import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { trackFormOutcome, trackFormRetried } from '@/src/lib/analytics';

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; people: number } | { kind: 'error'; message: string };

/**
 * #3564: for someone who may not add materials, ask the people who maintain the catalogue to add the one that was searched for. The form the person
 * is filling stays as it is: nothing navigates. No catalogue item is created and no permission changes. The request id belongs to the searched
 * name, so a second tap or a retry after a lost reply is the same request and tells the maintainers once.
 */
export const MissingMaterialRequest: React.FC<{ name: string; context?: string }> = ({ name, context }) => {
  const { t } = useTranslation('stock');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const ids = useRef<{ name: string; id: string }>({ name, id: crypto.randomUUID() });
  const running = useRef(false);
  const searched = name.trim();
  useEffect(() => {
    if (ids.current.name !== name) { ids.current = { name, id: crypto.randomUUID() }; if (!running.current) setState({ kind: 'idle' }); }
  }, [name]);
  const send = async () => {
    if (running.current) return;
    running.current = true;
    if (state.kind === 'error') trackFormRetried('missing-material-request', 'stock');
    setState({ kind: 'sending' });
    try {
      const people = await repositories.stock.master.requestMissingMaterial({ requestId: ids.current.id, name: searched, context: context ?? null, returnPath: window.location.pathname + window.location.search });
      setState({ kind: 'sent', people });
      trackFormOutcome('missing-material-request', 'stock', 'completed');
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'not-found' || code === 'P0002') setState({ kind: 'error', message: t('form.itemRequestNobody', 'Nobody in your organisation can add materials yet. Ask an administrator.') });
      else { const { headline, detail } = classifyMutationError(err); setState({ kind: 'error', message: detail ? joinSentences(headline, detail) : headline }); }
    } finally { running.current = false; }
  };
  if (!searched) return null;
  if (state.kind === 'sent') return <span role="status" data-testid="material-request-sent">{t('form.itemRequestSent', 'Sent. The people who maintain the catalogue were told. This form stays as it is.')}</span>;
  return (
    <span className="flex flex-col items-center gap-1" data-testid="material-request">
      <Button type="button" variant="outline" size="sm" loading={state.kind === 'sending'} onClick={() => void send()}>
        {t('form.itemRequestAsk', { defaultValue: 'Ask for "{{name}}" to be added', name: searched })}
      </Button>
      {state.kind === 'error' && <span role="alert" className="text-destructive-text" data-testid="material-request-error">{state.message}</span>}
    </span>
  );
};
