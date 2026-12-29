import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MoneyStep } from './MoneyStep';

const card = (props: Partial<React.ComponentProps<typeof MoneyStep>> = {}) => render(
  <ol><MoneyStep label="Contract value" value="Rp 272 M" exact="Rp 272.000.000.000" detail="Source: priced contract lines." {...props} /></ol>);

describe('MoneyStep (#3849)', () => {
  it('draws the short amount and keeps the exact amount in the accessible name', () => {
    card({ lead: true });
    expect(screen.getByText('Rp 272 M')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Contract value Rp 272.000.000.000' })).toBeInTheDocument();
  });
  it('shows the exact amount, then the source, when the figure is pressed', async () => {
    card();
    await userEvent.click(screen.getByText('Rp 272 M'));
    expect(await screen.findByTestId('money-step-exact')).toHaveTextContent('Rp 272.000.000.000');
    expect(screen.getByRole('dialog')).toHaveTextContent('Source: priced contract lines.');
  });
  it('shows the exact amount in the library tooltip on hover, with no native title', async () => {
    card();
    await userEvent.hover(screen.getByText('Rp 272 M'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Rp 272.000.000.000');
    expect(screen.getByRole('listitem').querySelector('[title]')).toBeNull();
  });
  it('shows the exact amount once when pressed: the popover takes over from the tooltip', async () => {
    card();
    await userEvent.hover(screen.getByText('Rp 272 M'));
    await userEvent.click(screen.getByText('Rp 272 M'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Rp 272.000.000.000');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('a card that is not the lead card uses the short amount too, with its share and its exact caption', () => {
    card({ label: 'Paid', value: 'Rp 57,4 M', exact: 'Rp 57.448.743.406', percentage: 19, caption: 'of Rp 61,6 M invoiced, including tax', captionExact: 'of Rp 61.640.506.959 invoiced, including tax' });
    expect(screen.getByText('Rp 57,4 M')).toBeInTheDocument();
    expect(screen.getByText('of Rp 61,6 M invoiced, including tax')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Paid Rp 57.448.743.406 19% of Rp 61.640.506.959 invoiced, including tax' })).toBeInTheDocument();
  });
  it('an unknown amount stays a dash with no exact line', () => {
    card({ value: '—', exact: undefined });
    expect(screen.getByRole('listitem', { name: 'Contract value —' })).toBeInTheDocument();
  });
});
