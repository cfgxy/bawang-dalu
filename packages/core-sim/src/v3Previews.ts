import type { Command, State, WindDir } from './types.js';
import type { DuelAction } from './duel.js';
import { previewStrategicCommand } from './strategic.js';
import { expeditionSupplyCostPerRound } from './v3Rules.js';
import { getFireFlammability, isTileIgnitable } from './fireTerrain.js';

type Point = { x: number; y: number };
const tileId = (point: Point) => `${point.x},${point.y}`;
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const directionVector = (wind: WindDir): Point => wind === 'n' ? { x: 0, y: -1 } : wind === 'e' ? { x: 1, y: 0 } : wind === 's' ? { x: 0, y: 1 } : { x: -1, y: 0 };

export function previewWindAndFire(state: State) {
  const battle = state.battle;
  const fires = battle?.tiles.filter((tile) => tile.burnState === 'burning') ?? [];
  const naturalWind = battle?.naturalWind ?? null;
  const effectiveWind = battle?.windOverride?.dir ?? naturalWind;
  const naturalShiftNextRound = Boolean(battle && battle.plannedWindRound === battle.round + 1);
  const nextNaturalWind = naturalShiftNextRound ? battle?.plannedNaturalWind ?? naturalWind : naturalWind;
  const nextEffectiveWind = battle?.windOverride && battle.windOverride.remainingEnvSteps > 1
    ? battle.windOverride.dir : nextNaturalWind;
  const fireBudgetRemaining = Math.max(0, Math.min(4, 10 - fires.length));
  const candidates = new Map<string, { sourceTileId: string; targetTileId: string; diagonal: boolean; probability: number }>();
  if (battle && effectiveWind) {
    const vector = directionVector(effectiveWind);
    const at = (point: Point) => battle.tiles.find((tile) => tile.x === point.x && tile.y === point.y);
    const passThrough = (point: Point) => {
      const tile = at(point);
      return Boolean(tile && getFireFlammability(tile) !== 'none' && (tile.burnState === 'burning' || isTileIgnitable(battle,point)));
    };
    for (const source of fires.slice().sort((a, b) => a.y * 9 + a.x - (b.y * 9 + b.x))) {
      const forward = { x: source.x + vector.x, y: source.y + vector.y };
      const perp = { x: -vector.y, y: vector.x };
      const points = [
        { point: forward, diagonal: false },
        { point: { x: forward.x + perp.x, y: forward.y + perp.y }, diagonal: true },
        { point: { x: forward.x - perp.x, y: forward.y - perp.y }, diagonal: true },
      ];
      points.push({point:{x:source.x+vector.x*2,y:source.y+vector.y*2},diagonal:false});
      if(getFireFlammability(source)==='high') points.push({point:{x:source.x+vector.x*3,y:source.y+vector.y*3},diagonal:false});
      for (const item of points) {
        const target = at(item.point);
        if (!target || target.burnState === 'burning' || !isTileIgnitable(battle,item.point)) continue;
        if (item.diagonal) {
          const side = { x: item.point.x - forward.x, y: item.point.y - forward.y };
          if (!passThrough(forward) || !passThrough({ x: source.x + side.x, y: source.y + side.y })) continue;
        }
        const fuel = target.fuel ?? 1;
        const dist = distance(source,item.point);
        const probability = Math.max(5,(item.diagonal ? fuel === 1 ? 10 : fuel === 2 ? 30 : 55 : fuel === 1 ? 35 : fuel === 2 ? 75 : 100)+(getFireFlammability(target)==='high'?15:0)-Math.max(0,dist-2)*10);
        const itemPreview = { sourceTileId: tileId(source), targetTileId: tileId(item.point), diagonal: item.diagonal, probability };
        const previous = candidates.get(itemPreview.targetTileId);
        if (!previous || probability > previous.probability || probability === previous.probability && Number(!item.diagonal) > Number(!previous.diagonal)) candidates.set(itemPreview.targetTileId, itemPreview);
      }
    }
  }
  const warehouseRisks = (battle?.tiles ?? []).filter((tile) => tile.hasWarehouse
    && (tile.burnState === 'burning' || candidates.has(tileId(tile)))).map((tile) => ({ tileId: tileId(tile), burning: tile.burnState === 'burning', projectedIgnition: candidates.has(tileId(tile)) }));
  const threatened = new Set<string>();
  for (const tile of fires) threatened.add(tileId(tile));
  for (const risk of warehouseRisks) {
    const [x, y] = risk.tileId.split(',').map(Number);
    for (const point of [{ x: x!, y: y! }, { x: x! + 1, y: y! }, { x: x! - 1, y: y! }, { x: x!, y: y! + 1 }, { x: x!, y: y! - 1 }]) threatened.add(tileId(point));
  }
  for (const candidate of candidates.values()) threatened.add(candidate.targetTileId);
  const attackerUnitIds = battle?.units.filter((unit) => unit.troops > 0 && unit.factionId === battle.attackerFactionId && threatened.has(tileId(unit))).map((unit) => unit.id).sort() ?? [];
  const defenderUnitIds = battle?.units.filter((unit) => unit.troops > 0 && unit.factionId !== battle.attackerFactionId && threatened.has(tileId(unit))).map((unit) => unit.id).sort() ?? [];
  const projectedNextSupplyCost = battle ? expeditionSupplyCostPerRound(battle.units.filter((unit) => unit.factionId === battle.attackerFactionId && unit.troops > 0 && !unit.eliminated).reduce((sum, unit) => sum + unit.troops, 0)) : 0;
  const spreadCandidates = [...candidates.values()].sort((a, b) => Number(a.diagonal) - Number(b.diagonal) || b.probability - a.probability || a.targetTileId.localeCompare(b.targetTileId))
    .map((candidate) => state.ruleMode === 'modernized' ? candidate : { sourceTileId: candidate.sourceTileId, targetTileId: candidate.targetTileId, diagonal: candidate.diagonal });
  return {
    effectiveWind, naturalWind, nextNaturalWind, naturalShiftNextRound,
    windOverride: battle?.windOverride ? { ...battle.windOverride } : null,
    nextEffectiveWind, activeFires: fires.map((tile) => ({ tileId: tileId(tile), fuel: tile.fuel ?? 0, ttl: tile.ttl ?? 0, bornRound: tile.bornRound ?? battle?.round ?? 0, rootId: tile.rootId ?? null })),
    fireBudgetRemaining: state.ruleMode === 'modernized' ? fireBudgetRemaining : undefined,
    spreadCandidates, warehouseRisks, unitRisks: { attackerUnitIds, defenderUnitIds }, projectedNextSupplyCost,
  };
}

