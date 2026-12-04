import type { CatalogItem } from '../types';
import { assetUrl } from '../util';

const images = new Map<string, HTMLImageElement>();

function mix(hex: string, towardBlack: number): string {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const channel = (index: number) => Math.round(parseInt(full.slice(index, index + 2), 16) * (1 - towardBlack));
  return `rgb(${channel(0)}, ${channel(2)}, ${channel(4)})`;
}

export function paintItem(ctx: CanvasRenderingContext2D, id: string, hex: string, size: number): void {
  ctx.save();
  ctx.scale(size / 120, size / 120);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (id.startsWith('sunglass')) paintGlass(ctx, id, hex);
  else paintHat(ctx, id, hex);
  ctx.restore();
}

const tintCache = new Map<string, HTMLCanvasElement>();

export function paintCatalogItem(ctx: CanvasRenderingContext2D, item: CatalogItem, hex: string, size: number): void {
  if (item.asset && !item.asset.toLowerCase().endsWith('.glb')) {
    const img = imageFor(item.asset);
    if (img.complete && img.naturalWidth > 0) {
      drawProduct(ctx, img, item, hex, size);
      return;
    }
  }
  paintItem(ctx, item.id, hex, size);
}

/** Rail thumbnail: product art scaled to fit a w×h box, centered on the origin. */
export function paintCatalogIcon(ctx: CanvasRenderingContext2D, item: CatalogItem, hex: string, w: number, h: number): void {
  if (item.asset && !item.asset.toLowerCase().endsWith('.glb')) {
    const img = imageFor(item.asset);
    if (img.complete && img.naturalWidth > 0) {
      const source = sourceForColor(img, item, hex);
      const scale = Math.min(w / source.width, h / source.height);
      const dw = source.width * scale;
      const dh = source.height * scale;
      ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh);
      return;
    }
  }
  paintItem(ctx, item.id, hex, w);
}

function drawProduct(ctx: CanvasRenderingContext2D, img: HTMLImageElement, item: CatalogItem, hex: string, size: number): void {
  const source = sourceForColor(img, item, hex);
  const aspect = source.height / source.width;
  const dw = size;
  const dh = size * aspect;
  const [ax, ay] = item.anchor ?? [0.5, item.category === 'hats' ? 0.72 : 0.5];
  ctx.drawImage(source, -ax * dw, -ay * dh, dw, dh);
}

function sourceForColor(img: HTMLImageElement, item: CatalogItem, hex: string): HTMLImageElement | HTMLCanvasElement {
  const photographed = (item.assetColor ?? '').toLowerCase();
  if (!photographed || photographed === hex.toLowerCase()) return img;
  const color = item.colors.find((entry) => entry.hex.toLowerCase() === hex.toLowerCase());
  const lens = (item.category === 'sunglasses' ? color?.lens : undefined) ?? hex;
  const key = `${img.src}|${hex}|${lens}|${item.category}`;
  const cached = tintCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return img;
  context.drawImage(img, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  if (item.category === 'sunglasses') tintGlasses(image, hex, lens);
  else tintFabric(image, hex);
  context.putImageData(image, 0, 0);
  tintCache.set(key, canvas);
  return canvas;
}

/** Recolor every opaque pixel, including dark fabric, while keeping the shading. */
function tintFabric(image: ImageData, hex: string): void {
  const [tr, tg, tb] = hexRgb(hex);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    const luma = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    writeTint(data, i, tr, tg, tb, 0.42 + luma * 0.9, 0.12);
  }
}

/**
 * Sunglasses variants have a frame color and a lens tint.
 * Pixels near the silhouette are the frame. Interior pixels are the lenses.
 * Dark plastic is included, so a black frame does not stay black except on the photographed swatch.
 */
function tintGlasses(image: ImageData, frameHex: string, lensHex: string): void {
  const { width, height, data } = image;
  const dist = distanceToClear(data, width, height);
  const edge = Math.max(8, width * 0.045);
  const [fr, fg, fb] = hexRgb(frameHex);
  const [lr, lg, lb] = hexRgb(lensHex);
  for (let p = 0, i = 0; p < width * height; p += 1, i += 4) {
    if (data[i + 3] < 8) continue;
    const luma = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    let lensWeight = Math.min(1, dist[p] / edge);
    lensWeight *= lensWeight;
    if (luma > 0.72) lensWeight *= Math.max(0, (0.95 - luma) / 0.23);
    const tr = fr * (1 - lensWeight) + lr * lensWeight;
    const tg = fg * (1 - lensWeight) + lg * lensWeight;
    const tb = fb * (1 - lensWeight) + lb * lensWeight;
    const shade = (lensWeight > 0.45 ? 0.72 : 0.58) + luma * 0.7;
    writeTint(data, i, tr, tg, tb, shade, 0.1);
  }
}

function writeTint(data: Uint8ClampedArray, i: number, tr: number, tg: number, tb: number, shade: number, keep: number): void {
  data[i] = Math.min(255, Math.round(tr * shade * (1 - keep) + data[i] * keep));
  data[i + 1] = Math.min(255, Math.round(tg * shade * (1 - keep) + data[i + 1] * keep));
  data[i + 2] = Math.min(255, Math.round(tb * shade * (1 - keep) + data[i + 2] * keep));
}

