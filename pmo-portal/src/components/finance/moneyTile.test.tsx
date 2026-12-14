import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { moneyTileProps } from './moneyTile';

describe('moneyTileProps', () => {
  it('distinguishes absent amounts, explicit zero, and partially unknown totals', () => {
    expect(moneyTileProps({}, 'IDR').value).toBeNull();
    expect(renderToStaticMarkup(moneyTileProps({ IDR: 0 }, 'IDR').value)).toContain('0');
    const mixed = moneyTileProps({ USD: null, IDR: 500 }, 'IDR');
    expect(renderToStaticMarkup(mixed.value)).toContain('5');
    expect(mixed.unknown).toBe(true);
  });

  it('exposes secondary currencies as footer facts with their exact values', () => {
    const result = moneyTileProps({ USD: 120000000, IDR: 27312345600 }, 'USD');
    expect(result.primaryValue).toBe('$1.2M');
    expect(result.footerFacts).toHaveLength(1);
    const html = renderToStaticMarkup(result.footerFacts[0].value);
    expect(html).toContain('273M');
    expect(html).toContain('273,123,456');
  });
});
