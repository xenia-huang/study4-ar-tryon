import { biInline } from '../i18n';
import type { ActionIntent, Catalog, CatalogItem, Rail, SessionConfig } from '../types';

export interface VisualEffect {
  name: 'spotlight' | 'window_display' | 'light_show';
  x: number;
  y: number;
  startedAt: number;
  durationMs: number;
}

export interface FloatLabel {
  text: string;
  x: number;
  y: number;
  until: number;
}

export interface StoreState {
  focus: Rail;
  index: Record<Rail, number>;
  worn: Record<Rail, string | null>;
  activeItemId: string | null;
  colorIndex: Record<string, number>;
  lightingIndex: number;
  hint: string | null;
  hintUntil: number;
  effects: VisualEffect[];
  stageToken: number;
  labels: FloatLabel[];
}

export function createStoreState(): StoreState {
  return {
    focus: 'hats',
    index: { sunglasses: 0, hats: 0 },
    worn: { sunglasses: null, hats: null },
    activeItemId: null,
    colorIndex: {},
    lightingIndex: 0,
    hint: null,
    hintUntil: 0,
    effects: [],
    stageToken: 0,
    labels: [],
  };
}

export function allItems(catalog: Catalog): CatalogItem[] {
  return [...catalog.sunglasses, ...catalog.hats];
}

export function itemById(catalog: Catalog, id: string | null | undefined): CatalogItem | undefined {
  if (!id) return undefined;
  return allItems(catalog).find((item) => item.id === id);
}

export function railOf(catalog: Catalog, id: string): Rail | null {
  if (catalog.sunglasses.some((item) => item.id === id)) return 'sunglasses';
  if (catalog.hats.some((item) => item.id === id)) return 'hats';
  return null;
}

export function selectedId(state: StoreState, catalog: Catalog, rail: Rail = state.focus): string {
  const items = catalog[rail];
  return items[state.index[rail] % items.length].id;
}

export function browseIntent(state: StoreState, catalog: Catalog, rail: Rail, direction: 'next' | 'prev'): ActionIntent {
  const items = catalog[rail];
  const fromIndex = state.index[rail] % items.length;
  const delta = direction === 'next' ? 1 : -1;
  const toIndex = (fromIndex + delta + items.length) % items.length;
  return {
    action: 'browse',
    rail,
    direction,
    from: items[fromIndex].id,
    to: items[toIndex].id,
  };
}

/** Put this item in its slot, replacing whatever sunglasses or hat was already there. */
export function wearSlot(state: StoreState, catalog: Catalog, itemId: string): boolean {
  const item = itemById(catalog, itemId);
  if (!item) return false;
  state.worn[item.category] = item.id;
  state.activeItemId = item.id;
  state.focus = item.category;
  const index = catalog[item.category].findIndex((entry) => entry.id === item.id);
  if (index >= 0) state.index[item.category] = index;
  return true;
}

export function pinchIntent(state: StoreState, catalog: Catalog, itemId: string): ActionIntent {
  const item = itemById(catalog, itemId);
  if (!item) return { action: 'tryon', itemId, noop: true };
  const worn = state.worn[item.category];
  if (worn === item.id) {
    return { action: 'remove', itemId: item.id, from: item.id, to: '' };
  }
  return { action: 'tryon', itemId: item.id, rail: item.category, from: worn ?? '', to: item.id };
}

export function setColorIntent(state: StoreState, catalog: Catalog, itemId: string, index: number): ActionIntent {
  const item = itemById(catalog, itemId);
  if (!item || index < 0 || index >= item.colors.length) return { action: 'color', noop: true };
  const fromIndex = state.colorIndex[item.id] ?? 0;
  if (fromIndex === index) return { action: 'color', itemId: item.id, noop: true };
  return {
    action: 'color',
    itemId: item.id,
    from: item.colors[fromIndex].id,
    to: item.colors[index].id,
    colorIndex: index,
  };
}