/** How many pixels of opaque material sit between this pixel and the cutout edge. */
function distanceToClear(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const dist = new Float32Array(width * height);
  dist.fill(1e6);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (data[p * 4 + 3] < 20) dist[p] = 0;
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (x > 0) dist[p] = Math.min(dist[p], dist[p - 1] + 1);
      if (y > 0) dist[p] = Math.min(dist[p], dist[p - width] + 1);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const p = y * width + x;
      if (x + 1 < width) dist[p] = Math.min(dist[p], dist[p + 1] + 1);
      if (y + 1 < height) dist[p] = Math.min(dist[p], dist[p + width] + 1);
    }
  }
  return dist;
}

function hexRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** Height divided by width once the cutout has loaded, otherwise a typical hat or glasses ratio. */
export function productAspect(item: CatalogItem): number {
  if (item.asset && !item.asset.toLowerCase().endsWith('.glb')) {
    const img = imageFor(item.asset);
    if (img.complete && img.naturalWidth > 0) return img.naturalHeight / img.naturalWidth;
  }
  return item.category === 'hats' ? 0.8 : 0.4;
}

function imageFor(path: string): HTMLImageElement {
  const src = path.startsWith('http') || path.startsWith('data:') ? path : assetUrl(path);
  const cached = images.get(src);
  if (cached) return cached;
  const img = new Image();
  img.decoding = 'async';
  img.addEventListener('load', () => window.dispatchEvent(new Event('study4-product-load')), { once: true });
  img.src = src;
  images.set(src, img);
  return img;
}

function paintGlass(ctx: CanvasRenderingContext2D, id: string, hex: string): void {
  ctx.lineWidth = 4;
  ctx.strokeStyle = hex;
  ctx.fillStyle = mix(hex, 0.42);
  if (id.endsWith('wayfarer') || id.endsWith('rectangle')) {
    roundRect(ctx, -50, -18, 40, 32, 5);
    roundRect(ctx, 10, -18, 40, 32, 5);
    bridge(ctx);
    return;
  }
  if (id.endsWith('round')) {
    circle(ctx, -26, 0, 18);
    circle(ctx, 26, 0, 18);
    bridge(ctx);
    return;
  }
  if (id.endsWith('cateye')) {
    cat(ctx, -28, 0, 1);
    cat(ctx, 28, 0, -1);
    bridge(ctx);
    return;
  }
  if (id.endsWith('sport')) {
    ctx.beginPath();
    ctx.moveTo(-52, -8);
    ctx.quadraticCurveTo(0, -28, 52, -8);
    ctx.quadraticCurveTo(0, 22, -52, -8);
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (id.endsWith('oversized') || id.endsWith('square')) {
    roundRect(ctx, -50, -22, 40, 40, 8);
    roundRect(ctx, 10, -22, 40, 40, 8);
    bridge(ctx);
    return;
  }
  ctx.beginPath();
  ctx.ellipse(-26, 2, 20, 15, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(26, 2, 20, 15, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  bridge(ctx);
}

function paintHat(ctx: CanvasRenderingContext2D, id: string, hex: string): void {
  ctx.fillStyle = hex;
  ctx.strokeStyle = mix(hex, 0.35);
  ctx.lineWidth = 3;
  if (id.endsWith('fedora')) {
    ellipse(ctx, 0, 12, 58, 14);
    ctx.beginPath();
    ctx.moveTo(-22, 4);
    ctx.quadraticCurveTo(-24, -36, -4, -30);
    ctx.quadraticCurveTo(0, -18, 4, -30);
    ctx.quadraticCurveTo(24, -36, 22, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (id.endsWith('beanie')) {
    ctx.beginPath();
    ctx.moveTo(-28, 16);
    ctx.quadraticCurveTo(-32, -36, 0, -40);
    ctx.quadraticCurveTo(32, -36, 28, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = mix(hex, 0.25);
    for (const y of [-20, -6, 8]) strokeLine(ctx, -26, y, 26, y);
    return;
  }
  if (id.endsWith('bucket')) {
    ellipse(ctx, 0, 14, 60, 16);
    ctx.beginPath();
    ctx.arc(0, 2, 24, Math.PI, 0);
    ctx.lineTo(24, 14);
    ctx.lineTo(-24, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (id.endsWith('western')) {
    ellipse(ctx, 0, 14, 58, 12);
    ctx.beginPath();
    ctx.moveTo(-20, 8);
    ctx.lineTo(-16, -34);
    ctx.quadraticCurveTo(0, -18, 16, -34);
    ctx.lineTo(20, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (id.endsWith('beret')) {
    ctx.beginPath();
    ctx.ellipse(8, 0, 46, 22, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-2, 4, 16, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = mix(hex, 0.2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.arc(0, -2, 24, Math.PI, 0);
  ctx.lineTo(22, 8);
  ctx.lineTo(-22, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ellipse(ctx, 0, 12, 40, 9);
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function bridge(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-10, -2);
  ctx.quadraticCurveTo(0, 6, 10, -2);
  ctx.stroke();
}

function strokeLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function cat(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number): void {
  ctx.beginPath();
  ctx.moveTo(x - 18 * dir, y + 10);
  ctx.quadraticCurveTo(x - 20 * dir, y - 16, x, y - 8);
  ctx.quadraticCurveTo(x + 22 * dir, y - 28, x + 20 * dir, y + 8);
  ctx.quadraticCurveTo(x, y + 18, x - 18 * dir, y + 10);
  ctx.fill();
  ctx.stroke();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
}
