import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addOne, cartRecord, formatPrice, freshCart, shownPrice, shownTotal, stepQty, totals } from '../../src/cart/cart';
import type { Catalog } from '../../src/types';

const catalog = JSON.parse(readFileSync(new URL('../../config/catalog.json', import.meta.url), 'utf8')) as Catalog;

describe('cart', () => {
  it('every product has a price', () => {
    for (const item of [...catalog.sunglasses, ...catalog.hats]) expect(item.price).toBeGreaterThan(0);
  });
  it('every product has a US dollar price for the English-only sites', () => {
    for (const item of [...catalog.sunglasses, ...catalog.hats]) expect(item.priceUsd).toBeGreaterThan(0);
  });
  it('US dollar prices keep the NT$ order: dearer stays dearer, equal stays equal', () => {
    const items = [...catalog.sunglasses, ...catalog.hats];
    for (const a of items) for (const b of items) {
      const nt = Math.sign(a.price! - b.price!);
      const usd = Math.sign(a.priceUsd! - b.priceUsd!);
      expect([a.id, b.id, usd]).toEqual([a.id, b.id, nt]);
    }
  });
  it('shows US dollars on English-only sites and keeps NT$ for the Sheet', () => {
    const cart = freshCart();
    addOne(cart, 'sunglass-aviator');
    addOne(cart, 'sunglass-aviator');
    addOne(cart, 'hat-cap');
    const aviator = catalog.sunglasses.find((item) => item.id === 'sunglass-aviator');
    expect(shownPrice(aviator, 'USD')).toBe(aviator!.priceUsd);
    expect(shownPrice(aviator, 'NTD')).toBe(1890);
    const cap = catalog.hats.find((item) => item.id === 'hat-cap')!;
    expect(shownTotal(cart, catalog, 'USD')).toBe(2 * aviator!.priceUsd! + cap.priceUsd!);
    expect(totals(cart, catalog).value).toBe(2 * 1890 + 790);
    expect(cartRecord(cart, catalog)[0]).toMatchObject({ unitPrice: 1890 });
  });
  it('formats prices', () => {
    expect(formatPrice(1890, 'NTD')).toBe('NT$1,890');
    expect(formatPrice(59, 'USD')).toBe('$59');
    expect(formatPrice(1234, 'USD')).toBe('$1,234');
    expect(formatPrice(59.06, 'USD')).toBe('$59.06');
    expect(formatPrice(49.5, 'USD')).toBe('$49.50');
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
