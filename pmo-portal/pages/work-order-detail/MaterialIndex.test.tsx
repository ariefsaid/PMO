import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from '@/src/lib/i18n';

const h = vi.hoisted(() => ({
  plan: undefined as unknown, equipment: undefined as unknown, client: undefined as unknown,
  asked: {} as Record<string, unknown[]>,
}));
vi.mock('@/src/hooks/useUsageStandards', () => ({ useConsumablePlan: (...a: unknown[]) => (h.asked.plan = a, { data: h.plan }) }));
vi.mock('@/src/hooks/useEquipment', () => ({ useWorkOrderEquipment: (...a: unknown[]) => (h.asked.equipment = a, { data: h.equipment }) }));
vi.mock('@/src/hooks/useClientRequisitions', () => ({ useWorkOrderClientMaterial: (...a: unknown[]) => (h.asked.client = a, { data: h.client }) }));

import { MaterialIndex } from './MaterialIndex';
import { MATERIAL_SECTION } from './materialSections';

const show = (stock = true, client = true) => render(<MaterialIndex workOrderId="w1" showStock={stock} showClient={client} />);
const names = () => within(screen.getByRole('navigation', { name: 'Sections of this tab' })).getAllByRole('button').map((b) => b.textContent);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.plan = { noStandard: Array.from({ length: 61 }, (_, i) => ({ boqItemId: `b${i}` })) };
  h.equipment = { rows: [{ id: 'e1' }], truncated: false };
  h.client = { requisitions: [{ status: 'open' }, { status: 'cancelled' }, { status: 'draft' }] };
});

describe('#3853 the link row of the Materials tab', () => {
  it('names each section with the count that section holds', () => {
    show();
    expect(names()).toEqual(['Stock', 'Consumables · 61 without standard', 'Equipment · 1', 'Client material · 1 open']);
  });

  it('a section the role does not see has no link and asks for no count', () => {
    show(false, false);
    expect(names()).toEqual(['Equipment · 1']);
    expect(h.asked.plan).toEqual([undefined]);
    expect(h.asked.client).toEqual(['w1', false]);
  });

  it('says 0 when no client material was requested, and only names a section whose count is not known', () => {
    h.client = { requisitions: [] };
    h.plan = undefined; h.equipment = undefined;
    show();
    expect(names()).toEqual(['Stock', 'Consumables', 'Equipment', 'Client material · 0']);
  });

  it('a click goes to that section', async () => {
    render(<><MaterialIndex workOrderId="w1" showStock showClient />{Object.values(MATERIAL_SECTION).map((id) => <h2 key={id} id={id}>{id}</h2>)}</>);
    await userEvent.click(screen.getByRole('button', { name: /^Client material/ }));
    expect(document.getElementById(MATERIAL_SECTION.client)).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: /^Consumables/ }));
    expect(document.getElementById(MATERIAL_SECTION.consumables)).toHaveFocus();
  });
});
