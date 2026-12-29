/**
 * #1505 P8 (FR-OPP-030/031): what was received, per line, on an Odoo-owned org. Blank everywhere means everything still open
 * (the shipped default); a figure on a line receives just that quantity and leaves the rest open in Odoo.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumberExact } from '@/src/lib/format';
import { TextField } from '@/src/components/blocks/fields';

import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import type { ReceiptQuantityProblem } from '@/src/lib/procurement/receiptQuantities';
import type { ReceiptItemWithUnit } from '@/src/hooks/useReceiptLineUnits';

export const OdooReceiptQuantities: React.FC<{
  items: readonly ReceiptItemWithUnit[];
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  invalid?: { name: string; reason: ReceiptQuantityProblem };
}> = ({ items, value, onChange, invalid }) => {
  const { t } = useTranslation('procurement');
  const problem = invalid && (invalid.reason === 'format'
    ? t('odoo.receipt.format', 'Enter the quantity in your number format, with at most 3 decimals.')
    : t('odoo.receipt.invalid', 'Enter a quantity above zero and no more than was ordered for {{name}}.', { name: invalid.name }));
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-1 text-sm font-semibold text-muted-foreground">{t('odoo.receipt.title', 'Quantity received')}</legend>
      <p className="mb-2 text-sm text-muted-foreground">{t('odoo.receipt.hint', 'Leave blank to receive everything still open. Odoo refuses more than is open.')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const unit = item.unit?.trim() ? stockUnitCode(item.unit.trim(), t) : '';
          const ordered = unit ? `${formatNumberExact(item.quantity)} ${unit}` : formatNumberExact(item.quantity);
          return (
            <TextField
              key={item.name}
              label={t('odoo.receipt.line', '{{name}} (ordered {{qty}})', { name: item.name, qty: ordered })}
              inputMode="decimal"
              error={invalid?.name === item.name ? problem : undefined}
              value={value[item.name] ?? ''}
              onChange={(next) => onChange({ ...value, [item.name]: next })}
            />
          );
        })}
      </div>
    </fieldset>
  );
};
