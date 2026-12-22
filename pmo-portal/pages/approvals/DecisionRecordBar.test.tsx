import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { DecisionRecordBar } from './DecisionRecordBar';

const renderBar = (props: Partial<React.ComponentProps<typeof DecisionRecordBar>> = {}) => render(
  <MemoryRouter><DecisionRecordBar kind="daily_report" href="/site-reports/dr-1" blocked={false} {...props} /></MemoryRouter>,
);

it('says the decision is taken on the record page and names the record in the button', () => {
  renderBar();
  expect(screen.getByText('The decision is made on the record page.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Open daily report/ })).toHaveAttribute('href', '/site-reports/dr-1');
});

it('names a material request in its own words', () => {
  renderBar({ kind: 'material', href: '/material-requests/m1' });
  expect(screen.getByRole('link', { name: /Open material request/ })).toBeInTheDocument();
});

it('holds the button disabled, with no link, while the evidence is missing', () => {
  renderBar({ blocked: true });
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.getByRole('button', { name: /Open daily report/ })).toBeDisabled();
});
