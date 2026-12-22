import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberWhole } from '@/src/lib/format';
import type { ApprovalScope } from '@/src/lib/selectors/approvals';

export const MAX_VISIBLE_KIND_CHIPS = 5;

export interface KindChipOption {
  value: ApprovalScope;
  label: string;
  count?: number;
}

export interface ApprovalKindChipsProps {
  options: readonly KindChipOption[];
  value: ApprovalScope;
  onChange: (scope: ApprovalScope) => void;
  ariaLabel: string;
  maxVisibleKinds?: number;
}

export const ApprovalKindChips: React.FC<ApprovalKindChipsProps> = ({
  options,
  value,
  onChange,
  ariaLabel,
  maxVisibleKinds = MAX_VISIBLE_KIND_CHIPS,
}) => {
  const { t } = useTranslation('approvalInbox');
  const isDesktop = useIsDesktop(640);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!isDesktop) setMoreOpen(false);
  }, [isDesktop]);

  if (options.length <= 1) return null;

  if (!isDesktop) {
    return (
      <div className="w-full min-w-0">
        <NativeSelect
          aria-label={ariaLabel}
          size="sm"
          value={value}
          onChange={(event) => onChange(event.target.value as ApprovalScope)}
          className="w-full min-w-0 max-w-full font-medium [&>select]:min-h-11"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.count === undefined ? opt.label : `${opt.label} (${formatNumberWhole(opt.count)})`}
            </option>
          ))}
        </NativeSelect>
      </div>
    );
  }

  const allOption = options.find((opt) => opt.value === 'all') ?? null;
  const kindOptions = options.filter((opt) => opt.value !== 'all');
  const visibleLimit = Number.isFinite(maxVisibleKinds) ? Math.max(0, Math.floor(maxVisibleKinds)) : MAX_VISIBLE_KIND_CHIPS;
  const visibleKinds = kindOptions.slice(0, visibleLimit);
  const overflowKinds = kindOptions.slice(visibleLimit);
  const inlineOptions = allOption ? [allOption, ...visibleKinds] : visibleKinds;
  const activeOverflow = overflowKinds.find((opt) => opt.value === value) ?? null;
  const overflowCount = overflowKinds.every((opt) => opt.count !== undefined)
    ? overflowKinds.reduce((sum, opt) => sum + (opt.count ?? 0), 0)
    : undefined;
  const triggerCount = activeOverflow ? activeOverflow.count : overflowCount;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-0.5"
    >
      {inlineOptions.map((opt) => {
        const isActive = opt.value === value;
        return (
          <Button
            key={opt.value}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
            className={cn(
              'shrink-0 gap-1.5 rounded-full px-3',
              isActive && 'border-primary bg-primary/10 font-semibold text-foreground',
            )}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className="rounded-full bg-background/80 px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">
                {formatNumberWhole(opt.count)}
              </span>
            )}
          </Button>
        );
      })}

      {overflowKinds.length > 0 && (
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger
            type="button"
            data-testid="approvals-kind-more"
            className={buttonClasses(
              'outline',
              'sm',
              cn(
                'shrink-0 gap-1.5 rounded-full px-3',
                activeOverflow && 'border-primary bg-primary/10 font-semibold text-foreground',
              ),
            )}
          >
            <span>
              {activeOverflow
                ? `${t('chips.more', 'More')} · ${activeOverflow.label}`
                : t('chips.more', 'More')}
            </span>
            {triggerCount !== undefined && (
              <span className="rounded-full bg-background/80 px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">
                {formatNumberWhole(triggerCount)}
              </span>
            )}
            <Icon name="chev" aria-hidden className="size-3.5 rotate-90 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-1.5">
            <div
              role="group"
              aria-label={t('chips.moreAria', 'More approval kinds')}
              className="flex flex-col gap-0.5"
            >
              {overflowKinds.map((opt) => {
                const isActive = opt.value === value;
                return (
                  <Button
                    key={opt.value}
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-pressed={isActive}
                    onClick={() => {
                      onChange(opt.value);
                      setMoreOpen(false);
                    }}
                    className={cn(
                      'w-full justify-between px-2.5 font-normal',
                      isActive && 'bg-secondary font-medium text-foreground',
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {opt.count !== undefined && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {formatNumberWhole(opt.count)}
                      </span>
                    )}
                  </Button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
};
