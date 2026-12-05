import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addOne, cartRecord, freshCart, stepQty, totals } from '../../src/cart/cart';
import type { Catalog } from '../../src/types';

const catalog = JSON.parse(readFileSync(new URL('../../config/catalog.json', import.meta.url), 'utf8')) as Catalog;

describe('cart', () => {
  it('every product has a price', () => {
    for (const item of [...catalog.sunglasses, ...catalog.hats]) expect(item.price).toBeGreaterThan(0);
  });
  it('adds units per product and color, and totals them', () => {
    const cart = freshCart();
    addOne(cart, 'sunglass-aviator');
    addOne(cart, 'sunglass-aviator');
    cart.cardColor['sunglass-aviator'] = 1;
    addOne(cart, 'sunglass-aviator');
    addOne(cart, 'hat-cap');
    expect(cart.lines.map((l) => [l.itemId, l.colorIndex, l.qty])).toEqual([['sunglass-aviator', 0, 2], ['sunglass-aviator', 1, 1], ['hat-cap', 0, 1]]);
    const sum = totals(cart, catalog);
    expect(sum).toMatchObject({ units: 4, lines: 3, distinctProducts: 2, sunglassesUnits: 3, hatsUnits: 1, value: 3 * 1890 + 790 });
    expect(cartRecord(cart, catalog)[1]).toMatchObject({ itemName: 'Aviator', qty: 1, unitPrice: 1890 });
  });
  it('removes a line when its quantity reaches zero', () => {
    const cart = freshCart();
    addOne(cart, 'hat-beret');
    expect(stepQty(cart, 0, -1)).toBe(0);
    expect(cart.lines).toEqual([]);
  });
});
