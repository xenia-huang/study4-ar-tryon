/** Pinch point in stage space. Video x is mirrored so the hand matches the selfie view, including shelves beside the video. */
export function mirroredPinch(landmarks: { x: number; y: number }[]): { x: number; y: number; dist: number } | null {
  const thumb = landmarks[4];
  const index = landmarks[8];
  if (!thumb || !index) return null;
  return {
    x: 1 - (thumb.x + index.x) / 2,
    y: (thumb.y + index.y) / 2,
    dist: Math.hypot(thumb.x - index.x, thumb.y - index.y),
  };
}

export interface ShelfRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Generous shelf hit. pad is added on every side, in the same 0–1 space as the rects. */
export function hitShelf(x: number, y: number, rects: ShelfRect[], pad: number): string | null {
  let best: { id: string; d: number } | null = null;
  for (const rect of rects) {
    const inside = x >= rect.x - pad && x <= rect.x + rect.w + pad && y >= rect.y - pad && y <= rect.y + rect.h + pad;
    if (!inside) continue;
    const d = Math.hypot(x - (rect.x + rect.w / 2), y - (rect.y + rect.h / 2));
    if (!best || d < best.d) best = { id: rect.id, d };
  }
  return best?.id ?? null;
}

export interface FaceZone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where a release counts as wearing. x is mirrored. A missing face still accepts the middle of the stage. */
export function faceReleaseZone(landmarks: { x: number; y: number }[] | null): FaceZone {
  if (!landmarks || landmarks.length < 455 || !landmarks[10] || !landmarks[152] || !landmarks[234] || !landmarks[454]) {
    return { x0: 0.32, y0: 0.16, x1: 0.68, y1: 0.74 };
  }
  const xs = [landmarks[10], landmarks[152], landmarks[234], landmarks[454]].map((point) => 1 - point.x);
  const ys = [landmarks[10], landmarks[152], landmarks[234], landmarks[454]].map((point) => point.y);
  const padX = 0.14;
  const padY = 0.1;
  return {
    x0: Math.min(...xs) - padX,
    x1: Math.max(...xs) + padX,
    y0: Math.min(...ys) - padY,
    y1: Math.max(...ys) + padY,
  };
}

export function overFace(x: number, y: number, zone: FaceZone): boolean {
  return x >= zone.x0 && x <= zone.x1 && y >= zone.y0 && y <= zone.y1;
}

export type CarryEvent = 'grab' | 'drop' | 'wear' | 'remove';

export function stepCarry(args: {
  carrying: string | null;
  /** True when the carried item was pinched off the face. */
  fromWorn?: boolean;
  point: { x: number; y: number; dist: number } | null;
  hit: string | null;
  /** Worn item under the pinch, if any. */
  wornHit?: string | null;
  onFace: boolean;
  closeDist: number;
  openDist: number;
}): { carrying: string | null; fromWorn: boolean; event: CarryEvent | null; itemId: string | null } {
  const fromWorn = !!args.fromWorn;
  if (!args.point) {
    if (!args.carrying) return { carrying: null, fromWorn: false, event: null, itemId: null };
    if (fromWorn) return { carrying: null, fromWorn: false, event: 'remove', itemId: args.carrying };
    return { carrying: null, fromWorn: false, event: 'drop', itemId: args.carrying };
  }
  const closed = args.point.dist < args.closeDist;
  const open = args.point.dist > args.openDist;
  if (args.carrying) {
    if (!open) return { carrying: args.carrying, fromWorn, event: null, itemId: args.carrying };
    if (fromWorn) {
      if (args.onFace && !args.hit) return { carrying: null, fromWorn: false, event: null, itemId: args.carrying };
      return { carrying: null, fromWorn: false, event: 'remove', itemId: args.carrying };
    }
    return args.onFace
      ? { carrying: null, fromWorn: false, event: 'wear', itemId: args.carrying }
      : { carrying: null, fromWorn: false, event: 'drop', itemId: args.carrying };
  }
  if (closed && args.wornHit) return { carrying: args.wornHit, fromWorn: true, event: 'grab', itemId: args.wornHit };
  if (closed && args.hit) return { carrying: args.hit, fromWorn: false, event: 'grab', itemId: args.hit };
  return { carrying: null, fromWorn: false, event: null, itemId: null };
}
