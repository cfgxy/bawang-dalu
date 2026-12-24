import { useLayoutEffect, useRef } from 'react';
import type { BattleUnit, State } from '@bawang-dalu/core-sim';
import { factionName, officerName, scenarioTitle } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { paintStatus, paintTerrain, paintTroop } from './assets/BattleSprites.js';
import { drawMap } from './strategicMap.js';

export type Point = { x: number; y: number };
export const pointKey = ({ x, y }: Point) => `${x}-${y}`;
export function unitName(state: State, unit: BattleUnit) {
  return `${officerName(state, unit.officerId)} · ${factionName(state, unit.factionId)}`;
}

function drawBattle(ctx: CanvasRenderingContext2D, state: State, w: number, h: number, reachable: ReadonlySet<string>, actor: string, target: string) {
  const battle = state.battle!;
  const cols = battle.width ?? 7; const rows = battle.height ?? 5;
  const tw = w / cols; const th = h / rows;
  const active = battle.units.find(({ id }) => id === actor);
  for (const tile of battle.tiles) {
    const x = tw * tile.x; const y = th * tile.y;
    paintTerrain(ctx, tile.terrain, x, y, tw, th);
    ctx.strokeStyle = '#172321'; ctx.lineWidth = 1; ctx.strokeRect(x, y, tw, th);
    if (reachable.has(pointKey(tile))) {
      ctx.save(); ctx.fillStyle = '#A7C7AA24'; ctx.fillRect(x + 4, y + 4, tw - 8, th - 8);
      ctx.strokeStyle = '#F4E6C5'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]); ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8);
      if (active) {
        ctx.translate(x + tw / 2, y + th / 2); ctx.rotate(Math.atan2((tile.y - active.y) * th, (tile.x - active.x) * tw));
        ctx.fillStyle = '#F4E6C5AF'; ctx.fill(new Path2D('M6 0L-4-4L-2 0L-4 4Z'));
      }
      ctx.restore();
    }
  }
  for (const unit of battle.units) {
    const x = (unit.x + .5) * tw; const y = (unit.y + .5) * th;
    if (unit.id === actor || unit.id === target) {
      ctx.strokeStyle = unit.id === actor ? '#F4E6C5' : '#D0785E'; ctx.lineWidth = 3;
      ctx.strokeRect(unit.x * tw + 4, unit.y * th + 4, tw - 8, th - 8);
    }
    const officer = state.officers.find(({ id }) => id === unit.officerId);
    const size = Math.min(23, th * .29, tw * .36);
    paintTroop(ctx, officer?.troopType ?? 'guard', factionColors[factionName(state, unit.factionId)] ?? '#DDD7CE', x, y - th * .14, size);
    unit.statusEffects.forEach(({ kind }, index) => paintStatus(ctx, kind, x + (index - (unit.statusEffects.length - 1) / 2) * 13, y - th * .39));
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#1A2422'; ctx.fillRect(x - (tw - 6) / 2, y + th * .15, tw - 6, 16);
    ctx.fillStyle = '#F4E6C5'; ctx.fillText(`${unit.troops}兵 · ${unit.stamina}力`, x, y + th * .15 + 12, tw - 10);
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
      if (state.battle) drawBattle(ctx, state, width, height, reachable ?? new Set(), actor, target);
      else drawMap(ctx, state, width, height, selectedCity);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [state, reachable, actor, target, selectedCity]);
  const board = state.battle ? `${state.battle.width ?? 7}×${state.battle.height ?? 5}` : '';
  return <canvas ref={ref} data-testid="game-canvas" role="img" aria-label={state.battle ? `${board}战术地图` : `${scenarioTitle[state.scenarioId]}战略地图`} />;
}