export function colorIntent(state: StoreState, catalog: Catalog): ActionIntent {
  const item = itemById(catalog, state.activeItemId) ?? wornItems(state, catalog)[0];
  if (!item) return { action: 'color', noop: true };
  const fromIndex = state.colorIndex[item.id] ?? 0;
  const toIndex = (fromIndex + 1) % item.colors.length;
  return {
    action: 'color',
    itemId: item.id,
    from: item.colors[fromIndex].id,
    to: item.colors[toIndex].id,
    colorIndex: toIndex,
  };
}

/** Next color of the item worn on one rail (left hand: sunglasses, right hand: hats). */
export function colorIntentForRail(state: StoreState, catalog: Catalog, rail: 'sunglasses' | 'hats'): ActionIntent {
  const item = itemById(catalog, state.worn[rail]);
  if (!item) return { action: 'color', noop: true };
  const fromIndex = state.colorIndex[item.id] ?? 0;
  const toIndex = (fromIndex + 1) % item.colors.length;
  return { action: 'color', itemId: item.id, from: item.colors[fromIndex].id, to: item.colors[toIndex].id, colorIndex: toIndex };
}

export function lightingIntent(state: StoreState, session: SessionConfig): ActionIntent {
  const lights = session.lighting;
  const from = lights[state.lightingIndex % lights.length];
  const toIndex = (state.lightingIndex + 1) % lights.length;
  const to = lights[toIndex];
  return { action: 'lighting', from: from.label, to: to.label, lightingIndex: toIndex };
}

export function effectIntent(name: 'spotlight' | 'window_display' | 'light_show'): ActionIntent {
  return { action: 'effect', effect: name, from: name, to: name };
}

export function wornItems(state: StoreState, catalog: Catalog): CatalogItem[] {
  return [state.worn.sunglasses, state.worn.hats].map((id) => itemById(catalog, id)).filter((item): item is CatalogItem => !!item);
}

export function anyWorn(state: StoreState): boolean {
  return !!(state.worn.sunglasses || state.worn.hats);
}

export function applyIntent(state: StoreState, intent: ActionIntent, catalog: Catalog): void {
  if (intent.noop) return;
  if (intent.action === 'browse' && intent.rail && intent.to) {
    const items = catalog[intent.rail];
    const index = items.findIndex((item) => item.id === intent.to);
    if (index >= 0) state.index[intent.rail] = index;
    state.focus = intent.rail;
    return;
  }
  if (intent.action === 'tryon' && intent.itemId) {
    const item = itemById(catalog, intent.itemId);
    if (!item) return;
    state.worn[item.category] = item.id;
    state.activeItemId = item.id;
    state.focus = item.category;
    const index = catalog[item.category].findIndex((entry) => entry.id === item.id);
    if (index >= 0) state.index[item.category] = index;
    return;
  }
  if (intent.action === 'remove' && intent.itemId) {
    const item = itemById(catalog, intent.itemId);
    if (!item) return;
    if (state.worn[item.category] === item.id) state.worn[item.category] = null;
    if (state.activeItemId === item.id) {
      state.activeItemId = state.worn.sunglasses ?? state.worn.hats;
    }
    return;
  }
  if (intent.action === 'color' && intent.itemId && intent.colorIndex != null) {
    state.colorIndex[intent.itemId] = intent.colorIndex;
    state.activeItemId = intent.itemId;
    return;
  }
  if (intent.action === 'lighting' && intent.lightingIndex != null) {
    state.lightingIndex = intent.lightingIndex;
  }
}

export function lookText(state: StoreState, catalog: Catalog, empty: string): string {
  const parts = wornItems(state, catalog).map((item) => {
    const color = item.colors[state.colorIndex[item.id] ?? 0];
    return `${biInline(item.name)} · ${biInline(color?.label ?? '')}`;
  });
  return parts.length ? parts.join('  ·  ') : empty;
}
