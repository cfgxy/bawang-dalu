import { useLayoutEffect, useRef } from 'react';
import type { BattleUnit, City, State } from '@bawang-dalu/core-sim';
import { factionName, officerName, regionName, scenarioTitle } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { paintStatus, paintTerrain, paintTroop } from './assets/BattleSprites.js';

const ring = [[0.50, 0.14], [0.82, 0.40], [0.70, 0.78], [0.30, 0.78], [0.18, 0.40]] as const;
export function cityPosition(state: State, city: City, index: number): readonly [number, number] {
  if (state.scenarioId === 'five-city') return ring[index] ?? ring[0];
  return [Math.max(.07, Math.min(.93, city.x ?? .5)), Math.max(.10, Math.min(.90, city.y ?? .5))];
}
export type Point = { x: number; y: number };
export const pointKey = ({ x, y }: Point) => `${x}-${y}`;
export function unitName(state: State, unit: BattleUnit) {
  return `${officerName(state, unit.officerId)} · ${factionName(state, unit.factionId)}`;
}

type Ctx = CanvasRenderingContext2D;
const wash = ['#5b563d','#315455','#405749','#694d42','#3b505c','#555164'];
const factionInk = (state: State, id: string | null) => factionColors[factionName(state, id)] ?? '#ddd7ce';

function drawBackdrop(ctx: Ctx, state: State, w: number, h: number) {
  const regions = new Map<string, { x: number; y: number; count: number }>();
  for (const [index, city] of state.cities.entries()) {
    const name = regionName(city.region);
    const [x, y] = cityPosition(state, city, index);
    const center = regions.get(name) ?? { x: 0, y: 0, count: 0 };
    center.x += x; center.y += y; center.count++;
    regions.set(name, center);
  }
  const national = state.scenarioId === 'national-campaign';
  for (const [i, [name, center]] of [...regions].entries()) {
    const x = center.x * w / center.count; const y = center.y * h / center.count;
    const radius = national ? Math.min(w * .18, h * .34) : h * .59;
    const shade = ctx.createRadialGradient(x, y, 0, x, y, radius);
    shade.addColorStop(0, wash[i % wash.length]!); shade.addColorStop(1, '#10213400');
    ctx.fillStyle = shade; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.strokeStyle = '#e3cc9628'; ctx.lineWidth = 1;
    for (let contour = 1; contour <= 6; contour++) {
      ctx.beginPath();
      for (let part = 0; part <= 48; part++) {
        const a = (part / 48) * 2 * Math.PI;
        const r = radius * (.16 + contour * .13) * (1 + .14 * Math.sin(3 * a + i) + .08 * Math.cos(5 * a - contour / 6));
        const px = x + r * Math.cos(a); const py = y + .68 * r * Math.sin(a);
        if (part === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.textAlign = 'center'; ctx.font = '600 16px system-ui, sans-serif'; ctx.fillStyle = '#e3d4ad';
    ctx.fillText(name, x, y + (national ? h * .044 : 0));
  }
}

function drawMap(ctx: Ctx, state: State, w: number, h: number, selectedCity: string) {
  drawBackdrop(ctx, state, w, h);
  const coords = new Map(state.cities.map((city, index) => [city.id, cityPosition(state, city, index)]));
  for (const { from, to, transitLoss } of state.edges) {
    const a = coords.get(from); const b = coords.get(to);
    if (!a || !b) continue;
    const ax = a[0] * w; const ay = a[1] * h; const bx = b[0] * w; const by = b[1] * h;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + bx) / 2 - (by - ay) * .08, (ay + by) / 2 + (bx - ax) * .08, bx, by);
    ctx.lineWidth = 4; ctx.strokeStyle = '#101b21a8'; ctx.stroke();
    ctx.setLineDash(transitLoss > 7 ? [5, 4] : []); ctx.lineWidth = 1.5; ctx.strokeStyle = '#b6ad8b'; ctx.stroke(); ctx.setLineDash([]);
  }
  for (const city of state.cities) {
    const pos = coords.get(city.id)!;
    const x = pos[0] * w; const y = pos[1] * h;
    const national = state.scenarioId === 'national-campaign';
    ctx.save(); ctx.translate(x, y);
    if (city.id === selectedCity) {
      ctx.beginPath();
      if (national) ctx.ellipse(0, -3, 29, 20, 0, 0, 2 * Math.PI);
      else ctx.arc(0, 0, 21, 0, 2 * Math.PI);
      ctx.strokeStyle = '#ffedaf'; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.translate(0, national ? -12 : 0); ctx.scale(national ? .72 : 1, national ? .72 : 1);
    ctx.fillStyle = '#10202c'; ctx.strokeStyle = factionInk(state, city.factionId); ctx.lineWidth = 2;
    const mark = city.fortified ? 'M-15 10V-7H-10V-2H-5V-7H0V-2H5V-7H10V-2H15V10ZM-3 10V5H3V10' : 'M-13 0L0-9L13 0H10V9H-10V0ZM-2 9V3H2V9';
    const icon = new Path2D(mark); ctx.fill(icon); ctx.stroke(icon);
    ctx.stroke(new Path2D('M9-7V-20L22-17L9-13')); ctx.restore();
  }
}

function drawBattle(ctx: Ctx, state: State, w: number, h: number, reachable: ReadonlySet<string>, actor: string, target: string) {
  const battle = state.battle!;
  const tw = w / 7; const th = h / 5;
  for (const tile of battle.tiles) {
    const x = tw * tile.x; const y = th * tile.y;
    paintTerrain(ctx, tile.terrain, x, y, tw, th);
    ctx.strokeStyle = '#0d1725'; ctx.lineWidth = 1; ctx.strokeRect(x, y, tw, th);
    if (reachable.has(pointKey(tile))) {
      ctx.save(); ctx.strokeStyle = '#fcf4aa'; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
      ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8); ctx.restore();
    }
  }
  for (const unit of battle.units) {
    const x = (unit.x + .5) * tw; const y = (unit.y + .5) * th;
    if (unit.id === actor || unit.id === target) {
      ctx.strokeStyle = unit.id === actor ? '#fff' : '#fcf4aa'; ctx.lineWidth = 3;
      ctx.strokeRect(unit.x * tw + 4, unit.y * th + 4, tw - 8, th - 8);
    }
    const officer = state.officers.find(({ id }) => id === unit.officerId);
    const size = Math.min(23, th * .29, tw * .36);
    paintTroop(ctx, officer?.troopType ?? 'guard', factionInk(state, unit.factionId), x, y - th * .14, size);
    unit.statusEffects.forEach(({ kind }, index) => paintStatus(ctx, kind, x + (index - (unit.statusEffects.length - 1) / 2) * 13, y - th * .39));
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#0c1422'; ctx.fillRect(x - (tw - 6) / 2, y + th * .15, tw - 6, 16);
    ctx.fillStyle = '#f5f7fb'; ctx.fillText(`${unit.troops}兵 · ${unit.stamina}力`, x, y + th * .15 + 12, tw - 10);
  }
}

export function GameCanvas({ state, reachable, actor = '', target = '', selectedCity = '' }: {
  state: State; reachable?: ReadonlySet<string>; actor?: string; target?: string; selectedCity?: string;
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
      else drawMap(ctx, state, width, height, selectedCity);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [state, reachable, actor, target, selectedCity]);
  return <canvas ref={ref} data-testid="game-canvas" role="img" aria-label={state.battle ? '七列五行战术地图' : `${scenarioTitle[state.scenarioId]}战略地图`} />;
}
