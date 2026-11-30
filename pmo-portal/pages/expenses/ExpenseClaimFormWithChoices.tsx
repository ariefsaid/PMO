import React from 'react';
import { ExpenseClaimFormModal } from './ExpenseClaimFormModal';
import { useOwnAdvanceOptions } from './useOwnAdvanceOptions';
import { useProjectChoices } from './useProjectChoices';

type Props = Omit<React.ComponentProps<typeof ExpenseClaimFormModal>, 'projectOptions' | 'projectLoad' | 'advanceOptions' | 'advanceLoad'>;

/** The claim form with its project and advance choices, read when the form opens rather than with the page behind it. */
export const ExpenseClaimFormWithChoices: React.FC<Props> = (props) => {
  const projectChoices = useProjectChoices();
  const ownAdvances = useOwnAdvanceOptions(props.initial?.advanceId ?? null);
  return <ExpenseClaimFormModal {...props} projectOptions={projectChoices.options} projectLoad={projectChoices} advanceOptions={ownAdvances.options} advanceLoad={ownAdvances} />;
};
