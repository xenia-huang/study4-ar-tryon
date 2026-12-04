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

export function paintCatalogItem(ctx: CanvasRenderingContext2D, item: CatalogItem, hex: string, size: number): void {
  if (item.asset && !item.asset.toLowerCase().endsWith('.glb')) {
    const img = imageFor(item.asset);
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -size / 2, -size * 0.38, size, size * 0.7);
      return;
    }
  }
  paintItem(ctx, item.id, hex, size);
}

function imageFor(path: string): HTMLImageElement {
  const src = path.startsWith('http') || path.startsWith('data:') ? path : assetUrl(path);
  const cached = images.get(src);
  if (cached) return cached;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  images.set(src, img);
  return img;
}

function paintGlass(ctx: CanvasRenderingContext2D, id: string, hex: string): void {
  ctx.lineWidth = 4;
  ctx.strokeStyle = hex;
  ctx.fillStyle = mix(hex, 0.42);
  if (id.endsWith('wayfarer')) {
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
  if (id.endsWith('oversized')) {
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
