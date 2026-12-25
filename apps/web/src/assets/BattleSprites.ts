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
  ctx.lineWidth = 1;
  ctx.strokeStyle = light;
  ctx.globalAlpha = .58;
  ctx.beginPath();
  if (terrain === 'plain') {
    for (let row = 8; row < h; row += 13) for (let col = row % 9; col < w; col += 19) {
      ctx.moveTo(col, row + 2);
      ctx.quadraticCurveTo(col + 3, row - 4, col + 7, row);
      ctx.moveTo(col + 2, row + 2);
      ctx.lineTo(col + 6, row + 4);
    }
    ctx.stroke();
  } else if (terrain === 'water') {
    for (let row = 6; row < h; row += 12) {
      ctx.moveTo(-8, row);
      for (let col = -8; col < w; col += 28) {
        ctx.quadraticCurveTo(col + 7, row - 6, col + 14, row);
        ctx.quadraticCurveTo(col + 21, row + 6, col + 28, row);
      }
    }
    ctx.stroke();
  } else if (terrain === 'mountain') {
    for (let row = 8; row < h; row += 20) for (let col = row % 11; col < w; col += 23) {
      ctx.moveTo(col - 3, row + 9);
      ctx.lineTo(col + 7, row - 4);
      ctx.lineTo(col + 16, row + 9);
      ctx.moveTo(col + 7, row - 4);
      ctx.lineTo(col + 6, row + 2);
      ctx.lineTo(col + 11, row + 9);
    }
    ctx.stroke();
  } else if (terrain === 'forest') {
    for (let row = 11; row < h + 8; row += 22) for (let col = row % 13; col < w + 8; col += 25) {
      ctx.fillStyle = '#513B27';
      ctx.fillRect(col + 5, row + 5, 4, 10);
      ctx.fillStyle = '#164A31';
      ctx.beginPath();
      ctx.arc(col + 7, row + 3, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3D8351';
      ctx.beginPath();
      ctx.arc(col + 2, row + 1, 5, 0, Math.PI * 2);
      ctx.arc(col + 11, row - 1, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#82B779';
      ctx.stroke();
    }
  } else if (terrain === 'wall') {
    ctx.fillStyle = '#899095';
    ctx.fillRect(0, h * .24, w, h * .76);
    ctx.fillStyle = '#BCC2C3';
    for (let col = 0; col < w; col += 18) ctx.fillRect(col, h * .12, 11, h * .18);
    ctx.strokeStyle = '#3D464C';
    ctx.globalAlpha = .8;
    for (let row = h * .34; row < h; row += 12) {
      ctx.beginPath();
      ctx.moveTo(0, row);
      ctx.lineTo(w, row);
      for (let col = row % 24 ? 12 : 0; col < w; col += 24) {
        ctx.moveTo(col, row);
        ctx.lineTo(col, Math.min(h, row + 12));
      }
      ctx.stroke();
    }
  } else if (terrain === 'gate') {
    ctx.fillStyle = '#4A3324';
    ctx.beginPath();
    ctx.moveTo(w * .18, h);
    ctx.lineTo(w * .18, h * .46);
    ctx.arc(w * .5, h * .46, w * .32, Math.PI, 0);
    ctx.lineTo(w * .82, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#D2A55D';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#291D17';
    ctx.lineWidth = 1;
    for (let col = w * .28; col < w * .8; col += w * .12) {
      ctx.beginPath();
      ctx.moveTo(col, h * .42);
      ctx.lineTo(col, h);
      ctx.stroke();
    }
    ctx.fillStyle = '#D8B05F';
    for (const row of [.58, .76]) for (const col of [.30, .42, .58, .70]) {
      ctx.beginPath();
      ctx.arc(w * col, h * row, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#A67B43';
    ctx.fillRect(w * .14, h * .68, w * .72, 5);
  } else if (terrain === 'camp') {
    ctx.fillStyle = '#D7B48A';
    ctx.beginPath();
    ctx.moveTo(w * .18, h * .78);
    ctx.lineTo(w * .5, h * .28);
    ctx.lineTo(w * .82, h * .78);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#6C4B3B';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * .5, h * .28);
    ctx.lineTo(w * .5, h * .82);
    ctx.stroke();
    ctx.fillStyle = '#B3473C';
    ctx.beginPath();
    ctx.moveTo(w * .5, h * .18);
    ctx.lineTo(w * .78, h * .25);
    ctx.lineTo(w * .5, h * .36);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function paintV3Tile(ctx: Brush, tile: { terrain: Terrain; fuel?: number; burnState?: string; ttl?: number; wetThrough?: number | null; hasWarehouse?: boolean }, x: number, y: number, w: number, h: number, round: number) {
  paintTerrain(ctx, tile.terrain, x, y, w, h);
  ctx.save();
  if (tile.wetThrough !== undefined && tile.wetThrough !== null && tile.wetThrough >= round) {
    ctx.strokeStyle = '#74B9D4A8'; ctx.lineWidth = 2;
    for (let offset = -h; offset < w; offset += 10) { ctx.beginPath(); ctx.moveTo(x + offset, y + h); ctx.lineTo(x + offset + h, y); ctx.stroke(); }
  }
  if (tile.burnState === 'burning') {
    ctx.fillStyle = '#D45F2D88'; ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = '#FFD17D'; ctx.font = `700 ${Math.max(9, Math.min(14, h * .18))}px serif`; ctx.textAlign = 'center'; ctx.fillText(`火 ${tile.ttl ?? 0}`, x + w / 2, y + h * .27);
  } else if (tile.burnState === 'charred') {
    ctx.strokeStyle = '#302722'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x + w * .25, y + h * .68); ctx.lineTo(x + w * .42, y + h * .48); ctx.lineTo(x + w * .5, y + h * .7); ctx.lineTo(x + w * .7, y + h * .38); ctx.stroke();
  } else if ((tile.fuel ?? 0) > 0) {
    const fuel = tile.fuel ?? 0; ctx.fillStyle = fuel === 1 ? '#E6D69F' : fuel === 2 ? '#D8E3D4' : '#FFD28E';
    ctx.font = `700 ${Math.max(8, Math.min(12, h * .16))}px serif`; ctx.textAlign = 'right'; ctx.fillText(fuel === 1 ? '火·' : fuel === 2 ? '火··' : '火···', x + w - 4, y + h - 5);
  }
  if (tile.hasWarehouse) { ctx.strokeStyle = '#F1D57B'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x + w - 12, y + 12, Math.max(7, Math.min(14, w * .11)), 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#FFE28A'; ctx.font = '700 13px serif'; ctx.textAlign = 'center'; ctx.fillText('★', x + w - 12, y + 16); }
  ctx.restore();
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
