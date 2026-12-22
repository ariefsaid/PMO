import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { Icon } from '@/src/components/blocks/Icon';

export interface BackBarProps {
  /** Parent label, e.g. "Projects". */
  label: string;
  onBack: () => void;
  className?: string;
  /**
   * Show the bar only at phone width (<=1100px, where the top-bar breadcrumb is not
   * visible). Loading / error / not-found states of record pages set this so they match
   * the loaded state and never show a redundant Back bar beside the breadcrumb on desktop.
   */
  phoneOnly?: boolean;
}

/**
 * Page-drill return affordance (distinct from the breadcrumb). A blue text link with an arrow, 44px tall. The whole
 * sentence is translated (word order differs by language), so pass an already-localized `label`.
 */
export const BackBar: React.FC<BackBarProps> = ({ label, onBack, className, phoneOnly }) => {
  const { t } = useTranslation();
  return (
    <div className={cn('mb-3.5 items-center gap-2.5 max-sm:mb-2', phoneOnly ? 'hidden max-[1100px]:flex' : 'flex', className)}>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-auto min-h-11 max-w-full items-center gap-1 whitespace-normal break-words rounded-md text-control font-medium text-primary-text transition-colors hover:underline active:translate-y-px focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-4"
      >
        <Icon name="back" />
        {t('shell.backBar.label', 'Back to {{label}}', { label })}
      </button>
    </div>
  );
};
