import React from 'react';
import { ExpenseClaimFormModal } from './ExpenseClaimFormModal';
import { useOwnAdvanceOptions } from './useOwnAdvanceOptions';

type Props = Omit<React.ComponentProps<typeof ExpenseClaimFormModal>, 'advanceOptions' | 'advanceLoad'>;

/** The claim form with its advance choices, read when the form opens rather than with the page behind it. */
export const ExpenseClaimFormWithChoices: React.FC<Props> = (props) => {
  const ownAdvances = useOwnAdvanceOptions(props.initial?.advanceId ?? null);
  return <ExpenseClaimFormModal {...props} advanceOptions={ownAdvances.options} advanceLoad={ownAdvances} />;
};
