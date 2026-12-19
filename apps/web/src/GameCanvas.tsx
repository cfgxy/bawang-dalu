import { useLayoutEffect, useRef } from 'react';
import type { BattleUnit, State, Terrain } from '@bawang-dalu/core-sim';
import { factionName, officerName, statusLabel } from './labels.js';

const ring = [[0.50, 0.14], [0.82, 0.40], [0.70, 0.78], [0.30, 0.78], [0.18, 0.40]] as const;
export const cityPosition = (index: number) => ring[index] ?? ring[0];
export type Point = { x: number; y: number };
export const pointKey = ({ x, y }: Point) => `${x}-${y}`;
export function unitName(state: State, unit: BattleUnit) {
  return `${officerName(state, unit.officerId)} · ${factionName(state, unit.factionId)}`;
}

const colors = ['#68ccff', '#ffbc68', '#e1d9ec'] as const;
const terrainInk: Record<Terrain, readonly [string, string]> = {
  plain: ['#294638', '#66927c'], water: ['#203e59', '#5a83a4'], mountain: ['#4d3858', '#9a7caa'],
};
type Ctx = CanvasRenderingContext2D;

function marker(ctx: Ctx, id: string | null, x: number, y: number, size: number) {
  ctx.beginPath();
  if (id === 'faction-001') ctx.arc(x, y, size, 0, Math.PI * 2);
  else if (id === 'faction-002') ctx.rect(x - size, y - size, size * 2, size * 2);
  else {
    ctx.moveTo(x, y - size * 1.35); ctx.lineTo(x + size * 1.35, y);
    ctx.lineTo(x, y + size * 1.35); ctx.lineTo(x - size * 1.35, y); ctx.closePath();
  }
  ctx.fillStyle = colors[id === 'faction-001' ? 0 : id === 'faction-002' ? 1 : 2]; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#0c1422'; ctx.stroke();
}

function drawMap(ctx: Ctx, state: State, w: number, h: number) {
  for (let row = 16; row < h; row += 24) for (let col = 16; col < w; col += 24) {
    ctx.fillStyle = '#243a50'; ctx.fillRect(col, row, 2, 2);
  }
  const coords = new Map(state.cities.map((city, index) => [city.id, cityPosition(index)]));
  ctx.lineWidth = 2; ctx.strokeStyle = '#7290a8';
  for (const { from, to } of state.edges) {
    const a = coords.get(from); const b = coords.get(to);
    if (!a || !b) continue;
    ctx.beginPath(); ctx.moveTo(a[0] * w, a[1] * h); ctx.lineTo(b[0] * w, b[1] * h); ctx.stroke();
  }
  for (const city of state.cities) {
    const position = coords.get(city.id);
    if (position) marker(ctx, city.factionId, position[0] * w, position[1] * h, 17);
  }
  ctx.fillStyle = '#9bb5cc'; ctx.font = '500 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('五城环线', w / 2, h / 2);
}

function drawTerrain(ctx: Ctx, terrain: Terrain, x: number, y: number, w: number, h: number) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const [fill, stroke] = terrainInk[terrain];
  ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); ctx.strokeStyle = stroke; ctx.lineWidth = 1;
  ctx.beginPath();
  if (terrain === 'plain') {
    for (let dx = -h; dx < w; dx += 13) { ctx.moveTo(x + dx, y + h); ctx.lineTo(x + dx + h, y); }
  } else if (terrain === 'water') {
    for (let dy = 7; dy < h; dy += 13) {
      ctx.moveTo(x, y + dy);
      for (let dx = 0; dx < w; dx += 20) {
        ctx.quadraticCurveTo(x + dx + 5, y + dy - 4, x + dx + 10, y + dy);
        ctx.quadraticCurveTo(x + dx + 15, y + dy + 4, x + dx + 20, y + dy);
      }
    }
  } else {
    for (let dy = 8; dy < h; dy += 15) for (let dx = 3; dx < w; dx += 18) {
      ctx.moveTo(x + dx, y + dy + 7); ctx.lineTo(x + dx + 6, y + dy - 3); ctx.lineTo(x + dx + 12, y + dy + 7); ctx.closePath();
    }
  }
  ctx.stroke(); ctx.restore();
}

function drawBattle(ctx: Ctx, state: State, w: number, h: number, reachable: ReadonlySet<string>, actor: string, target: string) {
  const battle = state.battle;
  if (!battle) return;
  const tw = w / 7; const th = h / 5;
  for (const tile of battle.tiles) {
    const x = tw * tile.x; const y = th * tile.y;
    drawTerrain(ctx, tile.terrain, x, y, tw, th);
    ctx.strokeStyle = '#0d1725'; ctx.lineWidth = 1; ctx.strokeRect(x, y, tw, th);
    if (reachable.has(pointKey(tile))) {
      ctx.save(); ctx.strokeStyle = '#fcf4aa'; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
      ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8); ctx.restore();
    }
  }
  for (const unit of battle.units) {
    const x = (unit.x + 0.5) * tw; const y = (unit.y + 0.5) * th;
    if (unit.id === actor || unit.id === target) {
      ctx.strokeStyle = unit.id === actor ? '#ffffff' : '#fcf4aa'; ctx.lineWidth = 3;
      ctx.strokeRect(unit.x * tw + 4, unit.y * th + 4, tw - 8, th - 8);
    }
    const size = Math.min(14, th * 0.2);
    marker(ctx, unit.factionId, x, y - th * 0.15, size);
    const badges = unit.statusEffects.map((effect) => statusLabel[effect.kind]).join('·');
    const stats = `${unit.troops}兵 · ${unit.stamina}力${badges ? ` · ${badges}` : ''}`;
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#0c1422'; ctx.fillRect(x - (tw - 6) / 2, y + size - 4, tw - 6, 18);
    ctx.fillStyle = '#f5f7fb'; ctx.fillText(stats, x, y + size + 9, tw - 10);
  }
}

export function GameCanvas({ state, reachable, actor = '', target = '' }: {
  state: State; reachable?: ReadonlySet<string>; actor?: string; target?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = '#102134'; ctx.fillRect(0, 0, width, height);
      if (state.battle) drawBattle(ctx, state, width, height, reachable ?? new Set(), actor, target);
      else drawMap(ctx, state, width, height);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [state, reachable, actor, target]);
  return <canvas ref={ref} data-testid="game-canvas" role="img" aria-label={state.battle ? '七列五行战术地图' : '五城环线战略地图'} />;
}
