import type { StatusEffect, Terrain, TroopType } from '@bawang-dalu/core-sim';

type Brush = CanvasRenderingContext2D;
const ground: Record<Terrain, readonly [string, string, string]> = {
  plain: ['#233d37', '#5b8063', '#9a9861'], water: ['#173b50', '#418594', '#81bec1'], mountain: ['#413947', '#84747d', '#b3a39f'],
  forest: ['#163c2b', '#2d714b', '#72ad6c'], wall: ['#353b42', '#68727a', '#b9c0c2'], gate: ['#58402e', '#9c7443', '#e3bd71'], camp: ['#403747', '#795f87', '#c29bd1'],
};

export function paintTerrain(ctx: Brush, terrain: Terrain, x: number, y: number, w: number, h: number) {
  ctx.save(); ctx.translate(x, y); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  const [base, mid, light] = ground[terrain];
  const tint = ctx.createLinearGradient(0, 0, w, h);
  tint.addColorStop(0, mid); tint.addColorStop(1, base);
  ctx.fillStyle = tint; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1; ctx.strokeStyle = light; ctx.globalAlpha = .5;
  ctx.beginPath();
  if (terrain === 'plain') {
    for (let row = 8; row < h; row += 13) for (let col = row % 9; col < w; col += 19) {
      ctx.moveTo(col, row + 2); ctx.quadraticCurveTo(col + 3, row - 4, col + 7, row);
      ctx.moveTo(col + 2, row + 2); ctx.lineTo(col + 6, row + 4);
    }
  } else if (terrain === 'water') {
    for (let row = 6; row < h; row += 12) {
      ctx.moveTo(-8, row);
      for (let col = -8; col < w; col += 28) {
        ctx.quadraticCurveTo(col + 7, row - 6, col + 14, row);
        ctx.quadraticCurveTo(col + 21, row + 6, col + 28, row);
      }
    }
  } else {
    for (let row = 8; row < h; row += 20) for (let col = row % 11; col < w; col += 23) {
      ctx.moveTo(col - 3, row + 9); ctx.lineTo(col + 7, row - 4); ctx.lineTo(col + 16, row + 9);
      ctx.moveTo(col + 7, row - 4); ctx.lineTo(col + 6, row + 2); ctx.lineTo(col + 11, row + 9);
    }
  }
  ctx.stroke(); ctx.restore();
}

// Silhouettes are drawn around a common origin so they scale with any tactical tile.
const formations: Record<TroopType, readonly [string, string]> = {
  mobile: ['M-22 13L-21 4L-16-5L-5-7L2 0L7-12L15-16L21-10L18-2L11-1L8 10L15 18H11L3 12L-8 12L-16 18H-20L-13 7L-18 8Z', 'M-12-2V-23L8-19L-1-14L-12-15M9-10L14-8'],
  guard: ['M-19-11L-7-17L6-11V4L2 12L-7 18L-16 12L-19 4Z', 'M-7-13V13M-16 0H3M15 18V-21H22L19-14L15-12'],
  naval: ['M-23 5H22L14 15H-15ZM-3-20Q9-18 12 2H-3ZM-6-14Q-14-11-17 2H-6Z', 'M-22 19Q-16 14-10 19T2 19T14 19T25 19M-3-23V5'],
  archer: ['M-15-16L-5-20L5-14L12-4L7 10L-4 17L-15 10L-20 0Z', 'M-22-5Q0 14 22-5M-4-18V18'],
};
const badges: Record<StatusEffect['kind'], readonly [string, string]> = {
  disrupted: ['#f4b074', 'M-1-3L1-1L-1 1L1 3'], rallied: ['#a7edd9', 'M-3 1L0-2L3 1M0-2V3'],
  burning: ['#ff9d91', 'M0-3L3 1L1 3H-1L-3 1Z'], slowed: ['#92d8f6', 'M-3-2L0 1L3-2M-3 0L0 3L3 0'],
  fortified: ['#ecd18b', 'M-3-3H3V0L0 3L-3 0Z'],
};

export function paintTroop(ctx: Brush, troop: TroopType, color: string, x: number, y: number, size: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 24, size / 24);
  ctx.fillStyle = '#111d24'; ctx.beginPath(); ctx.ellipse(0, 13, 24, 8, 0, 0, Math.PI * 2); ctx.fill();
  const [silhouette, detail] = formations[troop];
  ctx.fillStyle = color; ctx.strokeStyle = '#13212b'; ctx.lineWidth = 2;
  const body = new Path2D(silhouette); ctx.fill(body); ctx.stroke(body);
  ctx.strokeStyle = '#fff2cc'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(new Path2D(detail));
  ctx.restore();
}

export function paintStatus(ctx: Brush, kind: StatusEffect['kind'], x: number, y: number) {
  const [color, symbol] = badges[kind];
  ctx.save(); ctx.translate(x, y); ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#13212b'; ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
  ctx.stroke(new Path2D(symbol)); ctx.restore();
}
