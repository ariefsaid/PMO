import { useTranslation } from 'react-i18next';
import type { CurrencyText } from '@/src/components/blocks/fields/CurrencyAmountField';

/** The currency field's words, from the equipment locale (both rental forms share them). */
export function useEquipmentCurrencyText(): CurrencyText {
  const { t } = useTranslation('equipment');
  return {
    loading: t('availability.currencyLoading', 'Loading the currency. You can enter the amount; saving waits.'),
    unavailable: t('availability.currencyUnavailable', 'The currency could not be loaded. Your amount is kept.'),
    retry: t('availability.currencyRetry', 'Try again'),
    other: t('availability.currencyOther', 'Rented in another currency'),
    choose: t('availability.currencyChoose', 'Choose a currency…'),
    back: t('availability.currencyBack', 'Use the organisation currency'),
    otherLabel: t('availability.currency', 'Currency'),
  };
}
