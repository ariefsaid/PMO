/**
 * ToolChips — a compact, collapsible trace of the calls made during one assistant turn.
 * The summary stays visible while each row shows a translated verb and a bounded object label.
 * Adapted from MIT-licensed sources; notice in ./THIRD_PARTY_NOTICE.md.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';

interface ToolPayload {
  entity?: string;
  rowCount?: number;
  toolName?: string;
  name?: string;
  input?: unknown;
  result?: unknown;
}

function isToolPayload(value: unknown): value is ToolPayload {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function ToolCallRow({ payload, compact = false }: { payload: unknown; compact?: boolean }) {
  const { t } = useTranslation('assistantPanel');
  const call = isToolPayload(payload) ? payload : {};
  const input = asRecord(call.input);
  const result = asRecord(call.result);
  const rawToolName = call.toolName ?? call.name;
  // Older agent events call the generic read tool `query_entity`; newer catalog
  // events use `read`. Keep both event shapes human-readable in the same panel.
  const toolName = rawToolName === 'query_entity' ? 'read' : rawToolName;
  const entityName = typeof call.entity === 'string'
    ? call.entity
    : typeof input.entity === 'string'
      ? input.entity
      : typeof result.entity === 'string'
        ? result.entity
        : undefined;
  const rowCount = typeof call.rowCount === 'number'
    ? call.rowCount
    : typeof result.rowCount === 'number'
      ? result.rowCount
      : undefined;
  if (!entityName && toolName !== 'act' && toolName !== 'find' && toolName !== 'read') {
    return (
      <li className={`flex items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground ${compact ? '' : 'min-h-10 bg-muted/50'}`}>
        <Icon name="check" aria-hidden="true" className="size-4 shrink-0" />
        {t('toolChips.checking', 'Checking your data…')}
      </li>
    );
  }

  const entityKey = toolName === 'act'
    ? 'change'
    : toolName === 'find' && !entityName
      ? 'catalog'
      : entityName ?? (toolName === 'read' ? 'record' : undefined);
  const entity = entityKey
    ? entityKey === 'record'
      ? t('entities.record', 'records')
      : t(`entities.${entityKey}`, { defaultValue: entityKey })
    : undefined;
  const verb = toolName === 'find'
    ? t('toolChips.searching', 'Searching')
    : toolName === 'read'
      ? t('toolChips.reading', 'Reading')
      : toolName === 'act'
        ? t('toolChips.preparing', 'Preparing')
        : t('toolChips.lookingUp', 'Looking up');

  return (
    <li className={`flex flex-wrap items-center gap-2 rounded-md px-2 py-1 text-xs text-foreground ${compact ? '' : 'min-h-10 bg-muted/50'}`}>
      <Icon name={toolName === 'read' ? 'doc' : toolName === 'act' ? 'check' : 'search'} aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span>{verb}</span>
      {entity && <span className="rounded bg-background px-1.5 py-0.5 text-xs text-muted-foreground">{entity}</span>}
      {rowCount !== undefined && (
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {t('toolChips.rowCount', { count: rowCount, defaultValue: '{{count}} rows' })}
        </span>
      )}
    </li>
  );
}

export const ToolChips: React.FC<{ payloads: unknown[]; compact?: boolean }> = ({ payloads, compact = false }) => {
  const { t } = useTranslation('assistantPanel');
  if (payloads.length === 0) return null;

  const visible = payloads.slice(0, 4);
  const overflow = payloads.slice(4);

  if (compact) return (
    <ul className="mt-1 space-y-1" aria-label={t('toolChips.listLabel', 'Tool calls')}>
      {visible.map((payload, index) => <ToolCallRow key={index} payload={payload} compact />)}
      {overflow.length > 0 && <li className="text-xs text-muted-foreground">{t('toolChips.more', { count: overflow.length, defaultValue: '+{{count}} more' })}</li>}
    </ul>
  );

  return (
    <details className="group max-w-full text-panel">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-xs text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <Icon name="chev" aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <span>{t('toolChips.callCount', { count: payloads.length, defaultValue_one: '{{count}} tool call', defaultValue_other: '{{count}} tool calls' })}</span>
      </summary>
      <ul className="mt-1 space-y-1.5 pl-2" aria-label={t('toolChips.listLabel', 'Tool calls')}>
        {visible.map((payload, index) => <ToolCallRow key={index} payload={payload} />)}
        {overflow.length > 0 && (
          <li>
            <details className="group/more">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-xs text-muted-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <Icon name="chev" aria-hidden="true" className="size-3.5 transition-transform group-open/more:rotate-90 motion-reduce:transition-none" />
                {t('toolChips.more', { count: overflow.length, defaultValue: '+{{count}} more' })}
              </summary>
              <ul className="mt-1 space-y-1.5 pl-2">
                {overflow.map((payload, index) => <ToolCallRow key={index + 4} payload={payload} />)}
              </ul>
            </details>
          </li>
        )}
      </ul>
    </details>
  );
};