export function previewDuelAction(state: State, action: DuelAction) {
  const active = state.battle?.activeDuel?.status === 'active';
  const validAction = action === 'steady' || action === 'strike' || action === 'guard' || action === 'retreat';
  return {
    valid: Boolean(active && validAction),
    reason: active ? validAction ? null : 'unknown duel action' : 'no active duel',
    qualitativeNote: active ? 'Action outcome depends on the opponent response and duel resolution.' : 'No duel action is available outside an active duel.',
    probabilityAvailable: false as const,
  };
}

export function previewCommandRepeatability(state: State, lastCommand: Command) {
  if (lastCommand.type !== 'developFarm' && lastCommand.type !== 'developCommerce' && lastCommand.type !== 'pacifyCity' && lastCommand.type !== 'buildDefense') {
    return { repeatable: false, reason: 'command is outside the repeatable whitelist' };
  }
  const preview = previewStrategicCommand(state, lastCommand);
  if (!preview.valid) return { repeatable: false, reason: preview.reason ?? 'command is no longer legal' };
  const city = state.cities.find((item) => item.id === lastCommand.cityId);
  const value = lastCommand.type === 'developFarm' ? city?.farm : lastCommand.type === 'developCommerce' ? city?.commerce : lastCommand.type === 'buildDefense' ? city?.defense : city?.order;
  return { repeatable: true, reason: null, quote: { type: lastCommand.type, cityId: lastCommand.cityId, currentValue: value ?? null } };
}
