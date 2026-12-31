import { memo, useLayoutEffect, useRef } from 'react';
import { previewWindAndFire } from '@bawang-dalu/core-sim';
import type { BattleUnit, State } from '@bawang-dalu/core-sim';
import { factionName, officerName, scenarioTitle } from './labels.js';
import { factionColors } from './assets/FactionEmblem.js';
import { resolvePortraitEntry } from './assets/OfficerPortrait.js';
import { paintStatus, paintTerrain, paintTroop, paintV3Tile } from './assets/BattleSprites.js';
import { drawMap, type StrategicLayers, type StrategicSeason } from './strategicMap.js';
import { FONT_STACK } from './fonts.js';

export type Point = { x: number; y: number };
export const pointKey = ({ x, y }: Point) => `${x}-${y}`;
const battlePortraits = new Map<string, HTMLImageElement>();
export function unitName(state: State, unit: BattleUnit) {
  return `${officerName(state, unit.officerId)} · ${factionName(state, unit.factionId)}`;
}

function drawBattle(ctx: CanvasRenderingContext2D, state: State, w: number, h: number, reachable: ReadonlySet<string>, actor: string, target: string, intent: string, selectable: ReadonlySet<string>, overlays: { moveTiles?: ReadonlySet<string> | undefined; attackTiles?: ReadonlySet<string> | undefined; tacticTiles?: ReadonlySet<string> | undefined; dangerTiles?: ReadonlySet<string> | undefined; targetTiles?: ReadonlySet<string> | undefined; moveTo?: Point | undefined; previewPath?: readonly Point[] | undefined; showDangerZone?: boolean | undefined }) {
  const battle = state.battle!;
  const cols = battle.width ?? 7; const rows = battle.height ?? 5;
  const tw = w / cols; const th = h / rows;
  const fireTargets = new Set(previewWindAndFire(state).spreadCandidates.map((item) => item.targetTileId));
  const active = battle.units.find(({ id }) => id === actor);
  const gateTarget = target.match(/^gate:(\d+),(\d+)$/);
  for (const tile of battle.tiles) {
    const x = tw * tile.x;
    const y = th * tile.y;
    paintV3Tile(ctx, { ...tile, threatened: fireTargets.has(`${tile.x},${tile.y}`) }, x, y, tw, th, battle.round);
    ctx.strokeStyle = '#172321';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, tw, th);
    const key = pointKey(tile);
    if (overlays.showDangerZone && overlays.dangerTiles?.has(key)) {
      ctx.save(); ctx.fillStyle = '#8D294640'; ctx.fillRect(x, y, tw, th); ctx.strokeStyle = '#C34A5E80'; ctx.setLineDash([5, 5]); ctx.strokeRect(x + 2, y + 2, tw - 4, th - 4); ctx.restore();
    }
    if (overlays.moveTiles?.has(key)) { ctx.save(); ctx.fillStyle = '#4B9BE833'; ctx.fillRect(x + 3, y + 3, tw - 6, th - 6); ctx.restore(); }
    if (overlays.attackTiles?.has(key) && !overlays.moveTiles?.has(key)) { ctx.save(); ctx.fillStyle = '#C34A5E33'; ctx.fillRect(x + 3, y + 3, tw - 6, th - 6); ctx.restore(); }
    if (intent === 'tactic' && overlays.tacticTiles?.has(key)) { ctx.save(); ctx.fillStyle = '#7B4BAA45'; ctx.fillRect(x + 3, y + 3, tw - 6, th - 6); ctx.restore(); }
    if (gateTarget && tile.x === Number(gateTarget[1]) && tile.y === Number(gateTarget[2])) {
      ctx.save();
      ctx.strokeStyle = '#D84F55';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8);
      ctx.restore();
    }
    if (reachable.has(pointKey(tile))) {
      ctx.save();
      ctx.fillStyle = '#A7C7AA24';
      ctx.fillRect(x + 4, y + 4, tw - 8, th - 8);
      ctx.strokeStyle = '#F4E6C5';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8);
      if (active) {
        ctx.translate(x + tw / 2, y + th / 2);
        ctx.rotate(Math.atan2((tile.y - active.y) * th, (tile.x - active.x) * tw));
        ctx.fillStyle = '#F4E6C5AF';
        ctx.fill(new Path2D('M6 0L-4-4L-2 0L-4 4Z'));
      }
      ctx.restore();
    }
    if (selectable.has(pointKey(tile))) {
      const color = intent === 'water-quench' ? '#62D4E8' : intent === 'douse' ? '#79E09E' : '#FFA25B';
      ctx.save(); ctx.fillStyle = `${color}24`; ctx.fillRect(x + 3, y + 3, tw - 6, th - 6);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.strokeRect(x + 4, y + 4, tw - 8, th - 8); ctx.restore();
    }
    if (overlays.targetTiles?.has(key)) {
      ctx.save(); ctx.strokeStyle = '#F5C76A'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x + tw / 2, y + th / 2, Math.min(tw, th) * .22, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }
  if (overlays.previewPath?.length) {
    ctx.save(); ctx.strokeStyle = '#F4C36A'; ctx.fillStyle = '#F4C36A'; ctx.lineWidth = 3; ctx.setLineDash([7, 4]); ctx.beginPath();
    overlays.previewPath.forEach((point, index) => { const x = (point.x + .5) * tw; const y = (point.y + .5) * th; if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
  }
  {
    const wind = previewWindAndFire(state);
    for (const candidate of wind.spreadCandidates) {
      const [sx, sy] = candidate.sourceTileId.split(',').map(Number); const [tx, ty] = candidate.targetTileId.split(',').map(Number);
      const x1 = (sx! + .5) * tw; const y1 = (sy! + .5) * th; const x2 = (tx! + .5) * tw; const y2 = (ty! + .5) * th; const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.save(); ctx.strokeStyle = '#F4C36A'; ctx.fillStyle = '#F4C36A'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]); ctx.translate(x2, y2); ctx.rotate(angle); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-7, -4); ctx.lineTo(-7, 4); ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }
  for (const [camp, label] of [[battle.attackerCamp, '攻营'], [battle.defenderCamp, '守营']] as const) {
    if (!camp) continue;
    const x = (camp.x + .5) * tw;
    const y = camp.y * th + th - 7;
    ctx.font = `700 ${Math.max(11, Math.min(12, th * .18))}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#101713'; ctx.strokeText(label, x, y, 32);
    ctx.fillStyle = '#2A1E2DD9';
    ctx.fillRect(x - 18, y - 11, 36, 14);
    ctx.fillStyle = '#F2D59A';
    ctx.fillText(label, x, y, 32);
  }
  for (const unit of battle.units.filter((item) => item.troops > 0 && !item.eliminated)) {
    const moved = unit.id === actor && overlays.moveTo;
    const drawX = moved ? overlays.moveTo!.x : unit.x; const drawY = moved ? overlays.moveTo!.y : unit.y;
    const tileLeft = drawX * tw; const tileTop = drawY * th;
    const x = (drawX + .5) * tw; const y = (drawY + .5) * th;
    if (moved) { ctx.save(); ctx.globalAlpha = .28; ctx.strokeStyle = '#F4C36A'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.strokeRect(unit.x * tw + 5, unit.y * th + 5, tw - 10, th - 10); ctx.restore(); }
    ctx.save(); ctx.beginPath(); ctx.rect(tileLeft + 1, tileTop + 1, tw - 2, th - 2); ctx.clip();
    if (unit.id === actor || unit.id === target) {
      ctx.strokeStyle = unit.id === actor ? '#F4E6C5' : '#D0785E'; ctx.lineWidth = 3;
      ctx.strokeRect(tileLeft + 4, tileTop + 4, tw - 8, th - 8);
    }
    const officer = state.officers.find(({ id }) => id === unit.officerId);
    const compact = tw < 58 || th < 56;
    const size = compact ? Math.min(14, th * .28, tw * .30) : Math.min(22, th * .27, tw * .32);
    const portraitY = compact ? tileTop + th * .28 : y - th * .17;
    paintTroop(ctx, officer?.troopType ?? 'guard', factionColors[factionName(state, unit.factionId)] ?? '#DDD7CE', x, portraitY, size);
    if ((unit.burningTurns ?? 0) > 0) {
      ctx.save(); ctx.fillStyle = '#F05B37'; ctx.strokeStyle = '#F8C36A'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x + size * .55, portraitY - size * .55); ctx.quadraticCurveTo(x + size * .72, portraitY - size * 1.35, x + size * .9, portraitY - size * .55); ctx.quadraticCurveTo(x + size * .75, portraitY - size * .2, x + size * .55, portraitY - size * .55); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (officer) {
      const entry = resolvePortraitEntry(officer);
      if (entry) {
        let image = battlePortraits.get(entry.id);
        if (!image) { image = new Image(); battlePortraits.set(entry.id, image); image.src = `./portraits/${entry.id}.webp`; image.onload = () => { const canvas = ctx.canvas; if (canvas.isConnected) canvas.dispatchEvent(new Event('battle-portrait-ready')); }; }
        if (image.complete && image.naturalWidth) { const radius = compact ? Math.max(7, Math.min(10, size * .65)) : Math.max(9, Math.min(15, size * .5)); ctx.save(); ctx.beginPath(); ctx.arc(x, portraitY, radius, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(image, x - radius, portraitY - radius, radius * 2, radius * 2); ctx.restore(); ctx.strokeStyle = '#F1D89E'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, portraitY, radius, 0, Math.PI * 2); ctx.stroke(); }
      }
    }
    unit.statusEffects.forEach(({ kind }, index) => paintStatus(ctx, kind, x + (index - (unit.statusEffects.length - 1) / 2) * 13, y - th * .39));
    const labelWidth = Math.max(28, Math.min(tw - 4, 92));
    const labelTop = compact ? tileTop + th - 16 : tileTop + th - 37;
    const fontSize = Math.max(11, Math.min(12, tw * .11, th * .17));
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14201FDD';
    ctx.fillRect(compact ? tileLeft + 2 : x - labelWidth / 2, labelTop, compact ? tw - 4 : labelWidth, compact ? 13 : 30);
    ctx.font = `700 ${fontSize}px ${FONT_STACK}`;
    ctx.lineWidth = 3; ctx.strokeStyle = '#101713'; ctx.strokeText(officer?.name ?? '守军', x, labelTop + fontSize + 1, labelWidth - 6);
    ctx.fillStyle = '#F4E6C5';
    ctx.fillText(officer?.name ?? '守军', x, labelTop + fontSize + 1, labelWidth - 6);
    if (!compact) {
      ctx.font = `600 ${Math.max(11, fontSize)}px ${FONT_STACK}`;
      ctx.strokeText(`${unit.troops}兵 · ${unit.stamina}力`, x, labelTop + fontSize * 2 + 2, labelWidth - 5);
      ctx.fillStyle = '#D7CFB4';
      ctx.fillText(`${unit.troops}兵 · ${unit.stamina}力`, x, labelTop + fontSize * 2 + 2, labelWidth - 5);
    }
    const meterWidth = compact ? tw - 4 : labelWidth - 8;
    const meterY = compact ? tileTop + th - 3 : tileTop + th - 4;
    ctx.fillStyle = '#3A3129';
    ctx.fillRect(compact ? tileLeft + 2 : x - meterWidth / 2, meterY, meterWidth, compact ? 2 : 3);
    ctx.fillStyle = (unit.morale ?? 80) >= 50 ? '#69C5B4' : '#D0785E';
    ctx.fillRect(compact ? tileLeft + 2 : x - meterWidth / 2, meterY, meterWidth * Math.max(0, Math.min(100, unit.morale ?? 80)) / 100, compact ? 2 : 3);
    ctx.restore();
  }
}

const EMPTY_SET: ReadonlySet<string> = new Set();
export const GameCanvas = memo(function GameCanvas({ state, reachable, actor = '', target = '', selectedCity = '', intent = 'attack', selectable = EMPTY_SET, layers, season, testId = 'game-canvas', moveTiles, attackTiles, tacticTiles, dangerTiles, targetTiles, moveTo, previewPath, showDangerZone = false }: {
  state: State; reachable?: ReadonlySet<string>; actor?: string; target?: string; selectedCity?: string; intent?: string; selectable?: ReadonlySet<string>; layers?: StrategicLayers; season?: StrategicSeason; testId?: string; moveTiles?: ReadonlySet<string>; attackTiles?: ReadonlySet<string>; tacticTiles?: ReadonlySet<string>; dangerTiles?: ReadonlySet<string>; targetTiles?: ReadonlySet<string>; moveTo?: Point | undefined; previewPath?: readonly Point[] | undefined; showDangerZone?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let fontRepainted = false;
    const paint = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const paintCount = Number(canvas.dataset.paintCount ?? 0) + 1;
      canvas.dataset.paintCount = String(paintCount);
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (state.battle) drawBattle(ctx, state, width, height, reachable ?? EMPTY_SET, actor, target, intent, selectable, { moveTiles, attackTiles, tacticTiles, dangerTiles, targetTiles, moveTo, previewPath, showDangerZone });
      else drawMap(ctx, state, width, height, selectedCity, layers, season);
    };
    const repaintAfterFontLoad = () => {
      if (fontRepainted || !document.fonts.check('16px HanmoKai')) return;
      fontRepainted = true;
      paint();
    };
    paint();
    canvas.addEventListener('battle-portrait-ready', paint);
    window.addEventListener('hanmokai-loaded', repaintAfterFontLoad);
    void document.fonts.ready.then(repaintAfterFontLoad);
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => { observer.disconnect(); canvas.removeEventListener('battle-portrait-ready', paint); window.removeEventListener('hanmokai-loaded', repaintAfterFontLoad); };
  }, [state, reachable, actor, target, selectedCity, intent, selectable, layers, season, moveTiles, attackTiles, tacticTiles, dangerTiles, targetTiles, moveTo, previewPath, showDangerZone]);
  const board = state.battle ? `${state.battle.width ?? 7}×${state.battle.height ?? 5}` : '';
  return <canvas ref={ref} data-testid={testId || undefined} role="img" aria-label={state.battle ? `${board}战术地图` : `${scenarioTitle[state.scenarioId]}战略地图`} />;
});
