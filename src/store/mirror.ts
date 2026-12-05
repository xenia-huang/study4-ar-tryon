import type { Catalog, CatalogItem } from '../types';
import { paintCatalogItem, productAspect } from './drawItems';
import type { StoreState } from './state';
import { itemById } from './state';

/** One Euro filter. Quiet samples stay steady; a real head turn catches up. */
class OneEuro {
  private ready = false;
  private x = 0;
  private dx = 0;
  private t = 0;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff: number,
  ) {}

  reset(): void {
    this.ready = false;
  }

  filter(value: number, timeMs: number): number {
    if (!this.ready) {
      this.ready = true;
      this.x = value;
      this.dx = 0;
      this.t = timeMs;
      return value;
    }
    const dt = Math.max(0.001, (timeMs - this.t) / 1000);
    this.t = timeMs;
    if (dt > 0.5) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const derivative = (value - this.x) / dt;
    const edx = this.dx + smoothingAlpha(dt, this.dCutoff) * (derivative - this.dx);
    this.dx = edx;
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    this.x += smoothingAlpha(dt, cutoff) * (value - this.x);
    return this.x;
  }
}

function smoothingAlpha(dt: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
  return 1 / (1 + tau / dt);
}

export interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MirrorFrame {
  sim: boolean;
  /** The same element MediaPipe reads. The canvas paints it; CSS keeps the element itself off screen. */
  video: HTMLVideoElement | null;
  landmarks: { x: number; y: number }[] | null;
  matrix: number[] | null;
  hands: { landmarks: { x: number; y: number }[] }[];
  showLandmarks: boolean;
  state: StoreState;
  catalog: Catalog;
  grade: string;
  now: number;
  smoothAlpha: number;
  hideAfterMs: number;
  /** Item id currently pinched off the face, so it is not also drawn as worn. */
  lifting: string | null;
}

