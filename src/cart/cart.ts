import type { Catalog, CatalogItem } from '../types';

/** One cart line: a product in one color, with a quantity. */
export interface CartLine {
  itemId: string;
  colorIndex: number;
  qty: number;
}

export interface CartState {
  lines: CartLine[];
  /** Color picked on each product card (index into item.colors). */
  cardColor: Record<string, number>;
}

export const MAX_QTY_PER_LINE = 9;

export function freshCart(): CartState {
  return { lines: [], cardColor: {} };
}

export function priceOf(item: CatalogItem | undefined): number {
  return item?.price ?? 0;
}

/** Currency on the cart page: US dollars on the English-only sites, NT$ on the bilingual site. */
export type Currency = 'NTD' | 'USD';

/** Unit price the participant sees. The Sheet's buyval uses the shown prices; cart lines keep NT$ (priceOf). */
export function shownPrice(item: CatalogItem | undefined, currency: Currency): number {
  return currency === 'USD' ? item?.priceUsd ?? 0 : priceOf(item);
}

/** Cart total the participant sees, from the shown unit prices. */
export function shownTotal(cart: CartState, catalog: Catalog, currency: Currency): number {
  const items = [...catalog.sunglasses, ...catalog.hats];
  let value = 0;
  for (const line of cart.lines) value += line.qty * shownPrice(items.find((item) => item.id === line.itemId), currency);
  return Math.round(value * 100) / 100;
}

/** e.g. NT$1,890 or $59 (cents only when the price has them, e.g. $59.06). */
export function formatPrice(value: number, currency: Currency): string {
  if (currency === 'USD') {
    const cents = Math.round(value * 100) % 100 !== 0;
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
  }
  return `NT$${Math.round(value).toLocaleString('en-US')}`;
}

/** Adds one unit of the item in the card's current color. Returns the line after the change. */
export function addOne(cart: CartState, itemId: string, colorIndex = cart.cardColor[itemId] ?? 0): CartLine {
  let line = cart.lines.find((entry) => entry.itemId === itemId && entry.colorIndex === colorIndex);
  if (!line) {
    line = { itemId, colorIndex, qty: 0 };
    cart.lines.push(line);
  }
  line.qty = Math.min(MAX_QTY_PER_LINE, line.qty + 1);
  return line;
}

/** Changes a line's quantity by +1 or -1; a line at 0 is removed. Returns the new quantity. */
export function stepQty(cart: CartState, index: number, delta: 1 | -1): number {
  const line = cart.lines[index];
  if (!line) return 0;
  line.qty = Math.max(0, Math.min(MAX_QTY_PER_LINE, line.qty + delta));
  if (line.qty === 0) cart.lines.splice(index, 1);
  return line.qty;
}

export interface CartTotals {
  units: number;
  lines: number;
  distinctProducts: number;
  value: number;
  sunglassesUnits: number;
  hatsUnits: number;
}

export function totals(cart: CartState, catalog: Catalog): CartTotals {
  const items = [...catalog.sunglasses, ...catalog.hats];
  const find = (id: string) => items.find((item) => item.id === id);
  let units = 0;
  let value = 0;
  let sunglassesUnits = 0;
  let hatsUnits = 0;
  for (const line of cart.lines) {
    const item = find(line.itemId);
    units += line.qty;
    value += line.qty * priceOf(item);
    if (item?.category === 'sunglasses') sunglassesUnits += line.qty;
    if (item?.category === 'hats') hatsUnits += line.qty;
  }
  return {
    units,
    lines: cart.lines.length,
    distinctProducts: new Set(cart.lines.map((line) => line.itemId)).size,
    value: Math.round(value * 100) / 100,
    sunglassesUnits,
    hatsUnits,
  };
}

/** Lines as plain records for the log: item id, name, color id and label, quantity, unit price. */
export function cartRecord(cart: CartState, catalog: Catalog): Array<Record<string, string | number>> {
  const items = [...catalog.sunglasses, ...catalog.hats];
  return cart.lines.map((line) => {
    const item = items.find((entry) => entry.id === line.itemId);
    const color = item?.colors[line.colorIndex];
    return {
      itemId: line.itemId,
      itemName: item?.name ?? line.itemId,
      category: item?.category ?? '',
      colorId: color?.id ?? '',
      color: color?.label ?? '',
      qty: line.qty,
      unitPrice: priceOf(item),
    };
  });
}
