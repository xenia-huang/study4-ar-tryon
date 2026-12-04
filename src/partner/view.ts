import type { Catalog, PoseName } from '../types';
import { paintCatalogItem } from '../store/drawItems';
import { itemById, type StoreState } from '../store/state';

export function drawPartnerFeed(
  canvas: HTMLCanvasElement,
  args: { now: number; pose: PoseName; state: StoreState; catalog: Catalog; emoji: string; overlay?: boolean },
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  if (args.overlay) {
    // Live partner: their video already shows their try-on (products on their own tracked face).
    ctx.clearRect(0, 0, w, h);
    if (args.emoji) {
      ctx.font = '48px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(args.emoji, w - 16, 56);
    }
    return;
  }
  const bob = Math.sin(args.now / 480) * 4;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#d7c7b2';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#efe4d4';
  ctx.fillRect(28, 22, 86, 110);
  ctx.strokeStyle = '#c9b79a';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 22, 86, 110);

  const hx = w / 2;
  const hy = h * 0.46 + bob;
  ctx.fillStyle = '#3c4d66';
  ctx.beginPath();
  ctx.ellipse(hx, h * 0.92 + bob, w * 0.38, h * 0.26, 0, Math.PI, 0);
  ctx.fill();
  drawArm(ctx, hx - 70, h * 0.7 + bob, armAngle(args.pose, 'left', args.now));
  drawArm(ctx, hx + 70, h * 0.7 + bob, armAngle(args.pose, 'right', args.now));
  ctx.fillStyle = '#e4b48f';
  ctx.fillRect(hx - 16, hy + 52, 32, 36);
  ctx.beginPath();
  ctx.ellipse(hx, hy, 62, 74, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3b2a22';
  ctx.beginPath();
  ctx.ellipse(hx, hy - 30, 64, 48, 0, Math.PI, 0);
  ctx.fill();
  const blink = Math.sin(args.now / 900) > 0.92;
  ctx.fillStyle = '#2b241e';
  ctx.beginPath();
  if (blink) {
    ctx.moveTo(hx - 24, hy - 4);
    ctx.lineTo(hx - 12, hy - 4);
    ctx.moveTo(hx + 12, hy - 4);
    ctx.lineTo(hx + 24, hy - 4);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#2b241e';
    ctx.stroke();
  } else {
    ctx.ellipse(hx - 18, hy - 4, 4, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(hx + 18, hy - 4, 4, 5, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.strokeStyle = '#8d5b48';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(hx, hy + 16, 14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  drawWorn(ctx, args, hx, hy, 168);
  if (args.emoji) {
    ctx.font = '48px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(args.emoji, w - 16, 56);
  }
}

function drawWorn(ctx: CanvasRenderingContext2D, args: { state: StoreState; catalog: Catalog }, x: number, y: number, hatSize: number): void {
  const glasses = itemById(args.catalog, args.state.worn.sunglasses);
  const hat = itemById(args.catalog, args.state.worn.hats);
  if (glasses) {
    const color = glasses.colors[args.state.colorIndex[glasses.id] ?? 0]?.hex ?? '#333';
    ctx.save();
    ctx.translate(x, y - 2);
    paintCatalogItem(ctx, glasses, color, Math.round(hatSize * 0.78));
    ctx.restore();
  }
  if (hat) {
    const color = hat.colors[args.state.colorIndex[hat.id] ?? 0]?.hex ?? '#333';
    const brim = hat.brim ?? 0.9;
    ctx.save();
    ctx.translate(x, y - Math.round(hatSize * 0.4));
    paintCatalogItem(ctx, { ...hat, anchor: [0.5, brim] }, color, hatSize);
    ctx.restore();
  }
}

function armAngle(pose: PoseName, side: 'left' | 'right', now: number): number {
  const idle = Math.sin(now / 700) * 0.08;
  if (pose === 'both_up') return side === 'left' ? -2.4 : -2.4;
  if (pose === 'one_up' || pose === 'wave') return side === 'right' ? -2.5 : 0.7 + idle;
  if (pose === 'swipe') return side === 'left' ? -1.3 : 0.5;
  if (pose === 'pinch') return side === 'left' ? -0.6 : -0.9;
  return (side === 'left' ? 0.85 : 0.85) + idle;
}

function drawArm(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = '#e4b48f';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 78);
  ctx.stroke();
  ctx.restore();
}
