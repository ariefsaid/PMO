import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ContextCardsWidget as ContextCardsPayload } from '@/src/lib/agent/widgets/schema';

export function ContextCard({ widget }: { widget: ContextCardsPayload }): React.ReactElement {
  const { t } = useTranslation('assistantPanel');
  const total = widget.totalChunks ?? widget.cards.length;

  return (
    <section aria-label={t('contextCards.label', 'Context cards')} className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        {t('contextCards.allChunks', { count: total, defaultValue: 'All chunks {{count}}' })}
      </p>
      <ul className="space-y-2">
        {widget.cards.map((card, index) => (
          <li key={`${card.id ?? card.title}-${index}`} className="rounded-xl border border-border bg-card p-3 shadow-sm">
            <h3 className="break-words text-panel font-medium text-foreground">{card.title}</h3>
            {card.characterCount !== undefined && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('contextCards.characterCount', { count: card.characterCount, defaultValue: '{{count}} characters' })}
              </p>
            )}
            <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-panel text-muted-foreground">{card.excerpt}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-secondary px-2 py-1 text-xs text-secondary-foreground">{card.sourceType}</span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{card.sourceName}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