export class MirrorView {
  private canvas: HTMLCanvasElement | null = null;
  private euros = new Map<string, OneEuro>();
  private missingSince: number | null = null;
  private hidden = false;
  hitRects: Partial<Record<'sunglasses' | 'hats', HitRect>> = {};

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
  }

  draw(frame: MirrorFrame): { faceVisible: boolean } {
    const canvas = this.canvas;
    if (!canvas) return { faceVisible: false };
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return { faceVisible: false };
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    if (frame.sim) {
      ctx.fillStyle = '#b7aa96';
      ctx.fillRect(0, 0, w, h);
    }
    const painted = paintCamera(ctx, frame.video, w, h);
    canvas.dataset.camera = painted ? 'live' : 'empty';
    if (!painted && !frame.sim) {
      ctx.fillStyle = '#8d8274';
      ctx.fillRect(0, 0, w, h);
    }

    const anchors = frame.landmarks ? readAnchors(frame.landmarks, w, h, frame.matrix) : null;
    if (!anchors) {
      if (this.missingSince == null) this.missingSince = frame.now;
      this.hidden = frame.now - this.missingSince >= frame.hideAfterMs;
      if (this.hidden) this.resetPose();
    } else {
      this.missingSince = null;
      this.hidden = false;
    }
    this.hitRects = {};
    if (anchors && !this.hidden) {
      if (frame.sim) drawSilhouette(ctx, anchors, h);
      this.drawWorn(ctx, frame, anchors, w, h);
    } else if (frame.sim && anchors) {
      drawSilhouette(ctx, anchors, h);
    }
    ctx.restore();
    drawLighting(ctx, frame.grade, w, h);
    this.drawEffects(ctx, frame, w, h);
    if (frame.showLandmarks && frame.landmarks) {
      drawDots(ctx, frame.landmarks, w, h, '#2f9d90');
      for (const hand of frame.hands) drawDots(ctx, hand.landmarks, w, h, '#e08a3c');
    }
    return { faceVisible: !!anchors && !this.hidden };
  }

  private drawWorn(ctx: CanvasRenderingContext2D, frame: MirrorFrame, anchors: Anchors, w: number, h: number): void {
    const t = frame.now;
    const cx = this.euro('x', 1.1, 0.02).filter(anchors.eyeX, t);
    const cy = this.euro('y', 1.1, 0.02).filter(anchors.eyeY, t);
    const roll = this.euro('roll', 1.1, 0.4).filter(anchors.roll, t);
    const yaw = this.euro('yaw', 1.1, 0.3).filter(anchors.yaw, t);
    const faceW = this.euro('face', 1.1, 0.02).filter(anchors.faceWidth, t);
    const forehead = this.euro('forehead', 1.1, 0.02).filter(anchors.foreheadY, t);
    const faceH = this.euro('faceH', 1.1, 0.02).filter(anchors.faceHeight, t);
    const temple = this.euro('temple', 1.1, 0.02).filter(anchors.templeSpan, t);
    const hat = wornItem(frame, 'hats');
    const glasses = wornItem(frame, 'sunglasses');
    const placed = placementFromAnchors({
      ...anchors,
      eyeX: cx,
      eyeY: cy,
      foreheadY: forehead,
      faceHeight: faceH,
      roll,
      yaw,
      faceWidth: faceW,
      templeSpan: temple,
    });
    if (hat && frame.lifting !== hat.id) {
      const color = hat.colors[frame.state.colorIndex[hat.id] ?? 0]?.hex ?? '#333';
      const scale = hat.wearScale ?? 1.2;
      const hatWidth = headWidth(faceW, faceH, yaw) * scale;
      const aspect = productAspect(hat);
      const brim = hat.brim ?? 0.86;
      // Glasses top: the eye line minus about a third of the frame height (frames are ~0.4 temple-span tall).
      const hatY = hatOrigin(forehead, faceH, hatWidth, aspect, brim, cy - temple * 0.22);
      ctx.save();
      ctx.translate(placed.hatX, hatY);
      ctx.rotate(roll);
      paintCatalogItem(ctx, { ...hat, anchor: [0.5, brim] }, color, hatWidth);
      ctx.restore();
      const dh = hatWidth * aspect;
      const top = hatY - brim * dh;
      this.hitRects.hats = displayRect(cx, top + dh / 2, hatWidth, Math.max(dh, hatWidth * 0.45), w, h);
    }
    if (glasses) {
      const color = glasses.colors[frame.state.colorIndex[glasses.id] ?? 0]?.hex ?? '#333';
      ctx.save();
      ctx.translate(placed.glassesX, placed.glassesY);
      ctx.rotate(roll);
      paintCatalogItem(ctx, glasses, color, placed.glassesWidth);
      ctx.restore();
      this.hitRects.sunglasses = displayRect(cx, cy, placed.glassesWidth, placed.glassesWidth * 0.4, w, h);
    }
  }

  private drawEffects(ctx: CanvasRenderingContext2D, frame: MirrorFrame, w: number, h: number): void {
    for (const effect of frame.state.effects) {
      if (effect.name === 'spotlight') {
        const gradient = ctx.createRadialGradient(w * 0.5, h * 0.42, h * 0.16, w * 0.5, h * 0.42, h * 0.78);
        gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        gradient.addColorStop(0.42, 'rgba(0, 0, 0, 0.05)');
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0.82)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
      } else if (effect.name === 'window_display') {
        ctx.save();
        const frameW = Math.max(28, w * 0.045);
        ctx.fillStyle = 'rgba(247, 244, 238, 0.94)';
        ctx.fillRect(0, 0, w, frameW);
        ctx.fillRect(0, h - frameW, w, frameW);
        ctx.fillRect(0, 0, frameW, h);
        ctx.fillRect(w - frameW, 0, frameW, h);
        ctx.strokeStyle = '#2b2622';
        ctx.lineWidth = Math.max(10, frameW * 0.35);
        ctx.strokeRect(frameW * 0.55, frameW * 0.55, w - frameW * 1.1, h - frameW * 1.1);
        const sheen = ctx.createLinearGradient(0, 0, w * 0.7, h);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
        sheen.addColorStop(0.22, 'rgba(255, 255, 255, 0.05)');
        sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, w, h);
        const glow = ctx.createRadialGradient(w * 0.5, h * 0.92, 10, w * 0.5, h * 0.92, h * 0.42);
        glow.addColorStop(0, 'rgba(255, 196, 90, 0.85)');
        glow.addColorStop(0.45, 'rgba(255, 160, 40, 0.28)');
        glow.addColorStop(1, 'rgba(255, 160, 40, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      } else if (effect.name === 'light_show') {
        const colors = ['#ff4d6d', '#ffd166', '#4cc9f0', '#c77dff', '#80ed99'];
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        ctx.save();
        colors.forEach((color, index) => {
          const travel = reduced ? index / colors.length : ((frame.now / 700) + index / colors.length) % 1;
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(-w * 0.2 + travel * w * 1.2, 0);
          ctx.lineTo(-w * 0.05 + travel * w * 1.2, 0);
          ctx.lineTo(w * 0.35 + travel * w * 0.4, h);
          ctx.lineTo(w * 0.15 + travel * w * 0.4, h);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.arc((0.15 + index * 0.18 + travel * 0.2) % 1 * w, (0.2 + ((frame.now / 500 + index) % 1) * 0.6) * h, 18 + index * 4, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
    }
  }

  private euro(name: string, minCutoff: number, beta: number): OneEuro {
    let filter = this.euros.get(name);
    if (!filter) {
      filter = new OneEuro(minCutoff, beta, 1);
      this.euros.set(name, filter);
    }
    return filter;
  }

  private resetPose(): void {
    for (const filter of this.euros.values()) filter.reset();
  }
}

interface Anchors {
  eyeX: number;
  eyeY: number;
  foreheadY: number;
  faceHeight: number;
  roll: number;
  yaw: number;
  faceWidth: number;
  eyeSpan: number;
  /** Distance between the temples. A trimmed front-only frame is drawn at this width. */
  templeSpan: number;
}

/**
 * Y where the hat's band meets the head.
 * The band sits at landmark 10 (the top of the face mesh, about the hairline), so the hat covers the upper
 * forehead the way a real hat does. The crown reaches at least 0.30 face-heights above landmark 10
 * (the top of the skull); a short hat is lifted only as far as that needs.
 */
export function hatOrigin(foreheadY: number, faceHeight: number, hatWidth: number, aspect: number, brim: number, glassesTop?: number): number {
  const height = Math.max(0, faceHeight);
  const band = foreheadY - height * 0.02;
  if (!(aspect > 0) || !(brim > 0) || !(hatWidth > 0)) return foreheadY - height * 0.3;
  let hatY = band;
  const top = hatY - brim * hatWidth * aspect;
  const minTop = foreheadY - height * 0.3;
  if (top > minTop) hatY -= top - minTop;
  // The lowest edge of the hat image (a brim) must stay above the sunglasses.
  if (glassesTop != null) {
    const bottom = hatY + (1 - brim) * hatWidth * aspect;
    if (bottom > glassesTop) hatY -= bottom - glassesTop;
  }
  return hatY;
}

/** True when a decoded webcam frame was copied onto the mirror. */
export function paintCamera(ctx: CanvasRenderingContext2D, video: HTMLVideoElement | null, width: number, height: number): boolean {
  if (!video || video.readyState < 2 || video.videoWidth < 2) return false;
  ctx.drawImage(video, 0, 0, width, height);
  return true;
}

export interface TryOnPlacement {
  glassesX: number;
  glassesY: number;
  glassesWidth: number;
  hatX: number;
  hatY: number;
  hatWidth: number;
}

/** Where the sunglasses and hat sit for a face, in the unmirrored video pixel space the canvas flips. */
export function tryOnPlacement(
  landmarks: { x: number; y: number }[],
  width: number,
  height: number,
  matrix: number[] | null = null,
): TryOnPlacement | null {
  const anchors = readAnchors(landmarks, width, height, matrix);
  return anchors ? placementFromAnchors(anchors) : null;
}

/**
 * Width of this person's head for sizing a hat: the measured face width, widened for a long face
 * (a longer head needs a bigger crown) and corrected for a turned head, which looks narrower on camera.
 */
export function headWidth(faceWidth: number, faceHeight: number, yaw: number): number {
  const frontal = faceWidth / Math.max(0.75, Math.cos(Math.min(0.7, Math.abs(yaw) * 1.5)));
  return Math.max(frontal, faceHeight * 0.78);
}

/** Sunglasses width: the temple span of this face, a little inside the temples like real frames. */
export function glassesWidthFor(templeSpan: number): number {
  return templeSpan * 0.95;
}

function placementFromAnchors(anchors: Anchors): TryOnPlacement {
  const faceW = anchors.faceWidth;
  const hatWidth = headWidth(faceW, anchors.faceHeight, anchors.yaw) * 1.2;
  return {
    glassesX: anchors.eyeX,
    glassesY: anchors.eyeY,
    glassesWidth: glassesWidthFor(anchors.templeSpan),
    hatX: anchors.eyeX + anchors.yaw * faceW * 0.12,
    hatY: hatOrigin(anchors.foreheadY, anchors.faceHeight, hatWidth, 0.8, 0.86),
    hatWidth,
  };
}

/** Fold an angle into (−π/2, π/2) so a swapped eye order cannot flip a product upside down. */
export function uprightRoll(left: { x: number; y: number }, right: { x: number; y: number }): number {
  let roll = Math.atan2(left.y - right.y, left.x - right.x);
  if (roll > Math.PI / 2) roll -= Math.PI;
  else if (roll < -Math.PI / 2) roll += Math.PI;
  return roll;
}

/**
 * Rotation for `ctx.rotate` while the mirror transform `scale(-1, 1)` is active.
 * `left` and `right` are the outer eye corners in video pixels (landmarks 33 and 263).
 * The angle is the eye line as seen on the mirror, with the reflection undone so a
 * level PNG stays parallel to those corners. There is no added offset.
 * Positive means the viewer's right side of the frame sits lower.
 */
export function mirroredEyeRoll(
  left: { x: number; y: number },
  right: { x: number; y: number },
  width: number,
): number {
  const a = { x: width - left.x, y: left.y };
  const b = { x: width - right.x, y: right.y };
  const [screenLeft, screenRight] = a.x <= b.x ? [a, b] : [b, a];
  const screen = Math.atan2(screenRight.y - screenLeft.y, screenRight.x - screenLeft.x);
  let roll = -screen;
  if (roll > Math.PI / 2) roll -= Math.PI;
  else if (roll < -Math.PI / 2) roll += Math.PI;
  return roll;
}

/** Roll used to seat products, or null when the landmark set is too short. */
export function faceRoll(landmarks: { x: number; y: number }[], width: number, height: number): number | null {
  return readAnchors(landmarks, width, height, null)?.roll ?? null;
}

function readAnchors(
  landmarks: { x: number; y: number }[],
  w: number,
  h: number,
  matrix: number[] | null,
): Anchors | null {
  if (landmarks.length < 455) return null;
  const px = (index: number) => ({ x: landmarks[index].x * w, y: landmarks[index].y * h });
  const left = px(33);
  const right = px(263);
  const nose = px(1);
  const forehead = px(10);
  const chin = px(152);
  const cheekL = px(234);
  const cheekR = px(454);
  const eyeX = (left.x + right.x) / 2;
  const eyeY = (left.y + right.y) / 2;
  const roll = mirroredEyeRoll(left, right, w);
  const faceWidth = Math.hypot(cheekL.x - cheekR.x, cheekL.y - cheekR.y);
  const eyeSpan = Math.hypot(left.x - right.x, left.y - right.y);
  const templeL = px(127);
  const templeR = px(356);
  const temple = Math.hypot(templeL.x - templeR.x, templeL.y - templeR.y);
  const templeSpan = temple > eyeSpan * 0.9 ? temple : faceWidth;
  const faceHeight = Math.max(faceWidth * 0.2, chin.y - forehead.y);
  const geometricYaw = faceWidth > 1 ? (nose.x - eyeX) / faceWidth : 0;
  let yaw = geometricYaw;
  if (matrix && matrix.length >= 16) {
    const matrixYaw = Math.atan2(matrix[8], matrix[10]);
    if (Number.isFinite(matrixYaw) && Math.abs(matrixYaw) < 1.4) yaw = matrixYaw;
  }
  return { eyeX, eyeY, foreheadY: forehead.y, faceHeight, roll, yaw, faceWidth, eyeSpan, templeSpan };
}

function wornItem(frame: MirrorFrame, rail: 'sunglasses' | 'hats'): CatalogItem | undefined {
  return itemById(frame.catalog, frame.state.worn[rail]);
}

function drawSilhouette(ctx: CanvasRenderingContext2D, anchors: Anchors, h: number): void {
  ctx.fillStyle = '#5d6670';
  ctx.beginPath();
  ctx.ellipse(anchors.eyeX, h * 0.96, anchors.faceWidth * 1.15, h * 0.34, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#d2b48c';
  ctx.beginPath();
  ctx.ellipse(anchors.eyeX, (anchors.foreheadY + anchors.eyeY) / 2 + anchors.faceWidth * 0.05, anchors.faceWidth * 0.42, anchors.faceWidth * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Video-space pixel rect → mirrored normalized rect for hit tests. */
function displayRect(cx: number, cy: number, width: number, height: number, w: number, h: number): HitRect {
  const videoX = (cx - width / 2) / w;
  const videoW = width / w;
  return {
    x: 1 - videoX - videoW,
    y: (cy - height / 2) / h,
    w: videoW,
    h: height / h,
  };
}

function drawDots(ctx: CanvasRenderingContext2D, points: { x: number; y: number }[], w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  for (const point of points) {
    ctx.beginPath();
    ctx.arc((1 - point.x) * w, point.y * h, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Room light over the whole mirror: a tint across the picture plus a stronger glow of the same color
 * at the edges, so a lighting change is obvious at a glance. `grade` is an rgba() string from session.json.
 */
export function drawLighting(ctx: CanvasRenderingContext2D, grade: string, w: number, h: number): void {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/.exec(grade || '');
  if (!match) return;
  const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const alpha = match[4] == null ? 1 : Number(match[4]);
  if (!(alpha > 0.01)) return;
  ctx.save();
  // Light wash over the middle keeps product colors readable; the edges carry most of the color.
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.5})`;
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.28, w / 2, h * 0.45, Math.max(w, h) * 0.75);
  glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
  glow.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${alpha * 0.9})`);
  glow.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${Math.min(0.9, alpha * 2.4)})`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
