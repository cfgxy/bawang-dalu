import { drawUint32 } from './prng.js';
import { applyExperienceGain, duelRoundResolution, duelStrikeDamage, isFourWayAdjacent, tacticChancePercent, tacticDamage, tacticTierForIntellect } from './m1Formulas.js';
import { cloneState, event, illegal } from './strategic.js';
import { derivedOfficerAttributes } from './scenario.js';
import { settleFactions } from './factions.js';
import { officerCarryCap } from './nationalEconomy.js';
import { expeditionSupplyCostPerRound, V3_GATE_COUNTER_MULTIPLIER, V3_GATE_SPLASH_MULTIPLIER, V3_UNMANNED_GATE_VOLLEY_MULTIPLIER, V3_GUARDED_GATE_DAMAGE_MULTIPLIER, V3_WALL_COVER_MULTIPLIER, V3_STARVATION_ATTACK_MULTIPLIER, V3_STARVATION_DEFENSE_MULTIPLIER, V3_ASSIST_DAMAGE_MULTIPLIER, canRangedFireThroughWall, hasWallBetween, wallFireExempt, resolveGateDefense } from './v3Rules.js';
import { resolveDuelRound, canTriggerDuel, type DuelAction } from './duel.js';
import { advanceV3Environment, advanceV3Round, borrowWind, douseFire, useFireTactic, useWaterQuench, validateBorrowWind, validateDouse, validateFireAttempt, validateWaterQuench, wetV3FloodLanding } from './v3Fire.js';
import { activeFormation, formationAttackBonus, formationProfiles } from './v3Formations.js';
import { hasTriggeredTrait, markTraitTriggered, traitIdForOfficer } from './v3Traits.js';
import { computeTacticDamage, computeTacticOdds, previewTacticForecast } from './v3TacticForecast.js';
import { normalizeUnitCasualties } from './casualtyLedger.js';
import type { Battle, BattleTile, BattleUnit, City, Command, CommandPreview, Officer, SimEvent, State, Transition, TroopType, Terrain } from './types.js';

export const troopProfiles: Record<TroopType, { movement: number; terrainCosts: Record<Terrain, number>; attackRange: number }> = {
  mobile: { movement: 6, terrainCosts: { plain: 1, water: 3, mountain: 3, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 1 },
  guard: { movement: 4, terrainCosts: { plain: 1, water: 3, mountain: 2, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 1 },
  archer: { movement: 4, terrainCosts: { plain: 1, water: 3, mountain: 2, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 3 },
  naval: { movement: 5, terrainCosts: { plain: 2, water: 1, mountain: 3, forest: 3, wall: 999, gate: 2, camp: 2 }, attackRange: 2 },
};
export type Point = { x: number; y: number };
export function resolveCombatModifiers(unit: BattleUnit) {
  const kinds = new Set(unit.statusEffects.map(({ kind }) => kind));
  return { attack: Math.round(((kinds.has('disrupted') ? -.20 : 0) + (kinds.has('slowed') ? -.10 : 0) + (kinds.has('rallied') ? .15 : 0)) * 100) / 100, defense: (kinds.has('disrupted') ? -.10 : 0) + (kinds.has('rallied') ? .10 : 0), movement: kinds.has('slowed') ? -1 : 0, fortified: kinds.has('fortified') ? .18 : 0 };
}
function getBattle(state: State): Battle | null { return state.battle; }
function getUnit(state: State, id: string): BattleUnit | undefined { return state.battle?.units.find((item) => item.id === id); }
function getTile(battle: Battle, x: number, y: number): BattleTile | undefined { return battle.tiles.find((tile) => tile.x === x && tile.y === y); }
function adjacentPoints(x: number, y: number): Point[] { return [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]; }
function manhattan(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }

export interface TerrainModifiers {
  atk: number;
  def: number;
  atkMultiplier: number;
  defMultiplier: number;
  moraleBonus: number;
  terrain: Terrain;
  fireMultiplier?: number;
  ambushMultiplier?: number;
  chargeBonus?: number;
}

/** Explicit FE-style terrain table. The optional defender flag applies gate/camp ownership rules. */
export function getTerrainModifiers(terrain: Terrain, troopType: TroopType = 'guard', defender = false, intact = true): TerrainModifiers {
  let atk = 1;
  let def = 1;
  let moraleBonus = 0;
  const extra: Pick<TerrainModifiers, 'fireMultiplier' | 'ambushMultiplier' | 'chargeBonus'> = {};
  if (terrain === 'forest') { def = .8; if (troopType === 'mobile') atk = .9; extra.fireMultiplier = 1.3; }
  else if (terrain === 'mountain') { atk = troopType === 'archer' ? 1.15 : 1.05; def = .72; extra.ambushMultiplier = 1.25; }
  else if (terrain === 'water') { if (troopType === 'naval') { atk = 1.2; def = .8; } else { atk = .8; def = 1.15; } }
  else if (terrain === 'gate' && defender && intact) { atk = V3_GATE_COUNTER_MULTIPLIER; }
  else if (terrain === 'camp' && defender) { atk = 1.05; def = .82; moraleBonus = 5; }
  else if (terrain === 'plain' && troopType === 'mobile') { atk = 1.1; extra.chargeBonus = .1; }
  return { atk, def, atkMultiplier: atk, defMultiplier: def, moraleBonus, terrain, ...extra };
}

export interface TroopMatchup {
  relation: 'advantage' | 'disadvantage' | 'neutral';
  atkMultiplier: number;
  defMultiplier: number;
  label: string;
}

export function getTroopMatchup(attackerTroop: TroopType, defenderTroop: TroopType, distance = 1): TroopMatchup {
  if (attackerTroop === 'guard' && defenderTroop === 'mobile') return { relation: 'advantage', atkMultiplier: 1.2, defMultiplier: .85, label: '步克骑' };
  if (attackerTroop === 'mobile' && defenderTroop === 'archer') return { relation: 'advantage', atkMultiplier: 1.2, defMultiplier: distance === 1 ? .7 : 1, label: '骑突弓' };
  if (attackerTroop === 'archer' && defenderTroop === 'guard') return { relation: 'advantage', atkMultiplier: 1.15, defMultiplier: distance >= 2 ? 0 : 1, label: '弓压步' };
  if (attackerTroop === 'archer' && defenderTroop === 'naval') return { relation: 'advantage', atkMultiplier: 1.15, defMultiplier: distance >= 2 ? 0 : 1, label: '弓压水' };
  if (defenderTroop === 'guard' && attackerTroop === 'mobile') return { relation: 'disadvantage', atkMultiplier: .9, defMultiplier: 1, label: '骑受步制' };
  if (defenderTroop === 'mobile' && attackerTroop === 'archer') return { relation: 'disadvantage', atkMultiplier: .85, defMultiplier: 1, label: '弓受骑突' };
  if (attackerTroop === 'naval') return { relation: 'neutral', atkMultiplier: 1, defMultiplier: 1, label: '水军相持' };
  return { relation: 'neutral', atkMultiplier: 1, defMultiplier: 1, label: '兵种相持' };
}


function battleDraft(state: State) {
  const next = cloneState({ ...state, events: [] });
  for (const unit of next.battle?.units ?? []) {
    const casualties = normalizeUnitCasualties(unit);
    unit.troops = casualties.troops;
    unit.maxTroops = casualties.maxTroops;
    unit.woundedTroops = casualties.woundedTroops;
    unit.killedTroops = casualties.killedTroops;
  }
  return next;
}
export type BattleLossCause = 'combat' | 'fire' | 'attrition';
export function applyBattleLoss(unit: BattleUnit, requested: number, cause: BattleLossCause): number {
  const initialTroops = unit.initialTroops ?? unit.troops;
  const actualLoss = Math.max(0, Math.min(Math.floor(requested), unit.troops));
  if (actualLoss <= 0 || unit.eliminated) return 0;
  const woundedRate = cause === 'fire' ? 0.25 : 0.40;
  const woundedDelta = Math.min(actualLoss, Math.floor(actualLoss * woundedRate));
  unit.troops -= actualLoss;
  unit.woundedTroops += woundedDelta;
  unit.killedTroops += actualLoss - woundedDelta;
  if (cause !== 'attrition' && initialTroops > 0) {
    const drop = Math.floor((actualLoss * 40) / Math.max(1, initialTroops));
    unit.morale = Math.max(0, (unit.morale ?? 80) - drop);
  }
  return actualLoss;
}
function transitionApplied(state: State, next: State, events: SimEvent[]): Transition { next.step += 1; next.events = state.events.concat(events); return { outcome: 'applied', state: next, eventLog: events }; }

function tileKey({ x, y }: Point) { return `${x},${y}`; }

function shortestTileCosts(battle: Battle, actor: BattleUnit, troopType: TroopType, starts: Point[], budget: number, reverse = false) {
  const costsSeen = new Map(starts.map((point) => [tileKey(point), 0]));
  const queue = starts.map((point) => ({ point, cost: 0 }));
  while (queue.length > 0) {
    queue.sort((left, right) => left.cost - right.cost);
    const current = queue.shift()!;
    if (current.cost !== costsSeen.get(tileKey(current.point))) continue;
    const currentTile = getTile(battle, current.point.x, current.point.y);
    if (reverse && currentTile?.terrain === 'wall') continue;
    for (const point of adjacentPoints(current.point.x, current.point.y)) {
      const liveGate = battle.gates?.some((g) => g.x === point.x && g.y === point.y && g.gateHp > 0);
      if (liveGate && actor.factionId !== battle.defenderFactionId) continue;
      const tile = getTile(battle, point.x, point.y); if (!tile || tile.terrain === 'wall') continue;
      if (battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.factionId !== actor.factionId && unit.x === point.x && unit.y === point.y)) continue;
      // A reverse search pays the cost of entering the tile it just came from.
      const terrain = reverse ? currentTile!.terrain : tile.terrain;
      const total = current.cost + troopProfiles[troopType].terrainCosts[terrain];
      const key = tileKey(point);
      if (total > budget || (costsSeen.get(key) ?? Infinity) <= total) continue;
      costsSeen.set(key, total); queue.push({ point, cost: total });
    }
  }
  return costsSeen;
}

export function computeReachableTiles(state: State, unitId: string, toward?: Point): Point[] {
  const battle = getBattle(state); const actor = getUnit(state, unitId);
  if (!battle || !actor?.officerId || actor.troops <= 0 || actor.eliminated) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer) return [];
  const mount = state.equipment.find((item) => item.category === 'mount' && officer.equipmentIds.includes(item.id));
  const formation = activeFormation(battle, actor.factionId, battle.commanderIds?.[actor.factionId ?? '']);
  const formationMove = formation ? formationProfiles[formation].movement + (formation === 'arrow' && officer.troopType === 'mobile' && battle.round === 1 ? 1 : 0) : 0;
  const budget = Math.max(1, troopProfiles[officer.troopType].movement + formationMove + (mount?.movementModifier ?? 0) + resolveCombatModifiers(actor).movement);
  const steps = shortestTileCosts(battle, actor, officer.troopType, [actor], budget);
  const occupied = new Set(battle.units.filter((unit) => unit.troops > 0 && !unit.eliminated).map(tileKey));
  const gates = new Set((battle.gates ?? []).filter((gate) => gate.gateHp > 0).map(tileKey));
  const reachable = [...steps.keys()].filter((key) => !occupied.has(key)).map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x: x!, y: y! };
  }).filter((point) => !(gates.has(tileKey(point))
    && actor.factionId === battle.attackerFactionId
    || gates.has(tileKey(point)) && actor.factionId === battle.defenderFactionId
    && actor.maxTroops === undefined && actor.weaponDurability === undefined));
  if (!toward) return reachable;

  const range = troopProfiles[officer.troopType].attackRange;
  const approach = battle.tiles.filter((point) => point.terrain !== 'wall'
    && !(actor.factionId === battle.attackerFactionId && battle.gates?.some((gate) => gate.x === point.x && gate.y === point.y && gate.gateHp > 0))
    && manhattan(point, toward) >= 1 && manhattan(point, toward) <= range
    && (!occupied.has(tileKey(point)) || tileKey(point) === tileKey(actor)));
  const remaining = shortestTileCosts(battle, actor, officer.troopType, approach, Infinity, true);
  const costToGoal = (point: Point) => remaining.get(tileKey(point)) ?? Infinity;
  return reachable.filter((point) => costToGoal(point) < costToGoal(actor)).sort((a, b) => costToGoal(a) - costToGoal(b));
}

export function computeMovementPath(state: State, unitId: string, destination: Point): Point[] {
  const battle = getBattle(state); const actor = getUnit(state, unitId);
  if (!battle || !actor?.officerId || actor.troops <= 0 || actor.eliminated) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer) return [];
  if (actor.x === destination.x && actor.y === destination.y) return [{ x: actor.x, y: actor.y }];
  const mount = state.equipment.find((item) => item.category === 'mount' && officer.equipmentIds.includes(item.id));
  const formation = activeFormation(battle, actor.factionId, battle.commanderIds?.[actor.factionId ?? '']);
  const budget = Math.max(1, troopProfiles[officer.troopType].movement
    + (formation ? formationProfiles[formation].movement + (formation === 'arrow' && officer.troopType === 'mobile' && battle.round === 1 ? 1 : 0) : 0)
    + (mount?.movementModifier ?? 0) + resolveCombatModifiers(actor).movement);
  const reachable = computeReachableTiles(state, unitId);
  if (!reachable.some((point) => point.x === destination.x && point.y === destination.y)) return [];
  const costs = new Map([[tileKey(actor), 0]]);
  const previous = new Map<string, string>();
  const points = new Map([[tileKey(actor), actor as Point]]);
  const queue: Array<{ point: Point; cost: number }> = [{ point: actor, cost: 0 }];
  while (queue.length) {
    queue.sort((left, right) => left.cost - right.cost || left.point.y - right.point.y || left.point.x - right.point.x);
    const current = queue.shift()!; const currentKey = tileKey(current.point);
    if (current.cost !== costs.get(currentKey)) continue;
    if (current.point.x === destination.x && current.point.y === destination.y) break;
    for (const point of adjacentPoints(current.point.x, current.point.y).sort((left, right) => left.y - right.y || left.x - right.x)) {
      const tile = getTile(battle, point.x, point.y);
      if (!tile || tile.terrain === 'wall') continue;
      if (battle.gates?.some((gate) => gate.x === point.x && gate.y === point.y && gate.gateHp > 0)
        && actor.factionId !== battle.defenderFactionId) continue;
      if (battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.factionId !== actor.factionId && unit.x === point.x && unit.y === point.y)) continue;
      const nextCost = current.cost + troopProfiles[officer.troopType].terrainCosts[tile.terrain];
      const key = tileKey(point);
      if (nextCost > budget || (costs.get(key) ?? Infinity) <= nextCost) continue;
      costs.set(key, nextCost); previous.set(key, currentKey); points.set(key, point); queue.push({ point, cost: nextCost });
    }
  }
  const end = tileKey(destination);
  if (!costs.has(end)) return [];
  const path = [points.get(end)!]; let cursor = end;
  while (cursor !== tileKey(actor)) { cursor = previous.get(cursor)!; path.push(points.get(cursor)!); }
  return path.reverse();
}

function livingUnits(battle: Battle, factionId: string | null): BattleUnit[] { return battle.units.filter((item) => item.factionId === factionId && item.troops > 0 && !item.eliminated); }

/** Whether a faction has a connected retreat city through owned city edges. */
export function hasConnectedFriendlyCity(state: State, cityId: string, factionId: string | null): boolean {
  if (!factionId) return false;
  const owned = state.cities.filter((city) => city.factionId === factionId);
  const seen = new Set<string>([cityId]); const queue = [cityId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const city of owned) if (!seen.has(city.id) && city.edges.some((edgeId) => {
      const edge = state.edges.find((item) => item.id === edgeId); return edge?.from === current || edge?.to === current;
    })) { seen.add(city.id); queue.push(city.id); }
  }
  return [...seen].some((id) => id !== cityId);
}

export function resolveCaptureChance(state: State, battle: Battle, unit: BattleUnit, adjacentEnemies: number, defeatedInDuel = false) {
  const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
  if (!officer) return 0;
  const ruler = state.factions.some((faction) => faction.rulerOfficerId === officer.id);
  const losingLastCity = state.cities.filter((city) => city.factionId === unit.factionId).length <= 1;
  if (ruler && !losingLastCity) return 0;
  const retreatCity = unit.factionId === battle.attackerFactionId ? battle.sourceCityId : battle.targetCityId;
  const retreatBonus = hasConnectedFriendlyCity(state, retreatCity, unit.factionId) ? -8 : 15;
  return Math.max(5, Math.min(95, 20 + adjacentEnemies * 12 + ((unit.morale ?? 80) <= 20 ? 20 : 0) + (defeatedInDuel ? 25 : 0) + retreatBonus));
}

/** Resolve a zero troop unit exactly once. The caller supplies duel context when applicable. */
export function resolveZeroTroopUnits(state: State, defeatedInDuelUnitId?: string): SimEvent[] {
  const battle = state.battle;
  if (!battle) return [];
  const events: SimEvent[] = [];
  let changed = false;
  for (const unit of battle.units.filter((item) => item.troops <= 0 && !item.eliminated).sort((a, b) => a.id.localeCompare(b.id))) {
    changed = true;
    unit.troops = 0; unit.eliminated = true; unit.acted = true;
    const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
    const adjacentEnemies = battle.units.filter((other) => other.troops > 0 && !other.eliminated && other.factionId !== unit.factionId
      && Math.abs(other.x - unit.x) + Math.abs(other.y - unit.y) === 1).length;
    const captureChance = resolveCaptureChance(state, battle, unit, adjacentEnemies, defeatedInDuelUnitId === unit.id);
    let fate: BattleUnit['fate'] = 'routed';
    if (captureChance > 0) {
      const captureRoll = drawUint32(state.prng); state.prng = captureRoll.next;
      if (captureRoll.value % 100 < captureChance) fate = 'captured';
      else if (state.gameRules?.noBattleDeath === false) {
        const deathRoll = drawUint32(state.prng); state.prng = deathRoll.next;
        if (deathRoll.value % 100 < 5) fate = 'dead';
      }
    }
    unit.fate = fate;
    if (unit.officerId) {
      const moraleLoss = unit.officerId === battle.commanderIds?.[unit.factionId ?? ''] ? 15 : 8;
      for (const ally of battle.units) {
        if (ally.id !== unit.id && ally.factionId === unit.factionId && ally.troops > 0 && !ally.eliminated) {
          ally.morale = Math.max(0, (ally.morale ?? 80) - moraleLoss);
        }
      }
    }
    if (fate === 'captured') events.push(event(state, 'event-unit-captured', { unitId: unit.id, officerId: unit.officerId, factionId: unit.factionId, captureChance }));
    else if (fate === 'dead') events.push(event(state, 'event-unit-killed', { unitId: unit.id, officerId: unit.officerId, factionId: unit.factionId, cause: 'battle' }));
    else events.push(event(state, 'event-unit-routed', { unitId: unit.id, officerId: unit.officerId, factionId: unit.factionId }));
  }
  if (changed) events.push(...maybeSettle(state).events);
  return events;
}
function forceFactor(troops: number) { return troops <= 1 ? 0.03 : 0.05 + 0.95 * Math.sqrt(Math.min(1, troops / 600)); }
function equipmentBonus(state: State, unit: BattleUnit, field: 'martialModifier' | 'commandModifier' | 'defenseModifier') {
  const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
  return officer?.equipmentIds.reduce((sum, id) => sum + (state.equipment.find((item) => item.id === id)?.[field] ?? 0), 0) ?? 0;
}
export function computeChainAssists(state: State, attackerUnitId: string, defenderUnitId: string): string[] {
  const battle = state.battle;
  if (!battle) return [];
  const attacker = battle.units.find((unit) => unit.id === attackerUnitId);
  const defender = battle.units.find((unit) => unit.id === defenderUnitId);
  if (!attacker || !defender) return [];
  const rangeFor = (unit: BattleUnit) => {
    const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
    return attackRange(state, unit, officer?.troopType);
  };
  return battle.units.filter((unit) => unit.id !== attackerUnitId && unit.id !== defenderUnitId
    && unit.factionId === attacker.factionId && unit.troops > 0 && !unit.eliminated
    && (manhattan(unit, defender) === 1 || manhattan(unit, defender) <= rangeFor(unit) && (() => {
      const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
      return canRangedFireThroughWall(battle, { ...unit, troopType: officer?.troopType ?? 'guard' }, defender);
    })()))
    .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 2).map((unit) => unit.id);
}
function nationalStrikePlan(state: State, battle: Battle, attacker: BattleUnit, defender: BattleUnit, distance: number, isCounter = false) {
  const attackerOfficer = attacker.officerId ? state.officers.find((item) => item.id === attacker.officerId) : undefined;
  const defenderOfficer = defender.officerId ? state.officers.find((item) => item.id === defender.officerId) : undefined;
  const attackerType = attackerOfficer?.troopType ?? 'guard';
  const defenderType = defenderOfficer?.troopType ?? 'guard';
  const matrix: Record<TroopType, Record<TroopType, number>> = {
    guard: { guard: 1, mobile: .9, archer: 1.1, naval: .8 }, mobile: { guard: 1.1, mobile: 1, archer: 1.2, naval: .75 },
    archer: { guard: 1.1, mobile: .85, archer: 1, naval: .85 }, naval: { guard: .95, mobile: .9, archer: .9, naval: 1 },
  };
  const attackPower = (60 + ((attackerOfficer?.baseAttributes.martial ?? 20) + equipmentBonus(state, attacker, 'martialModifier')) * 1.15 + ((attackerOfficer?.baseAttributes.command ?? 20) + equipmentBonus(state, attacker, 'commandModifier')) * .55) * (1 + resolveCombatModifiers(attacker).attack);
  const defensePower = (30 + (defenderOfficer?.baseAttributes.defense ?? 10) * .50 + equipmentBonus(state, defender, 'defenseModifier') * .40) * (1 + resolveCombatModifiers(defender).defense);
  const moraleFactor = Math.max(.70, Math.min(1.20, .70 + (attacker.morale ?? 80) / 200));
  const terrain = getTile(battle, defender.x, defender.y)?.terrain ?? 'plain';
  const attackTerrain = getTile(battle, attacker.x, attacker.y)?.terrain ?? 'plain';
  const v3 = true;
  const attackerOwnCamp = attacker.factionId === battle.attackerFactionId && battle.attackerCamp?.x === attacker.x && battle.attackerCamp?.y === attacker.y;
  const defenderOwnCamp = defender.factionId === battle.defenderFactionId && battle.defenderCamp?.x === defender.x && battle.defenderCamp?.y === defender.y;
  const attackerGate = battle.gates?.some((gate) => gate.x === attacker.x && gate.y === attacker.y && gate.gateHp > 0) ?? false;
  const defenderGate = battle.gates?.some((gate) => gate.x === defender.x && gate.y === defender.y && gate.gateHp > 0) ?? false;
  const gateDefense = resolveGateDefense(battle, attacker, defender, defender);
  const terrainMods = v3
    ? getTerrainModifiers(attackerOwnCamp ? 'camp' : attackTerrain, attackerType, attacker.factionId === battle.attackerFactionId && attackerOwnCamp || attacker.factionId === battle.defenderFactionId && attackerGate, attackerGate)
    : { atk: 1, def: 1 };
  const defenderMods = v3
    ? getTerrainModifiers(defenderOwnCamp ? 'camp' : terrain, defenderType, defender.factionId === battle.defenderFactionId, defenderGate)
    : { atk: 1, def: terrain === 'mountain' ? .85 : terrain === 'forest' ? .90 : 1 };
  const terrainMult = v3 ? (attackerGate ? gateDefense.attackMultiplier : terrainMods.atk) : attackerType === 'naval' ? (terrain === 'water' ? 1.15 : .80) : attackerType === 'archer' && distance === 1 ? .75 : 1;
  const defenderTerrain = v3 ? defenderMods.def : terrain === 'mountain' ? .85 : terrain === 'forest' ? .90 : 1;
  const matchup = v3 ? getTroopMatchup(attackerType, defenderType, distance) : { atkMultiplier: matrix[attackerType][defenderType], defMultiplier: 1, relation: 'neutral' as const, label: '' };
  const wallCover = v3 ? gateDefense.wallCoverMultiplier * (hasWallBetween(battle, attacker, defender)
    && !wallFireExempt(battle, { ...attacker, troopType: attackerType }, attackerType, defender) && gateDefense.wallCoverMultiplier === 1 ? V3_WALL_COVER_MULTIPLIER : 1) : 1;
  const fortifiedMult = 1 - resolveCombatModifiers(defender).fortified;

  let modifier = 0;
  {
    const attackFormation = activeFormation(battle, attacker.factionId, battle.commanderIds?.[attacker.factionId ?? '']), defendFormation = activeFormation(battle, defender.factionId, battle.commanderIds?.[defender.factionId ?? '']);
    modifier += formationAttackBonus(attackFormation, defendFormation);
    if (defendFormation) modifier -= formationProfiles[defendFormation].defense;
    const attackTrait = attacker.officerId ? traitIdForOfficer(attacker.officerId) : undefined;
    const defendTrait = defender.officerId ? traitIdForOfficer(defender.officerId) : undefined;
    if (!isCounter && attackTrait === 'breakthrough' && !hasTriggeredTrait(battle.traitTriggers, attacker.officerId!, attackTrait)) modifier += 6;
    if (!isCounter && attackTrait === 'precision' && distance >= 2 && !hasTriggeredTrait(battle.traitTriggers, attacker.officerId!, attackTrait)) modifier += 6;
    if (!isCounter && attackTrait === 'strong-bow' && distance === 3 && !hasTriggeredTrait(battle.traitTriggers, attacker.officerId!, attackTrait)) modifier += 10;
    if (defendTrait === 'steadfast' && !hasTriggeredTrait(battle.traitTriggers, defender.officerId!, defendTrait)) modifier -= 6;
    if (defendTrait === 'tidewise' && terrain === 'water' && !hasTriggeredTrait(battle.traitTriggers, defender.officerId!, defendTrait)) modifier -= 8;
    const commanderId = battle.commanderIds?.[defender.factionId ?? ''];
    const tiger = defender.officerId === commanderId ? battle.units.filter((unit) => unit.id !== defender.id && unit.troops > 0 && unit.factionId === defender.factionId && unit.officerId
      && traitIdForOfficer(unit.officerId) === 'tiger-guard' && !hasTriggeredTrait(battle.traitTriggers, unit.officerId, 'tiger-guard')
      && manhattan(unit, defender) <= 1).sort((a,b)=>a.officerId!.localeCompare(b.officerId!))[0] : undefined;
    if (tiger) modifier -= 10;
    if (isCounter && attacker.officerId && attackTrait === 'rear-guard' && !hasTriggeredTrait(battle.traitTriggers, attacker.officerId, 'rear-guard')) modifier += 10;
    modifier = Math.max(-15, Math.min(15, modifier));
  }
  const attackerStarving = battle.attackerSupply === 0 && attacker.factionId === battle.attackerFactionId
    || battle.defenderSupply === 0 && attacker.factionId === battle.defenderFactionId;
  const defenderStarving = battle.attackerSupply === 0 && defender.factionId === battle.attackerFactionId
    || battle.defenderSupply === 0 && defender.factionId === battle.defenderFactionId;
  const assists = !isCounter ? computeChainAssists(state, attacker.id, defender.id) : [];
  const durabilityMult = (attacker.weaponDurability ?? attacker.maxDurability ?? 1) <= 0 ? .75 : 1;
  const raw = Math.floor(attackPower * durabilityMult * (attackerStarving ? V3_STARVATION_ATTACK_MULTIPLIER : 1) * forceFactor(attacker.troops) * moraleFactor * matchup.atkMultiplier * terrainMult * wallCover * defenderTerrain * gateDefense.damageMultiplier * fortifiedMult * (defenderStarving ? V3_STARVATION_DEFENSE_MULTIPLIER : 1) * (1 + assists.length * V3_ASSIST_DAMAGE_MULTIPLIER) * 100 / (100 + defensePower) * (1 + modifier / 100));
  return { rawDamage: raw, minDamage: Math.max(1, Math.min(defender.troops, raw - 3)), maxDamage: Math.max(1, Math.min(defender.troops, raw + 3)), chainAssists: assists, matchup };
}
export function computeNationalStrike(state: State, battle: Battle, attacker: BattleUnit, defender: BattleUnit, distance: number) {
  return nationalStrikePlan(state, battle, attacker, defender, distance);
}
function adjacentFriendlyCity(state: State, cityId: string, factionId: string | null) {
  if (!factionId) return undefined;
  const distance = new Map<string, number>([[cityId, 0]]), queue = [cityId];
  while (queue.length) {
    const currentId = queue.shift()!, current = state.cities.find((city) => city.id === currentId);
    for (const edgeId of current?.edges ?? []) {
      const edge = state.edges.find((item) => item.id === edgeId);
      const otherId = edge?.from === currentId ? edge.to : edge?.to === currentId ? edge.from : undefined;
      const other = otherId ? state.cities.find((city) => city.id === otherId) : undefined;
      if (!other || other.id === cityId || other.factionId !== factionId || distance.has(other.id)) continue;
      distance.set(other.id, distance.get(currentId)! + 1); queue.push(other.id);
    }
  }
  const id = [...distance].filter(([candidate]) => candidate !== cityId).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]?.[0];
  return state.cities.find((city) => city.id === id);
}
function connectedFriendlyRoute(state: State, fromCityId: string, targetCityId: string, factionId: string | null) {
  if (!factionId || state.cities.find((city) => city.id === targetCityId)?.factionId !== factionId) return false;
  const seen = new Set([fromCityId]), queue = [fromCityId];
  while (queue.length) {
    const currentId = queue.shift()!, current = state.cities.find((city) => city.id === currentId);
    for (const edgeId of current?.edges ?? []) {
      const edge = state.edges.find((item) => item.id === edgeId);
      const otherId = edge?.from === currentId ? edge.to : edge?.to === currentId ? edge.from : undefined;
      if (!otherId || seen.has(otherId) || otherId !== fromCityId && state.cities.find((city) => city.id === otherId)?.factionId !== factionId) continue;
      if (otherId === targetCityId) return true;
      seen.add(otherId); queue.push(otherId);
    }
  }
  return fromCityId === targetCityId;
}

function awardBattleExperience(state: State, battle: Battle, attackerWon: boolean, events: SimEvent[]) {
  const thresholds = [100, 200, 350, 500];
  const award = (unit: BattleUnit, source: 'participation' | 'victory') => {
    if (!unit.officerId || unit.troops <= 0) return;
    const key = `${battle.id}:${unit.officerId}:national`;
    if (state.awards.includes(key)) return;
    state.awards.push(key);
    const officer = state.officers.find((item) => item.id === unit.officerId);
    if (!officer) return;
    const oldLevel = officer.level;
    const expGain = Math.floor((unit.damageDealt ?? 0) / 4) + (source === 'victory' ? 40 : 10) + (unit.tacticSuccesses ?? 0) * 8;
    const result = applyExperienceGain(officer.experience, officer.level, expGain, thresholds, officer.baseAttributes.martial);
    officer.experience = result.experience; officer.level = result.level;
    if (!result.leveledUp) return;
    officer.baseAttributes.command += 1; officer.baseAttributes.martial += 1;
    if (officer.archetype === 'strategist') officer.baseAttributes.intellect += 1;
    else if ((officer.archetype as string) === 'governor' || officer.archetype === 'civil') officer.baseAttributes.politics = (officer.baseAttributes.politics ?? 0) + 1;
    else if (officer.archetype === 'ruler') officer.baseAttributes.charisma = (officer.baseAttributes.charisma ?? 0) + 1;
    else officer.baseAttributes.defense += 1;
    officer.troopLimit = officerCarryCap(officer);
    if (!officer.tacticIds.includes('tactic-disrupt')) officer.tacticIds.push('tactic-disrupt');
    if (result.level > oldLevel) events.push(event(state, 'event-upgrade-unlock', { officerId: officer.id }));
  };
  for (const unit of battle.units) {
    if (!unit.officerId || unit.troops <= 0) continue;
    award(unit, (attackerWon ? unit.factionId === battle.attackerFactionId : unit.factionId !== battle.attackerFactionId) ? 'victory' : 'participation');
  }
}

function lootCapturedCityEquipment(state: State, battle: Battle, target: City, defenders: BattleUnit[], events: SimEvent[]) {
  for (const item of state.equipment) if (item.ownerType === 'cityVault' && item.ownerCityId === target.id) item.ownerFactionId = battle.attackerFactionId;
  for (const unit of defenders) {
    const officer = state.officers.find((item) => item.id === unit.officerId);
    const equipmentId = officer?.status === 'captured' && officer.captorFactionId === battle.attackerFactionId ? officer.equipmentIds[0] : undefined;
    const item = equipmentId ? state.equipment.find((gear) => gear.id === equipmentId) : undefined;
    if (!officer || !equipmentId || !item) continue;
    officer.equipmentIds = officer.equipmentIds.filter((id) => id !== equipmentId);
    item.holderOfficerId = null; item.ownerType = 'cityVault'; item.ownerFactionId = battle.attackerFactionId; item.ownerCityId = target.id;
    events.push(event(state, 'event-equipment-looted', { equipmentId, fromOfficerId: officer.id, targetCityId: target.id, factionId: battle.attackerFactionId }));
  }
}

function resolveBattleDeaths(state: State, battle: Battle, events: SimEvent[]) {
  if (state.gameRules?.noBattleDeath !== false) return;
  for (const unit of battle.units) {
    if (!unit.officerId || unit.troops > 0 || unit.fate) continue;
    const officer = state.officers.find((item) => item.id === unit.officerId);
    if (!officer || officer.status === 'captured' || officer.status === 'dead') continue;
    const draw = drawUint32(state.prng); state.prng = draw.next;
    if (draw.value % 100 >= 5) continue;
    const city = officer.cityId ? state.cities.find((item) => item.id === officer.cityId) : undefined;
    if (city) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officer.id);
    for (const equipmentId of officer.equipmentIds) {
      const item = state.equipment.find((gear) => gear.id === equipmentId);
      if (item) { item.holderOfficerId = null; item.ownerType = city ? 'cityVault' : 'lost'; item.ownerCityId = city?.id ?? null; item.ownerFactionId = city?.factionId ?? null; }
    }
    officer.equipmentIds = []; officer.status = 'dead'; officer.cityId = null; officer.factionId = null; officer.expeditionUnitId = null; officer.captorFactionId = null; officer.troops = 0;
    events.push(event(state, 'event-officer-died', { officerId: officer.id, cause: 'battle' }));
  }
}

function settleCityAndOfficerPlacement(state: State, battle: Battle, target: City, source: City, attackerWon: boolean,
  defenderRetreatId: string | undefined, events: SimEvent[], attackerRetreatId?: string) {
  // Remove all battle officers from old rosters first, then rebuild reciprocal city assignments.
  const attackers = battle.units.filter((item) => item.factionId === battle.attackerFactionId);
  const defenders = battle.units.filter((item) => item.factionId !== battle.attackerFactionId);
  const creditGarrison = (preferred: City, factionId: string | null, amount: number) => {
    let remaining = Math.max(0, amount);
    const recipients = [preferred, ...state.cities.filter((city) => city.id !== preferred.id && city.factionId === factionId)];
    for (const city of recipients) {
      const credited = Math.min(remaining, Math.max(0, 10000 - city.garrison));
      city.garrison += credited; remaining -= credited;
      if (remaining <= 0) break;
    }
  };
  const moveOfficer = (unit: BattleUnit, cityId: string | null, status: Officer['status']) => {
    if (!unit.officerId) return;
    const officer = state.officers.find((item) => item.id === unit.officerId); if (!officer) return;
    const winnerFaction = attackerWon ? battle.attackerFactionId : battle.defenderFactionId;
    const captorWon = unit.fate === 'captured' && unit.factionId !== winnerFaction;
    if (unit.fate === 'retreated') {
      cityId = unit.retreatCityId ?? cityId;
      status = 'stationed';
    }
    if (unit.fate === 'dead') {
      officer.status = 'dead'; officer.factionId = null; officer.cityId = null; officer.expeditionUnitId = null; officer.captorFactionId = null; officer.troops = 0; officer.stamina = 0; officer.equipmentIds = [];
      return;
    }
    if (unit.fate === 'captured' && captorWon) { status = 'captured'; cityId = null; }
    officer.captorFactionId = status === 'captured' ? (unit.factionId === battle.attackerFactionId ? battle.defenderFactionId : battle.attackerFactionId) : null;
    officer.status = status === 'captured' && !officer.captorFactionId ? 'inactive' : status;
    if (officer.status === 'captured') events.push(event(state, 'event-prisoner-captured', { officerId: officer.id, factionId: officer.captorFactionId, cityId: target.id }));
    if (officer.status === 'inactive') officer.factionId = null;
    officer.cityId = cityId; officer.expeditionUnitId = null;
    const winnerFactionId = attackerWon ? battle.attackerFactionId : battle.defenderFactionId;
    const victorious = unit.factionId === winnerFactionId && unit.troops > 0 && !unit.eliminated;
    const recoveredTroops = victorious ? Math.max(0, unit.troops + unit.woundedTroops) : Math.max(0, unit.troops);
    const carryCap = officerCarryCap(officer);
    const overflow = victorious ? Math.max(0, recoveredTroops - carryCap) : 0;
    officer.troops = Math.min(carryCap, recoveredTroops); officer.stamina = Math.max(0, unit.stamina); officer.statusEffects = [];
    if (cityId) {
      const city = state.cities.find((item) => item.id === cityId);
      if (city && overflow) creditGarrison(city, officer.factionId, overflow);
      if (city && !city.stationedOfficers.includes(officer.id)) city.stationedOfficers.push(officer.id);
    }
  };
  for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => !battle.units.some((unit) => unit.officerId === id));
  if (attackerWon) {
    target.factionId = battle.attackerFactionId; target.defense = 0; target.fortified = false;
    const roll = drawUint32(state.prng); state.prng = roll.next;
    target.order = Math.max(0, (target.order ?? 50) - (10 + roll.value % 11)); target.cooldownMonths = 1;
    if (target.delegation) target.delegation = null;
    target.garrison = 0;
    for (const unit of attackers) {
      if (unit.fate === 'retreated') moveOfficer(unit, unit.retreatCityId ?? source.id, 'stationed');
      else if (unit.troops > 0) moveOfficer(unit, target.id, 'stationed');
      else if (source.factionId === battle.attackerFactionId) moveOfficer(unit, source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
    }
    for (const unit of defenders) if (unit.officerId) {
      const officer = state.officers.find((item) => item.id === unit.officerId);
      const retreat = unit.retreatCityId ? state.cities.find(({ id }) => id === unit.retreatCityId)
        : defenderRetreatId ? state.cities.find(({ id }) => id === defenderRetreatId) : officer ? adjacentFriendlyCity(state, target.id, officer.factionId) : undefined;
      moveOfficer(unit, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
    for (const officerId of [...target.stationedOfficers]) {
      const officer = state.officers.find((item) => item.id === officerId);
      if (!officer || officer.factionId === battle.attackerFactionId) continue;
      target.stationedOfficers = target.stationedOfficers.filter((id) => id !== officerId);
      const retreat = adjacentFriendlyCity(state, target.id, officer.factionId);
      const synthetic: BattleUnit = { id: `retreat-${officerId}`, officerId, factionId: officer.factionId, x: 0, y: 0,
        troops: officer.troops, woundedTroops: 0, killedTroops: 0, stamina: officer.stamina, acted: false, statusEffects: [] };
      if (defenderRetreatId) applyBattleLoss(synthetic, 15, 'attrition');
      moveOfficer(synthetic, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
  } else {
    for (const unit of attackers) {
      if (!attackerRetreatId) applyBattleLoss(unit, Math.ceil(unit.troops * .15), 'attrition');
      if (source.factionId === battle.attackerFactionId) moveOfficer(unit, attackerRetreatId ?? source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
    }
    for (const unit of defenders) if (unit.officerId) moveOfficer(unit, target.id, 'stationed');
    const neutral = defenders.find((item) => item.officerId === null);
    if (neutral) target.garrison = Math.max(0, neutral.troops + (!neutral.eliminated ? neutral.woundedTroops : 0));
  }
  if (!attackerWon) source.garrison = Math.max(0, source.garrison);
  return { attackers, defenders };
}

function settle(state: State, attackerWon: boolean, defenderRetreatId?: string, attackerRetreatId?: string,
  retreatContext?: { retreatedGarrison: number; garrisonAttrition: number }): { state: State; events: SimEvent[] } {
  const battle = state.battle;
  if (!battle) return { state, events: [] };
  const target = state.cities.find((city) => city.id === battle.targetCityId);
  const source = state.cities.find((city) => city.id === battle.sourceCityId);
  if (!target || !source) return { state, events: [] };
  const creditGarrison = (preferred: City, factionId: string | null, amount: number) => {
    let remaining = Math.max(0, amount);
    const recipients = [preferred, ...state.cities.filter((city) => city.id !== preferred.id && city.factionId === factionId)];
    for (const city of recipients) {
      const credited = Math.min(remaining, Math.max(0, 10000 - city.garrison));
      city.garrison += credited; remaining -= credited;
      if (remaining <= 0) break;
    }
  };
  const targetFoodBeforeSettlement = target.food;
  // Defender rations belong to the target city even when its side wins; burn losses already reduced this stock.
  if (battle.defenderSupplyInitial !== undefined) {
    target.food = Math.max(0, target.food - Math.max(0, battle.defenderFoodConsumed ?? 0));
  }
  if (attackerWon) {
    source.gold += battle.attackerCarriedGold ?? 0;
    source.food += battle.attackerSupply ?? 0;
  }
  const attackers = battle.units.filter((item) => item.factionId === battle.attackerFactionId);
  const defenders = battle.units.filter((item) => item.factionId !== battle.attackerFactionId);
  const remaining = (units: BattleUnit[]) => units.reduce((sum, unit) => sum + Math.max(0, unit.troops), 0);
  const ledger = battle.economyLedger ?? {
    preTotal: { troops: battle.units.reduce((sum, unit) => sum + (unit.initialTroops ?? unit.troops), 0) + target.garrison
      + (retreatContext?.retreatedGarrison ?? 0) + (retreatContext?.garrisonAttrition ?? 0),
      gold: target.gold + (battle.attackerCarriedGold ?? 0), food: targetFoodBeforeSettlement + (battle.attackerSupplyInitial ?? battle.attackerSupply ?? 0) },
    cityVault: { troops: target.garrison + (retreatContext?.retreatedGarrison ?? 0) + (retreatContext?.garrisonAttrition ?? 0), gold: target.gold, food: targetFoodBeforeSettlement },
    carried: { troops: battle.units.reduce((sum, unit) => sum + (unit.initialTroops ?? unit.troops), 0), gold: battle.attackerCarriedGold ?? 0, food: battle.attackerSupplyInitial ?? battle.attackerSupply ?? 0 },
    inBattleConsumed: { troops: 0, gold: 0, food: 0 }, winnerRecoveredWounded: { troops: 0, gold: 0, food: 0 }, spoils: { troops: 0, gold: 0, food: 0 },
    escapeLoss: { troops: 0, gold: 0, food: 0 }, postWinner: { troops: 0, gold: 0, food: 0 }, postLoserRetreated: { troops: 0, gold: 0, food: 0 }, conserved: false,
  };
  const winners = attackerWon ? attackers : defenders;
  const losers = attackerWon ? defenders : attackers;
  const garrisonSpoils = attackerWon && !retreatContext ? target.garrison : 0;
  const neutralSpoilsTroops = attackerWon && !defenderRetreatId ? defenders.filter((unit) => !unit.officerId).reduce((sum, unit) => sum + unit.troops, 0) : 0;
  const winnerWounded = winners.filter((unit) => unit.troops > 0 && !unit.eliminated).reduce((sum, unit) => sum + unit.woundedTroops, 0);
  const capturedLoserWounded = losers.filter((unit) => unit.fate === 'captured').reduce((sum, unit) => sum + unit.woundedTroops, 0);
  const neutralSpoilsWounded = attackerWon && !defenderRetreatId ? defenders.filter((unit) => !unit.officerId).reduce((sum, unit) => sum + unit.woundedTroops, 0) : 0;
  const escapedLoserWounded = battle.units.reduce((sum, unit) => sum + unit.woundedTroops, 0) - winnerWounded - capturedLoserWounded - neutralSpoilsWounded;
  const attackerFoodSpent = Math.max(0, (battle.attackerSupplyInitial ?? battle.attackerSupply ?? 0) - (battle.attackerSupply ?? 0));
  const defenderFoodSpent = Math.max(0, battle.defenderFoodConsumed ?? 0);
  ledger.inBattleConsumed = { troops: battle.units.reduce((sum, unit) => sum + unit.killedTroops, 0) + (retreatContext?.garrisonAttrition ?? 0), gold: 0, food: attackerFoodSpent + defenderFoodSpent };
  ledger.winnerRecoveredWounded = { troops: winnerWounded, gold: 0, food: 0 };
  ledger.spoils = attackerWon ? { troops: target.garrison + neutralSpoilsTroops + neutralSpoilsWounded + capturedLoserWounded, gold: target.gold, food: target.food }
    : { troops: capturedLoserWounded, gold: 0, food: 0 };
  ledger.postWinner = {
    troops: winners.reduce((sum, unit) => sum + unit.troops + (unit.troops > 0 && !unit.eliminated ? unit.woundedTroops : 0), 0) + target.garrison + capturedLoserWounded + neutralSpoilsTroops + neutralSpoilsWounded,
    gold: target.gold + (attackerWon ? (battle.attackerCarriedGold ?? 0) : 0),
    food: targetFoodBeforeSettlement - defenderFoodSpent + (attackerWon ? (battle.attackerSupply ?? 0) : 0),
  };
  ledger.postLoserRetreated = { troops: losers.filter((unit) => unit.officerId && unit.fate !== 'captured').reduce((sum, unit) => sum + unit.troops, 0)
    + (defenderRetreatId ? losers.filter((unit) => !unit.officerId).reduce((sum, unit) => sum + unit.troops, 0) : 0)
    + (retreatContext?.retreatedGarrison ?? 0), gold: 0, food: 0 };
  ledger.escapeLoss = {
    troops: escapedLoserWounded,
    gold: attackerWon ? 0 : (battle.attackerCarriedGold ?? 0),
    food: attackerWon ? 0 : (battle.attackerSupply ?? 0),
  };
  ledger.conserved = (['troops', 'gold', 'food'] as const).every((resource) => ledger.postWinner[resource] + ledger.postLoserRetreated[resource]
    + ledger.escapeLoss[resource] + ledger.inBattleConsumed[resource] === ledger.preTotal[resource]);
  battle.economyLedger = ledger;
  const events: SimEvent[] = [event(state, 'event-battle-settlement', {
    attackerWon, attackerFactionId: battle.attackerFactionId, defenderFactionId: battle.defenderFactionId,
    sourceCityId: source.id, targetCityId: target.id, battleType: battle.type,
    attackerLosses: battle.attackerInitialTroops === undefined ? null : Math.max(0, battle.attackerInitialTroops - remaining(attackers)),
    defenderLosses: battle.defenderInitialTroops === undefined ? null : Math.max(0, battle.defenderInitialTroops - remaining(defenders)),
    woundedAtEnd: battle.units.reduce((sum, unit) => sum + unit.woundedTroops, 0),
    killedAtEnd: battle.units.reduce((sum, unit) => sum + unit.killedTroops, 0),
    gateDefenseRemaining: battle.gateDefense,
    ledger: JSON.parse(JSON.stringify(ledger)),
  })];
  // Keep settlement ordering stable: ownership, XP, loot, deaths, then faction elimination checks.
  settleCityAndOfficerPlacement(state, battle, target, source, attackerWon, defenderRetreatId, events, attackerRetreatId);
  creditGarrison(target, attackerWon ? battle.attackerFactionId : battle.defenderFactionId,
    garrisonSpoils + neutralSpoilsTroops + neutralSpoilsWounded + capturedLoserWounded);
  events[0]!.woundedAtEnd = battle.units.reduce((sum, unit) => sum + unit.woundedTroops, 0);
  events[0]!.killedAtEnd = battle.units.reduce((sum, unit) => sum + unit.killedTroops, 0);
  events.push(event(state, 'event-battle-settled', { attackerWon, ledger: JSON.parse(JSON.stringify(ledger)) }));
  awardBattleExperience(state, battle, attackerWon, events);
  if (attackerWon) lootCapturedCityEquipment(state, battle, target, defenders, events);
  resolveBattleDeaths(state, battle, events);
  state.battle = null; state.phase = 'strategic'; state.lastRestorePoint = { kind: 'post-battle', month: state.month, step: state.step + 1 };
  state.undoState = null;
  events.push(...settleFactions(state));
  return { state, events };
}
export function settleBattle(state: State, attackerWon: boolean): State {
  if (!state.battle) return state;
  const result = settle(battleDraft(state), attackerWon);
  return transitionApplied(state, result.state, result.events).state;
}

export function maybeSettle(state: State): { settled: boolean; events: SimEvent[] } {
  const battle = state.battle; if (!battle) return { settled: false, events: [] };
  const defendersRemaining = battle.units.filter((item) => item.factionId !== battle.attackerFactionId && item.troops > 0 && !item.eliminated).length;
  const attackersRemaining = livingUnits(battle, battle.attackerFactionId).length;
  const attackerInCamp = livingUnits(battle, battle.attackerFactionId).some((unit) => unit.x === battle.defenderCamp?.x && unit.y === battle.defenderCamp?.y);
  const defenderInCamp = livingUnits(battle, battle.defenderFactionId).some((unit) => unit.x === battle.attackerCamp?.x && unit.y === battle.attackerCamp?.y);
  const gateBroken = !battle.gates?.length || battle.gates.some((gate) => gate.gateHp === 0);
  const attackerWon = defendersRemaining === 0 || attackerInCamp && gateBroken;
  const defenderWon = attackersRemaining === 0 || defenderInCamp;
  // A defeated siege wave is followed by the next reserve garrison while the
  // attackers are still alive. Keep the live battle snapshot as the carry-over.
  if (battle.type === 'siege' && defendersRemaining === 0 && attackersRemaining > 0
    && battle.defenderFactionId) {
    const target = state.cities.find((city) => city.id === battle.targetCityId);
    const excludedOfficerIds = battle.units.filter((unit) => unit.factionId === battle.defenderFactionId && unit.officerId)
      .map((unit) => unit.officerId!);
    const reserves = target?.stationedOfficers.map((id) => state.officers.find((officer) => officer.id === id))
      .filter((officer) => officer?.status === 'stationed' && officer.troops > 0 && !excludedOfficerIds.includes(officer.id)) ?? [];
    if (target && target.food > 0 && reserves.some(Boolean)) {
      const prep = {
        mode: 'wave' as const, controllingFactionId: battle.defenderFactionId,
        attackerFactionId: battle.attackerFactionId, defenderFactionId: battle.defenderFactionId,
        sourceCityId: battle.sourceCityId, targetCityId: battle.targetCityId, waveIndex: (battle.waveIndex ?? 1) + 1,
        selectedOfficerIds: reserves.filter((officer): officer is NonNullable<typeof officer> => Boolean(officer)).slice(0, 5).map((officer) => officer.id),
        commanderId: reserves[0]?.id ?? null, troopAllocations: {}, troopTypes: {}, carriedGold: battle.attackerCarriedGold ?? 0,
        supplyFood: battle.attackerSupply ?? 0, positions: {}, retreatCandidates: [], isIsolatedCity: true,
        excludedOfficerIds: [...new Set([...(state.prebattle?.excludedOfficerIds ?? []), ...excludedOfficerIds])],
        ledger: battle.economyLedger ?? state.prebattle?.ledger ?? { preTotal: { troops: 0, gold: 0, food: 0 }, cityVault: { troops: 0, gold: 0, food: 0 }, carried: { troops: 0, gold: 0, food: 0 }, inBattleConsumed: { troops: 0, gold: 0, food: 0 }, winnerRecoveredWounded: { troops: 0, gold: 0, food: 0 }, spoils: { troops: 0, gold: 0, food: 0 }, escapeLoss: { troops: 0, gold: 0, food: 0 }, postWinner: { troops: 0, gold: 0, food: 0 }, postLoserRetreated: { troops: 0, gold: 0, food: 0 }, conserved: false },
        priorBattleSnapshot: JSON.parse(JSON.stringify(battle)),
        expedition: { factionId: battle.attackerFactionId, sourceCityId: battle.sourceCityId, targetCityId: battle.targetCityId, commanderId: battle.units.find((unit) => unit.factionId === battle.attackerFactionId && unit.officerId)?.officerId ?? '', officerIds: [] },
      };
      state.battle = null; state.phase = 'prebattle'; state.prebattle = prep;
      return { settled: true, events: [event(state, 'event-siege-wave-ready', { targetCityId: target.id, waveIndex: prep.waveIndex, excludedOfficerIds: prep.excludedOfficerIds })] };
    }
  }
  if (attackerWon || defenderWon) {
    const settled = settle(state, attackerWon && !defenderWon); return { settled: true, events: settled.events };
  }
  return { settled: false, events: [] };
}

function gateBlocksMelee(battle: Battle, attacker: BattleUnit, defender: BattleUnit, distance: number) {
  return distance >= 2 && (battle.gates ?? []).some((gate) => gate.gateHp > 0
    && manhattan(attacker, gate) > 0 && manhattan(defender, gate) > 0
    && manhattan(attacker, gate) + manhattan(gate, defender) === distance);
}
function attackEligibilityReason(state: State, attacker: BattleUnit | undefined, defender: BattleUnit | undefined) {
  if (state.battle && attacker && defender) {
    const distance = manhattan(attacker, defender);
    const type = attacker.officerId ? state.officers.find(({ id }) => id === attacker.officerId)?.troopType : 'guard';
    if (type !== 'archer' && type !== 'naval' && gateBlocksMelee(state.battle, attacker, defender, distance)) return '城门未破，近战无法越门攻击';
  }
  return 'invalid attack';
}

function attackPlan(state: State, command: Extract<Command, { type: 'battleAttack' }>) {
  const battle = state.battle!;
  const attacker = getUnit(state, command.attackerUnitId); const defender = getUnit(state, command.defenderUnitId);
  const defendersRemaining = battle.units.some((item) => item.factionId !== battle.attackerFactionId && item.troops > 0 && !item.eliminated);
  const gateAttack = defendersRemaining && battle.type === 'siege' && battle.gateDefense > 0 && attacker?.factionId === battle.attackerFactionId && defender?.troops === 0;
  if (!attacker || !defender || attacker.troops <= 0 || attacker.eliminated || attacker.factionId !== battle.activeFactionId || defender.factionId === attacker.factionId || attacker.acted || (!gateAttack && (defender.troops <= 0 || defender.eliminated))) return null;
  const distance = manhattan(attacker, defender);
  if (distance < 1 || distance > attackRange(state, attacker)) return null;
  const attackerOfficer = attacker.officerId ? state.officers.find(({ id }) => id === attacker.officerId) : undefined;
  // V3 ranged fire crosses walls; the strike plan applies cover only to non-exempt attackers.
  if (!canRangedFireThroughWall(battle, { ...attacker, troopType: attackerOfficer?.troopType ?? 'guard' }, defender)) return null;
  const plan = nationalStrikePlan(state, battle, attacker, defender, distance);
  return { damage: plan.rawDamage, minDamage: plan.minDamage, maxDamage: plan.maxDamage, counter: 0 };
}

export function resolveAttackEligibility(state: State, attacker: BattleUnit, target: BattleUnit) {
  return attackPlan(state, { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: target.id });
}

function attackRange(state: State, unit: BattleUnit, troopTypeOverride?: TroopType) {
  const officer = state.officers.find(({ id }) => id === unit.officerId);
  const troopType = troopTypeOverride ?? officer?.troopType ?? 'guard';
  const base = troopType === 'archer' && officer?.id && traitIdForOfficer(officer.id) === 'strong-bow'
    ? 3 : troopProfiles[troopType].attackRange;
  return base;
}

function findUnmannedGateGuard(state: State, battle: Battle, gate: { x: number; y: number }, attacker: BattleUnit) {
  return battle.units.filter((unit) => unit.factionId === battle.defenderFactionId && unit.troops > 0 && !unit.eliminated && unit.id !== attacker.id).filter((unit) => {
    const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
    const range = attackRange(state, unit);
    return manhattan(unit, gate) === 1 || (range >= manhattan(unit, attacker) && canRangedFireThroughWall(battle, { ...unit, troopType: officer?.troopType ?? 'guard' }, attacker));
  }).sort((a, b) => (b.officerId ? derivedOfficerAttributes(state, b.officerId).martial : 0) - (a.officerId ? derivedOfficerAttributes(state, a.officerId).martial : 0) || a.id.localeCompare(b.id))[0];
}

function attack(state: State, command: Extract<Command, { type: 'battleAttack' }>): Transition {
  const next = battleDraft(state); const gateMatch = command.defenderUnitId.match(/^gate:(\d+),(\d+)$/);
  if (gateMatch && next.battle?.gates) {
    const attacker = getUnit(next, command.attackerUnitId); const gate = next.battle.gates.find((g) => g.x === Number(gateMatch[1]) && g.y === Number(gateMatch[2]));
    const gatekeeper = gate && next.battle.units.some((unit) => unit.factionId === next.battle!.defenderFactionId && unit.troops > 0 && !unit.eliminated && unit.x === gate.x && unit.y === gate.y);
    const defenders = next.battle.units.some((u) => u.factionId !== next.battle!.attackerFactionId && u.troops > 0 && !u.eliminated);
    const attackerType = attacker?.officerId ? next.officers.find(({ id }) => id === attacker.officerId)?.troopType : undefined;
    const distance = attacker ? manhattan(attacker, gate ?? attacker) : 0;
    if (!attacker || !gate || gatekeeper || !defenders || attacker.acted || attacker.troops <= 0 || attacker.eliminated || attacker.factionId !== next.battle.activeFactionId || attacker.factionId !== next.battle.attackerFactionId || gate.gateHp <= 0 || distance > attackRange(next, attacker)) return illegal(state, 'invalid gate attack');
    const roll = drawUint32(next.prng); next.prng = roll.next;
    const attrs = attacker.officerId ? derivedOfficerAttributes(next, attacker.officerId) : { martial: 20, command: 20 };
    const force = forceFactor(attacker.troops);
    const moraleFactor = Math.max(.70, Math.min(1.20, .70 + (attacker.morale ?? 80) / 200));
    const damage = Math.max(1, Math.min(gate.gateHp, Math.floor((60 + attrs.martial * 1.15 + attrs.command * .55) * force * moraleFactor * 100 / 130) + (roll.value % 7) - 3));
    gate.gateHp = Math.max(0, gate.gateHp - damage); if (gate.gateHp === 0) { const tile = getTile(next.battle, gate.x, gate.y); if (tile) { tile.terrain = 'plain'; tile.surface = 'stone'; tile.fuel = 0; tile.structure = 'rubble'; tile.burnState = 'dry'; tile.ttl = 0; tile.bornRound = null; tile.rootId = null; tile.spent = false; tile.wetThrough = null; tile.hasWarehouse = false; tile.warehouseDetonated = false; } } next.battle.gateDefense = next.battle.gates.reduce((sum, g) => sum + g.gateHp, 0); attacker.acted = true; attacker.damageDealt = (attacker.damageDealt ?? 0) + damage; attacker.weaponDurability = Math.max(0, (attacker.weaponDurability ?? attacker.maxDurability ?? 1) - 1);
    const counterEvents: SimEvent[] = [];
    if (gate.gateHp > 0) {
      const guard = findUnmannedGateGuard(next, next.battle, gate, attacker);
      if (guard) {
        const guardPlan = nationalStrikePlan(next, next.battle, guard, attacker, manhattan(guard, attacker), true);
        const volley = Math.max(1, Math.min(attacker.troops, Math.floor(guardPlan.rawDamage * V3_UNMANNED_GATE_VOLLEY_MULTIPLIER)));
        applyBattleLoss(attacker, volley, 'combat');
        guard.weaponDurability = Math.max(0, (guard.weaponDurability ?? guard.maxDurability ?? 1) - 1);
        counterEvents.push(event(state, 'event-gate-defense-counter', { unitId: guard.id, attackerUnitId: attacker.id, damage: volley }));
      }
    }
    const eliminationEvents = resolveZeroTroopUnits(next);
    const events = [event(state, 'event-attack-resolve', { damage, gate: command.defenderUnitId }), ...counterEvents, ...eliminationEvents, ...maybeSettle(next).events];
    return transitionApplied(state, next, events);
  }
  const sourceAttacker = getUnit(state, command.attackerUnitId); const sourceDefender = getUnit(state, command.defenderUnitId);
  const plan = sourceAttacker && sourceDefender ? resolveAttackEligibility(state, sourceAttacker, sourceDefender) : null; if (!plan) return illegal(state, attackEligibilityReason(state, sourceAttacker, sourceDefender));
  const attacker = getUnit(next, command.attackerUnitId)!; const defender = getUnit(next, command.defenderUnitId)!;
  const distance = manhattan(attacker, defender);
  const roll = drawUint32(next.prng); next.prng = roll.next;
  const chainAssists = computeChainAssists(next, attacker.id, defender.id);
  if (chainAssists.length && defender.troops > 0) defender.morale = Math.max(0, (defender.morale ?? 80) - chainAssists.length * 4);
  const damage = Math.max(1, Math.min(defender.troops, plan.damage + (roll.value % 7) - 3));
  applyBattleLoss(defender, damage, 'combat'); attacker.acted = true; attacker.damageDealt = (attacker.damageDealt ?? 0) + damage;
  attacker.weaponDurability = Math.max(0, (attacker.weaponDurability ?? attacker.maxDurability ?? 1) - 1);
  const guardedGate = next.battle?.gates?.find((gate) => gate.x === defender.x && gate.y === defender.y && gate.gateHp > 0);
  if (guardedGate && distance === 1) {
    const splash = Math.max(4, Math.floor(damage * V3_GATE_SPLASH_MULTIPLIER));
    guardedGate.gateHp = Math.max(0, guardedGate.gateHp - splash);
    next.battle!.gateDefense = next.battle!.gates!.reduce((sum, gate) => sum + gate.gateHp, 0);
    if (guardedGate.gateHp === 0) {
      const tile = getTile(next.battle!, guardedGate.x, guardedGate.y);
      if (tile) tile.terrain = 'plain';
    }
  }
  const eliminationEvents = resolveZeroTroopUnits(next);
  if (!next.battle) return transitionApplied(state, next, [event(state, 'event-attack-resolve', { damage, chainAssists }), ...eliminationEvents]);
  if (next.battle) {
    const attackTrait = attacker.officerId ? traitIdForOfficer(attacker.officerId) : undefined;
    if (attacker.officerId && (attackTrait === 'breakthrough' || attackTrait === 'precision' && distance >= 2 || attackTrait === 'strong-bow' && distance === 3)) next.battle.traitTriggers = markTraitTriggered(next.battle.traitTriggers, attacker.officerId, attackTrait);
    const defendTrait = defender.officerId ? traitIdForOfficer(defender.officerId) : undefined;
    if (defender.officerId && (defendTrait === 'steadfast' || defendTrait === 'tidewise' && getTile(next.battle, defender.x, defender.y)?.terrain === 'water')) next.battle.traitTriggers = markTraitTriggered(next.battle.traitTriggers, defender.officerId, defendTrait);
    if (defender.officerId === next.battle.commanderIds?.[defender.factionId ?? '']) {
      const tiger = next.battle.units.filter((unit) => unit.id !== defender.id && unit.troops > 0 && !unit.eliminated && unit.factionId === defender.factionId && unit.officerId
        && traitIdForOfficer(unit.officerId) === 'tiger-guard' && !hasTriggeredTrait(next.battle!.traitTriggers, unit.officerId, 'tiger-guard') && manhattan(unit, defender) <= 1)
        .sort((a,b)=>a.officerId!.localeCompare(b.officerId!))[0];
      if (tiger?.officerId) next.battle.traitTriggers = markTraitTriggered(next.battle.traitTriggers, tiger.officerId, 'tiger-guard');
    }
  }
  if (defender.troops > 0 && distance <= attackRange(next, defender)) {
    const defenderOfficer = defender.officerId ? next.officers.find(({ id }) => id === defender.officerId) : undefined;
      if (!(defenderOfficer && distance > 1 && !canRangedFireThroughWall(next.battle!, { ...defender, troopType: defenderOfficer.troopType }, attacker))) {
      const counterPlan = nationalStrikePlan(next, next.battle!, defender, attacker, distance, true);
      const rearGuard = defender.officerId && traitIdForOfficer(defender.officerId) === 'rear-guard'
        && !hasTriggeredTrait(next.battle!.traitTriggers, defender.officerId, 'rear-guard');
      const counter = Math.max(1, Math.min(attacker.troops, Math.floor(counterPlan.rawDamage * .60)));
      if (rearGuard && defender.officerId) next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, defender.officerId, 'rear-guard');
      applyBattleLoss(attacker, counter, 'combat');
      defender.damageDealt = (defender.damageDealt ?? 0) + counter;
      defender.weaponDurability = Math.max(0, (defender.weaponDurability ?? defender.maxDurability ?? 1) - 1);
    }
  }
  const counterEliminationEvents = resolveZeroTroopUnits(next);
  if (!next.battle) return transitionApplied(state, next, [event(state, 'event-attack-resolve', { damage, chainAssists }), ...eliminationEvents, ...counterEliminationEvents]);
  const events: SimEvent[] = [event(state, 'event-attack-resolve', { damage, chainAssists }), ...eliminationEvents, ...counterEliminationEvents];
  events.push(...maybeSettle(next).events);
  return transitionApplied(state, next, events);
}

function tacticPlan(state: State, command: Extract<Command, { type: 'battleUseTactic' }>) {
  const battle = state.battle!;
  const actor = getUnit(state, command.unitId); const target = command.targetUnitId ? getUnit(state, command.targetUnitId) : undefined;
  const data = state.tactics.find((item) => item.id === command.tacticId);
  const officer = state.officers.find(({ id }) => id === actor?.officerId);
  if (!actor || !target || !data || !officer || actor.troops <= 0 || actor.eliminated
    || (target.troops <= 0 && command.tacticId !== 'tactic-heal') || (target.eliminated && command.tacticId !== 'tactic-heal')
    || actor.acted || actor.factionId !== battle.activeFactionId || actor.stamina < data.staminaCost || manhattan(actor, target) > data.range) return { reason: 'invalid tactic' } as const;
  if (!officer.tacticIds.includes(data.id) || (data.category === 'control') === (target.factionId === actor.factionId)) return { reason: 'invalid tactic target' } as const;
  const targetOfficer = state.officers.find(({ id }) => id === target.officerId);
  const distance = manhattan(actor, target);
  const terrain = getTile(battle, target.x, target.y)?.terrain;
  const odds = computeTacticOdds(state, actor, { target, targetPoint: { x: target.x, y: target.y }, tacticId: data.id });
  const chance = odds.chance;
  {
    const tier = tacticTierForIntellect(officer.baseAttributes.intellect);
    const required: Record<string, number> = { 'tactic-fire': 1, 'tactic-disrupt': 1, 'tactic-rally': 1, 'tactic-repair': 1, 'tactic-flood': 2, 'tactic-ambush': 2, 'tactic-rockfall': 2, 'tactic-feint': 2, 'tactic-heal': 2 };
    if (tier < (required[data.id] ?? 1)) return { reason: 'insufficient tactic tier' } as const;
    if (data.id === 'tactic-rockfall' && terrain !== 'mountain' || data.id === 'tactic-ambush' && terrain !== 'mountain' && terrain !== 'forest') return { reason: 'invalid tactic terrain' } as const;
    if (data.id === 'tactic-heal') {
      const normalized = normalizeUnitCasualties(target);
      const maxTroops = normalized.maxTroops;
      const hasMedkit = Boolean(actor.officerId && state.officers.find(({ id }) => id === actor.officerId)?.equipmentIds.some((id) => state.equipment.find((item) => item.id === id)?.category === 'aid'));
      const rawCap = Math.min(Math.ceil(maxTroops * (hasMedkit || actor.officerId === 'officer-096' ? .15 : .10)), 80);
      const recovered = Math.min(rawCap, normalized.woundedTroops, Math.max(0, maxTroops - normalized.troops));
      if (target.eliminated || normalized.troops <= 0 || normalized.woundedTroops <= 0 || recovered <= 0) return { reason: 'no wounded troops' } as const;
    }
    if (data.id === 'tactic-rally' && target.stamina >= 100 && (target.morale ?? 80) >= 100 && target.statusEffects.some((status) => status.kind === 'rallied')) return { reason: 'target already rallied' } as const;
    if (data.id === 'tactic-repair' && target.statusEffects.some((status) => status.kind === 'fortified') && !(battle.type === 'siege' && actor.factionId === battle.defenderFactionId && (battle.gates ?? []).some((gate) => gate.gateHp < gate.maxGateHp && manhattan(actor, gate) <= 2))) return { reason: 'target already fortified' } as const;
  }
  const damage = (roll: number) => computeTacticDamage(data.id, target.troops, terrain ?? 'plain', roll);
  return { chance, damage, data, duration: data.id === 'tactic-ambush' ? 1 : 2 } as const;
}

function tactic(state: State, command: Extract<Command, { type: 'battleUseTactic' }>): Transition {
  if (!command.targetUnitId) return illegal(state,'missing tactic target');
  const plan = tacticPlan(state, command); if ('reason' in plan) return illegal(state, plan.reason);
  const next = battleDraft(state); const actor = getUnit(next, command.unitId)!; const target = getUnit(next, command.targetUnitId)!;
  const draw = drawUint32(next.prng); next.prng = draw.next; const success = draw.value % 100 < plan.chance;
  actor.stamina -= plan.data.staminaCost; actor.acted = true;
  next.officers.find(({ id }) => id === actor.officerId)!.stamina = actor.stamina;
  const damage = success && plan.data.id !== 'tactic-heal' ? plan.damage((draw.value >>> 8) % 100) : 0;
  let recovered = 0;
  let tacticEliminationEvents: SimEvent[] = [];
  if (plan.data.category === 'control' && target.officerId && traitIdForOfficer(target.officerId) === 'foresight'
    && !hasTriggeredTrait(next.battle!.traitTriggers, target.officerId, 'foresight')) next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, target.officerId, 'foresight');
  if (actor.officerId) {
    const trait = traitIdForOfficer(actor.officerId);
    if (trait === 'stratagem' && plan.data.id === 'tactic-ambush' || trait === 'red-flame' && plan.data.id === 'tactic-fire'
      && (getTile(next.battle!, target.x, target.y)?.terrain === 'forest' || getTile(next.battle!, target.x, target.y)?.surface === 'grass' || (getTile(next.battle!, target.x, target.y)?.fuel ?? 0) === 3)) next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, actor.officerId, trait);
  }
  const v3FireEvents: SimEvent[] = [];
  if (success) {
    actor.tacticSuccesses = (actor.tacticSuccesses ?? 0) + 1;
    if (plan.data.id !== 'tactic-heal') applyBattleLoss(target, damage, 'combat');
    tacticEliminationEvents = resolveZeroTroopUnits(next);
    if (!next.battle) return transitionApplied(state, next, [event(state, 'event-tactic-resolve', { success, damage }), ...tacticEliminationEvents]);
    const kind = plan.data.effect ?? (plan.data.category === 'control' ? 'disrupted' : 'rallied');
    const effect = { kind, remainingRounds: plan.duration };
    if (kind === 'rallied') {
      target.stamina = Math.min(100, target.stamina + 30);
      target.morale = Math.min(100, (target.morale ?? 80) + 15);
      target.statusEffects = [...target.statusEffects.filter((status) => status.kind !== kind), effect];
      if (actor.officerId && traitIdForOfficer(actor.officerId) === 'pacify' && !hasTriggeredTrait(next.battle!.traitTriggers, actor.officerId, 'pacify')) {
        for (const ally of next.battle!.units.filter((unit) => unit.factionId === actor.factionId && unit.id !== target.id
          && unit.troops > 0 && manhattan(unit, target) === 1)
          .sort((a,b)=>a.id.localeCompare(b.id))) {
          ally.morale = Math.min(100, (ally.morale ?? 80) + 4);
        }
        next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, actor.officerId, 'pacify');
      }
    }

    else target.statusEffects = [...target.statusEffects.filter((status) => status.kind !== kind), effect];
    if (plan.data.id === 'tactic-heal') {
      const normalized = normalizeUnitCasualties(target);
      const maxTroops = normalized.maxTroops;
      const hasMedkit = Boolean(actor.officerId && next.officers.find(({ id }) => id === actor.officerId)?.equipmentIds.some((id) => next.equipment.find((item) => item.id === id)?.category === 'aid'));
      const hasBoost = actor.officerId === 'officer-096' || hasMedkit;
      const rawCap = Math.min(Math.ceil(maxTroops * (hasBoost ? .15 : .10)), 80);
      recovered = Math.min(rawCap, normalized.woundedTroops, Math.max(0, maxTroops - normalized.troops));
      target.troops += recovered;
      target.woundedTroops -= recovered;
      if (actor.officerId && traitIdForOfficer(actor.officerId) === 'rejuvenate'
        && !hasTriggeredTrait(next.battle!.traitTriggers, actor.officerId, 'rejuvenate')) {
        target.statusEffects = target.statusEffects.filter((effect) => effect.kind !== 'disrupted');
        next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, actor.officerId, 'rejuvenate');
      }
    }
    if (plan.data.id === 'tactic-feint') {
      const feintRoll = drawUint32(next.prng); next.prng = feintRoll.next;
      if (target.morale !== undefined) target.morale = Math.max(0, target.morale - (15 + (feintRoll.value % 11)));
      const dx = Math.sign(target.x - actor.x); const dy = Math.sign(target.y - actor.y); const nx = target.x + dx; const ny = target.y + dy;
      const destination = getTile(next.battle!, nx, ny);
      const blockedGate = next.battle!.gates?.some((gate) => gate.x === nx && gate.y === ny && gate.gateHp > 0);
      if (destination && destination.terrain !== 'wall' && !blockedGate && !next.battle!.units.some((unit) => unit !== target && unit.troops > 0 && !unit.eliminated && unit.x === nx && unit.y === ny)) { target.x = nx; target.y = ny; }
    }
    if (plan.data.id === 'tactic-ambush' && target.morale !== undefined) target.morale = Math.max(0, target.morale - 10);
    if (plan.data.id === 'tactic-flood') {
      const quenchEvent = wetV3FloodLanding(next, { x: target.x, y: target.y }, actor.id);
      if (quenchEvent) v3FireEvents.push(quenchEvent);
      const dx = Math.sign(target.x - actor.x); const dy = Math.sign(target.y - actor.y); const nx = target.x + dx; const ny = target.y + dy;
      const destination = getTile(next.battle!, nx, ny);
      const blockedGate = next.battle!.gates?.some((gate) => gate.x === nx && gate.y === ny && gate.gateHp > 0);
      if (destination && destination.terrain !== 'wall' && !blockedGate && !next.battle!.units.some((unit) => unit !== target && unit.troops > 0 && !unit.eliminated && unit.x === nx && unit.y === ny)) { target.x = nx; target.y = ny; }
    }
    if (plan.data.id === 'tactic-repair' && next.battle!.type === 'siege' && actor.factionId === next.battle!.defenderFactionId) {
      const nearby = next.battle!.gates?.find((gate) => manhattan(actor, gate) <= 2 && gate.gateHp > 0 && gate.gateHp < gate.maxGateHp);
      if (nearby) {
        const repairBonus = actor.officerId && traitIdForOfficer(actor.officerId) === 'hold-city'
          && !hasTriggeredTrait(next.battle!.traitTriggers, actor.officerId, 'hold-city') ? 6 : 0;
        nearby.gateHp = Math.min(nearby.maxGateHp, nearby.gateHp + 10 + repairBonus);
        if (repairBonus && actor.officerId) next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, actor.officerId, 'hold-city');
      }
      next.battle!.gateDefense = next.battle!.gates?.reduce((sum, gate) => sum + gate.gateHp, 0) ?? next.battle!.gateDefense;
    }

  }
  const events: SimEvent[] = success ? [] : [event(state, 'event-legal-attempt-failed')];
  events.push(...v3FireEvents);
  events.push(...tacticEliminationEvents);
  events.push(event(state, 'event-tactic-resolve', { success, damage, ...(plan.data.id === 'tactic-heal' ? { unitId: target.id, targetUnitId: target.id, tacticId: plan.data.id, recovered, woundedTroops: target.woundedTroops, killedTroops: target.killedTroops } : {}) }));
  events.push(...maybeSettle(next).events);
  return transitionApplied(state, next, events);
}

function itemPlan(state: State, command: Extract<Command, { type: 'battleUseItem' }>) {
  const battle = state.battle;
  const unit = getUnit(state, command.unitId);
  if (!battle || (command.itemKind && command.itemKind !== 'medicine') || !unit || unit.factionId !== battle.activeFactionId || unit.troops <= 0 || unit.eliminated || unit.acted || (unit.healingItems ?? 0) <= 0) return { reason: 'invalid item use' } as const;
  const normalized = normalizeUnitCasualties(unit);
  const maxTroops = normalized.maxTroops;
  const rawHealCap = Math.min(Math.max(0, maxTroops - normalized.troops), Math.max(35, Math.ceil(maxTroops * .28)));
  const recovered = Math.min(rawHealCap, normalized.woundedTroops, Math.max(0, maxTroops - normalized.troops));
  if (unit.eliminated || normalized.troops <= 0 || normalized.woundedTroops <= 0 || recovered <= 0) return { reason: 'no wounded troops' } as const;
  return { maxTroops, recovered } as const;
}

function useBattleItem(state: State, command: Extract<Command, { type: 'battleUseItem' }>): Transition {
  const plan = itemPlan(state, command);
  if ('reason' in plan) return illegal(state, plan.reason);
  const next = battleDraft(state); const unit = getUnit(next, command.unitId)!;
  const before = { troops: unit.troops, stamina: unit.stamina, healingItems: unit.healingItems ?? 0 };
  unit.healingItems = Math.max(0, (unit.healingItems ?? 0) - 1);
  unit.troops += plan.recovered;
  unit.woundedTroops -= plan.recovered;
  unit.stamina = Math.min(100, unit.stamina + 20);
  if (unit.officerId) { const officer = next.officers.find((item) => item.id === unit.officerId); if (officer) officer.stamina = unit.stamina; }
  unit.statusEffects = unit.statusEffects.filter((effect) => effect.kind !== 'disrupted' && effect.kind !== 'slowed');
  unit.acted = true;
  const after = { troops: unit.troops, stamina: unit.stamina, healingItems: unit.healingItems };
  return transitionApplied(state, next, [event(state, 'event-item-use', { unitId: unit.id, itemKind: command.itemKind ?? 'medicine', before, after, amount: plan.recovered, recovered: plan.recovered, woundedTroops: unit.woundedTroops, killedTroops: unit.killedTroops, healingItems: unit.healingItems, maxHealingItems: unit.maxHealingItems })]);
}

function duelChallengeValid(state: State, battle: Battle, challenger?: BattleUnit, challenged?: BattleUnit) {
  if (!challenger || !challenged || challenger.eliminated || challenged.eliminated || !challenger.officerId || !challenged.officerId) return false;
  return canTriggerDuel(battle, challenger, challenged, derivedOfficerAttributes(state, challenger.officerId).martial, derivedOfficerAttributes(state, challenged.officerId).martial);
}

function duelOffer(state: State, command: Extract<Command, { type: 'battleChallengeDuel' }>): Transition {
  const battle = getBattle(state); const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
  if (!battle || !duelChallengeValid(state, battle, challenger, challenged)) return illegal(state, 'invalid duel');
  const next = battleDraft(state); next.battle!.pendingDuel = { challengerUnitId: command.challengerUnitId, challengedUnitId: command.challengedUnitId }; return transitionApplied(state, next, [event(state, 'event-duel-offer')]);
}
function duelResponse(state: State, command: Extract<Command, { type: 'battleRespondDuel' }>): Transition {
  const battle = getBattle(state); if (!battle?.pendingDuel) return illegal(state, 'no pending duel');
  const pending = battle.pendingDuel; const next = battleDraft(state); const challenger = getUnit(next, pending.challengerUnitId); const challenged = getUnit(next, pending.challengedUnitId);
  if (!next.battle || !challenger || !challenged) return illegal(state, 'invalid duel state'); challenger.acted = true;
  if (command.response === 'decline') {
    for (const unit of next.battle.units.filter((item) => item.factionId === challenged.factionId)) unit.morale = Math.max(0, (unit.morale ?? 80) - 8);
    next.battle.duelDeclinedFactions = [...new Set([...(next.battle.duelDeclinedFactions ?? []), challenged.factionId ?? ''])];
    next.battle.pendingDuel = null;
    return transitionApplied(state, next, [event(state, 'event-duel-outcome', { result: 'declined', moralePenalty: 8 }), ...maybeSettle(next).events]);
  }
  const cMartial = challenger.officerId ? derivedOfficerAttributes(next, challenger.officerId).martial : 0;
  const dMartial = challenged.officerId ? derivedOfficerAttributes(next, challenged.officerId).martial : 0;
  next.battle.activeDuel = { round: 1, maxRounds: 10, challengerId: challenger.id, defenderId: challenged.id, challengerStamina: 100, defenderStamina: 100, challengerHp: 100, defenderHp: 100, challengerMartial: cMartial, defenderMartial: dMartial, log: [], status: 'active', winnerUnitId: null };
  next.battle.pendingDuel = null;
  return transitionApplied(state, next, [event(state, 'event-duel-start', { challengerId: challenger.id, defenderId: challenged.id })]);
}

function duelAction(state: State, command: Extract<Command, { type: 'duelAction' }>): Transition {
  const battle = state.battle; const duel = battle?.activeDuel;
  if (!battle || !duel || duel.status !== 'active') return illegal(state, 'invalid duel state');
  if (command.factionId !== battle.units.find((unit) => unit.id === duel.challengerId)?.factionId && command.factionId !== battle.units.find((unit) => unit.id === duel.defenderId)?.factionId) return illegal(state, 'invalid duel faction');
  const next = battleDraft(state); const current = next.battle!.activeDuel!;
  const options: DuelAction[] = ['steady', 'strike', 'guard', 'retreat'];
  const round = (duelState: typeof current) => {
    const draws = [] as number[];
    for (let index = 0; index < 5; index += 1) { const draw = drawUint32(next.prng); next.prng = draw.next; draws.push(draw.value); }
    const opponent = options[draws[0]! % options.length]!;
    return { state: resolveDuelRound(duelState, command.action, opponent, draws[1], draws[2], draws[3], draws[4], draws[0]), opponent };
  };
  let duelOpponent = options[0]!;
  const firstRound = round(current); duelOpponent = firstRound.opponent;
  let updated = firstRound.state;
  // FE-style duels keep the theater open after a single steady exchange;
  // players can inspect the round and choose to resolve the remaining bout.
  if (command.action === 'steady' && !command.skipToEnd && updated.status === 'resolved') {
    updated = { ...updated, status: 'active', winnerUnitId: null, round: Math.min(updated.round + 1, updated.maxRounds) };
  }
  while (command.skipToEnd && updated.status === 'active') { const nextRound = round(updated); duelOpponent = nextRound.opponent; updated = nextRound.state; }
  next.battle!.activeDuel = updated;
  const duelEliminationEvents: SimEvent[] = [];
  if (updated.status === 'resolved') {
    const winner = updated.winnerUnitId; const loser = winner ? (winner === updated.challengerId ? updated.defenderId : updated.challengerId) : null;
    const winnerUnit = next.battle!.units.find((unit) => unit.id === winner); const loserUnit = next.battle!.units.find((unit) => unit.id === loser);
    if (winnerUnit && loserUnit) {
      const lossRoll = drawUint32(next.prng); next.prng = lossRoll.next;
      const lossPct = 25 + (lossRoll.value % 16);
      applyBattleLoss(loserUnit, Math.floor(loserUnit.troops * lossPct / 100), 'combat');
      duelEliminationEvents.push(...resolveZeroTroopUnits(next, loserUnit.id));
      if (!next.battle) return transitionApplied(state, next, [event(state, 'event-duel-action', { action: command.action, opponent: duelOpponent, round: updated.round, status: updated.status }), ...duelEliminationEvents]);
      for (const unit of next.battle!.units.filter((item) => item.factionId === loserUnit.factionId)) unit.morale = Math.max(0, (unit.morale ?? 80) - 20);
      for (const unit of next.battle!.units.filter((item) => item.factionId === winnerUnit.factionId)) unit.morale = Math.min(100, (unit.morale ?? 80) + 15);
      const winnerOfficer = winnerUnit.officerId ? traitIdForOfficer(winnerUnit.officerId) : undefined;
      if (winnerUnit.officerId && winnerOfficer === 'awe'
        && !hasTriggeredTrait(next.battle!.traitTriggers, winnerUnit.officerId, 'awe')) {
        for (const enemy of next.battle!.units.filter((unit) => unit.factionId === loserUnit.factionId && unit.troops > 0)) enemy.morale = Math.max(0, (enemy.morale ?? 80) - 4);
        next.battle!.traitTriggers = markTraitTriggered(next.battle!.traitTriggers, winnerUnit.officerId, 'awe');
      }
    } else {
      const challengerFaction = next.battle!.units.find((unit) => unit.id === updated.challengerId)?.factionId;
      const defenderFaction = next.battle!.units.find((unit) => unit.id === updated.defenderId)?.factionId;
      for (const unit of next.battle!.units) if (unit.factionId === challengerFaction || unit.factionId === defenderFaction) unit.morale = Math.max(0, (unit.morale ?? 80) - 2);
    }
  }
  return transitionApplied(state, next, [event(state, 'event-duel-action', { action: command.action, opponent: duelOpponent, round: updated.round, status: updated.status }), ...duelEliminationEvents, ...(updated.status === 'resolved' && next.battle ? maybeSettle(next).events : [])]);
}
function retreatPlan(state: State, command: Extract<Command, { type: 'battleRetreat' }>) {
  const battle = state.battle!;
  if (command.unitId !== undefined) {
    const unit = getUnit(state, command.unitId);
    if (!unit || !unit.officerId || unit.factionId !== battle.activeFactionId || unit.troops <= 0 || unit.eliminated || unit.acted) return { reason: 'invalid retreat unit' } as const;
    if (battle.activeFactionId === battle.attackerFactionId) {
      const preferred = command.targetCityId ?? battle.sourceCityId;
      const retreat = state.cities.find((city) => city.id === preferred && connectedFriendlyRoute(state, battle.sourceCityId, city.id, battle.attackerFactionId))
        ?? state.cities.find((city) => city.id === battle.sourceCityId && connectedFriendlyRoute(state, battle.sourceCityId, city.id, battle.attackerFactionId))
        ?? adjacentFriendlyCity(state, battle.sourceCityId, battle.attackerFactionId);
      return retreat ? { unitId: unit.id, retreatCityId: retreat.id, defenderRetreatId: undefined, attackerRetreatId: retreat.id } as const : { reason: 'no retreat route' } as const;
    }
    const requested = command.targetCityId ? state.cities.find((city) => city.id === command.targetCityId) : undefined;
    const validRequested = requested && requested.id !== battle.targetCityId && connectedFriendlyRoute(state, battle.targetCityId, requested.id, battle.defenderFactionId) ? requested : undefined;
    const fallback = adjacentFriendlyCity(state, battle.targetCityId, battle.defenderFactionId);
    const retreat = validRequested ?? fallback;
    return retreat ? { unitId: unit.id, retreatCityId: retreat.id, defenderRetreatId: retreat.id } as const : { reason: 'no retreat route' } as const;
  }
  if (battle.activeFactionId === battle.attackerFactionId) {
    if (!livingUnits(battle, battle.attackerFactionId).length) return { reason: 'no attacking unit' } as const;
    const retreatId = command.targetCityId ?? battle.sourceCityId;
    const requested = state.cities.find((city) => city.id === retreatId && connectedFriendlyRoute(state, battle.sourceCityId, city.id, battle.attackerFactionId));
    const fallback = state.cities.find((city) => city.id === battle.sourceCityId && connectedFriendlyRoute(state, battle.sourceCityId, city.id, battle.attackerFactionId))
      ?? adjacentFriendlyCity(state, battle.sourceCityId, battle.attackerFactionId);
    const retreat = requested ?? fallback;
    return retreat ? { defenderRetreatId: undefined, attackerRetreatId: retreat.id } as const : { reason: 'no retreat route' } as const;
  }
  const defaultRetreat = adjacentFriendlyCity(state, battle.targetCityId, battle.defenderFactionId);
  const requestedRetreat = command.targetCityId ? state.cities.find((city) => city.id === command.targetCityId) : defaultRetreat;
  const validRequested = battle.activeFactionId === battle.defenderFactionId && requestedRetreat && requestedRetreat.id !== battle.targetCityId
    && connectedFriendlyRoute(state, battle.targetCityId, requestedRetreat.id, battle.defenderFactionId) ? requestedRetreat : undefined;
  const retreat = battle.activeFactionId === battle.defenderFactionId ? (validRequested ?? defaultRetreat) : undefined;
  return retreat ? { defenderRetreatId: retreat.id } as const : { reason: 'no retreat route' } as const;
}

function previewBattleCommandCore(state: State, command: Command): CommandPreview {
  const battle = getBattle(state);
  if (!battle) return { valid: false, reason: 'no battle' };
  if (battle.activeDuel?.status === 'active' && command.type !== 'duelAction' && command.type !== 'cancel') return { valid: false, reason: 'active duel' };
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return { valid: false, reason: 'pending duel' };
  if (command.type === 'battleChangeFormation') {
    if (!formationProfiles[command.formation]) return { valid: false, reason: 'invalid formation' };
    const side = battle.activeFactionId;
    const commander = battle.commanderIds?.[side];
    const unit = battle.units.find((item) => item.officerId === commander && item.factionId === side && item.troops > 0);
    const livingOfficers = battle.units.filter((item) => item.factionId === side && item.officerId && item.troops > 0);
    if (livingOfficers.length < 2 || !unit || unit.acted || unit.stamina < 12 || battle.units.some((item) => item.factionId === side && item.acted) || battle.formationChangedSides?.includes(side)) return { valid: false, reason: 'formation change unavailable' };
    return { valid: true };
  }
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId); const reachable = computeReachableTiles(state, command.unitId); const valid = Boolean(actor && !actor.eliminated && actor.factionId === battle.activeFactionId && !actor.acted && reachable.some((point) => point.x === command.x && point.y === command.y));
    return valid ? { valid, reachable } : { valid, reachable, reason: actor?.acted ? 'unit acted' : 'unreachable tile' };
  }
  if (command.type === 'battleWait') {
    const actor = getUnit(state, command.unitId);
    return actor && !actor.eliminated && actor.troops > 0 && actor.factionId === battle.activeFactionId && !actor.acted
      ? { valid: true } : { valid: false, reason: 'invalid wait' };
  }
  if (command.type === 'battleAttack') {
    const gateMatch = command.defenderUnitId.match(/^gate:(\d+),(\d+)$/);
    if (gateMatch && battle.gates) {
      const attacker = getUnit(state, command.attackerUnitId);
      const gate = battle.gates.find((item) => item.x === Number(gateMatch[1]) && item.y === Number(gateMatch[2]));
      const gatekeeper = gate && battle.units.some((unit) => unit.factionId === battle.defenderFactionId && unit.troops > 0 && !unit.eliminated && unit.x === gate.x && unit.y === gate.y);
      const defendersRemaining = battle.units.some((unit) => unit.factionId !== battle.attackerFactionId && unit.troops > 0 && !unit.eliminated);
      const attackerType = attacker?.officerId ? state.officers.find(({ id }) => id === attacker.officerId)?.troopType : undefined;
      const distance = attacker ? manhattan(attacker, gate ?? attacker) : 0;
      if (!attacker || !gate || gatekeeper || !defendersRemaining || attacker.acted || attacker.troops <= 0 || attacker.eliminated || attacker.factionId !== battle.activeFactionId || attacker.factionId !== battle.attackerFactionId || gate.gateHp <= 0 || distance > attackRange(state, attacker)) return { valid: false, reason: 'invalid attack' };
      const attrs = attacker.officerId ? derivedOfficerAttributes(state, attacker.officerId) : { martial: 20, command: 20 };
      const moraleFactor = Math.max(.70, Math.min(1.20, .70 + (attacker.morale ?? 80) / 200));
      const raw = Math.floor((60 + attrs.martial * 1.15 + attrs.command * .55) * forceFactor(attacker.troops) * moraleFactor * 100 / 130);
      return state.ruleMode === 'modernized' ? { valid: true, damageBounds: { min: Math.max(1, Math.min(gate.gateHp, raw - 3)), max: Math.max(1, Math.min(gate.gateHp, raw + 3)) }, successProbability: 1 } : { valid: true };
    }
    const attacker = getUnit(state, command.attackerUnitId);
    const defender = getUnit(state, command.defenderUnitId);
    const plan = attacker && defender ? resolveAttackEligibility(state, attacker, defender) : null;
    if (!plan) return { valid: false, reason: attackEligibilityReason(state, attacker, defender) };
    return state.ruleMode === 'modernized' ? { valid: true, damageBounds: { min: plan.minDamage, max: plan.maxDamage }, successProbability: 1 } : { valid: true };
  }
  if (command.type === 'battleBorrowWind') {
    const reason = validateBorrowWind(state,command.unitId,command.direction);
    return reason ? { valid:false,reason } : { valid:true, successProbability: 1 };
  }
  if (command.type === 'battleQuenchWater') {
    const reason = validateWaterQuench(state,command.unitId,{x:command.x,y:command.y});
    return reason ? { valid:false,reason } : { valid:true };
  }
  if (command.type === 'battleDouseFire') {
    const reason = validateDouse(state,command.unitId,{x:command.x,y:command.y});
    return reason ? { valid:false,reason } : { valid:true };
  }
  if (command.type === 'battleUseTactic') {
    if (command.tacticId === 'tactic-fire') {
      const target = command.targetPoint ?? (command.targetUnitId ? getUnit(state,command.targetUnitId) : undefined);
      if (!target) return { valid:false,reason:'invalid fire target' };
      const reason = validateFireAttempt(state,command.unitId,target);
      const forecast = previewTacticForecast(state, command);
      return reason ? { valid:false,reason } : { valid:true, ...(forecast.damageBounds ? { damageBounds: forecast.damageBounds } : {}), successProbability: (forecast.chance ?? 0) / 100 };
    }
    const plan = tacticPlan(state, command);
    if ('reason' in plan) return { valid: false, reason: plan.reason };
    const forecast = previewTacticForecast(state, command);
    return { valid: true, damageBounds: forecast.damageBounds ?? { min: 0, max: plan.data.id === 'tactic-heal' ? 0 : plan.damage(5) }, successProbability: plan.chance / 100, ...(forecast.recoverableWounded !== undefined ? { recoverableWounded: forecast.recoverableWounded } : {}) };
  }
  if (command.type === 'battleUseItem') {
    const plan = itemPlan(state, command);
    return 'reason' in plan ? { valid: false, reason: plan.reason } : { valid: true, recoverableWounded: plan.recovered };
  }
  if (command.type === 'battleRespondDuel') {
    return battle.pendingDuel ? { valid: true } : { valid: false, reason: 'no pending duel' };
  }
  if (command.type === 'duelAction') {
    if (battle.activeDuel?.status !== 'active') return { valid: false, reason: 'invalid duel state' };
    const duel = battle.activeDuel;
    const challenger = battle.units.find((unit) => unit.id === duel.challengerId);
    const defender = battle.units.find((unit) => unit.id === duel.defenderId);
    return challenger?.factionId === command.factionId || defender?.factionId === command.factionId
      ? { valid: true }
      : { valid: false, reason: 'invalid duel faction' };
  }

  if (command.type === 'battleChallengeDuel') {
    const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
    const valid = duelChallengeValid(state, battle, challenger, challenged);
    return valid ? { valid: true } : { valid: false, reason: 'invalid duel' };
  }
  if (command.type === 'battleRetreat') {
    const plan = retreatPlan(state, command);
    return 'reason' in plan ? { valid: false, reason: plan.reason } : { valid: true };
  }
  if (command.type === 'battleEndTurn' || command.type === 'cancel') return { valid: true };
  return { valid: false, reason: 'unsupported battle command' };
}

export function computeBattleRanges(state: State, unitId: string): { moveTiles: Point[]; attackTiles: Point[]; dangerTiles: Point[] } {
  const battle = state.battle; const unit = getUnit(state, unitId);
  if (!battle || !unit || unit.troops <= 0 || unit.eliminated) return { moveTiles: [], attackTiles: [], dangerTiles: [] };
  const moveTiles = computeReachableTiles(state, unitId);
  const attackOrigins = [unit, ...moveTiles];
  const attackKeys = new Set(attackOrigins.flatMap((origin) => computeAttackTilesFrom(state, unitId, origin).map(tileKey)));
  const attackTiles = battle.tiles.filter((tile) => attackKeys.has(tileKey(tile))).map(({ x, y }) => ({ x, y }));
  const danger = new Set<string>();
  for (const enemy of battle.units.filter((item) => item.factionId !== unit.factionId && item.troops > 0 && !item.eliminated)) {
    const enemyType = enemy.officerId ? state.officers.find((officer) => officer.id === enemy.officerId)?.troopType ?? 'guard' : 'guard';
    const enemyOrigins = [enemy, ...computeReachableTiles(state, enemy.id)];
    for (const origin of enemyOrigins) {
      const enemyRange = attackRange(state, enemy);
      for (const tile of battle.tiles) if (tile.terrain !== 'wall' && manhattan(origin, tile) >= 1 && manhattan(origin, tile) <= enemyRange && canRangedFireThroughWall(battle, { ...enemy, ...origin, troopType: enemyType }, tile)) danger.add(tileKey(tile));
    }
  }
  return { moveTiles, attackTiles, dangerTiles: [...danger].map((value) => { const [x, y] = value.split(',').map(Number); return { x: x!, y: y! }; }) };
}

export function computeAttackTilesFrom(state: State, unitId: string, origin?: Point): Point[] {
  const battle = state.battle; const unit = getUnit(state, unitId);
  if (!battle || !unit || unit.troops <= 0 || unit.eliminated) return [];
  const start = origin ?? unit;
  const troopType = unit.officerId ? state.officers.find((officer) => officer.id === unit.officerId)?.troopType ?? 'guard' : 'guard';
  const movedUnit = { ...unit, ...start, troopType };
  const range = attackRange(state, unit);
  return battle.tiles.filter((tile) => tile.terrain !== 'wall' && manhattan(start, tile) >= 1 && manhattan(start, tile) <= range
    && canRangedFireThroughWall(battle, movedUnit, tile)).map(({ x, y }) => ({ x, y }));
}

export function computeTacticRangeTiles(state: State, unitId: string, tacticId: string, origin?: Point): Point[] {
  const battle = state.battle; const unit = getUnit(state, unitId); const tactic = state.tactics.find((item) => item.id === tacticId);
  if (!battle || !unit || !tactic || unit.troops <= 0 || unit.eliminated) return [];
  const start = origin ?? unit;
  const siegeThroughWall = battle.type === 'siege' && ['tactic-fire', 'tactic-rockfall', 'tactic-flood', 'tactic-ambush', 'tactic-feint', 'tactic-disrupt'].includes(tacticId);
  return battle.tiles.filter((tile) => tile.terrain !== 'wall' && manhattan(start, tile) <= tactic.range && (siegeThroughWall || !hasWallBetween(battle, start, tile))).map(({ x, y }) => ({ x, y }));
}

export function previewAttackForecast(state: State, attackerUnitId: string, targetId: string, moveTo?: Point) {
  const moved = applyOptionalBattleMove(state, attackerUnitId, moveTo);
  if (!moved.ok) return { valid: false, reason: moved.reason };
  state = moved.state;
  const battle = state.battle; const attacker = getUnit(state, attackerUnitId); const target = getUnit(state, targetId);
  if (!battle || !attacker) return { valid: false, reason: 'invalid attack target' };
  const gateMatch = targetId.match(/^gate:(\d+),(\d+)$/);
  if (gateMatch) {
    const gate = battle.gates?.find((item) => item.x === Number(gateMatch[1]) && item.y === Number(gateMatch[2]));
    if (!gate || gate.gateHp <= 0 || !battle.units.some((unit) => unit.factionId !== battle.attackerFactionId && unit.troops > 0 && !unit.eliminated) || attacker.factionId !== battle.attackerFactionId || attacker.factionId !== battle.activeFactionId || attacker.acted || attacker.troops <= 0 || attacker.eliminated) return { valid: false, reason: 'invalid gate attack' };
    const gatekeeper = battle.units.some((unit) => unit.factionId === battle.defenderFactionId && unit.troops > 0 && !unit.eliminated && unit.x === gate.x && unit.y === gate.y);
    if (gatekeeper) return { valid: false, reason: '城门有守将驻守，须先击退守将' };
    const distance = manhattan(attacker, gate);
    if (distance > attackRange(state, attacker)) return { valid: false, reason: 'invalid gate attack' };
    const attrs = attacker.officerId ? derivedOfficerAttributes(state, attacker.officerId) : { martial: 20, command: 20 };
    const moraleFactor = Math.max(.70, Math.min(1.20, .70 + (attacker.morale ?? 80) / 200));
    const raw = Math.floor((60 + attrs.martial * 1.15 + attrs.command * .55) * forceFactor(attacker.troops) * moraleFactor * 100 / 130);
    const guard = findUnmannedGateGuard(state, battle, gate, attacker);
    const counterPlan = guard ? nationalStrikePlan(state, battle, guard, attacker, manhattan(guard, attacker), true) : null;
    const volley = guard && counterPlan ? Math.max(1, Math.min(attacker.troops, Math.floor(counterPlan.rawDamage * V3_UNMANNED_GATE_VOLLEY_MULTIPLIER))) : 0;
    const minDamage = Math.max(1, Math.min(gate.gateHp, raw - 3)); const maxDamage = Math.max(1, Math.min(gate.gateHp, raw + 3));
    const lethal = minDamage >= gate.gateHp ? 'guaranteed' : maxDamage >= gate.gateHp ? 'possible' : 'none';
    const canCounter = Boolean(guard) && lethal !== 'guaranteed';
    return {
      valid: true, isGate: true, isGatekeeper: false, matchup: 'neutral' as const, matchupLabel: '攻城破门', gateHp: gate.gateHp, gateMaxHp: gate.maxGateHp,
      minDamage, maxDamage, canCounter, counterMin: lethal === 'possible' || lethal === 'guaranteed' ? 0 : canCounter ? volley : 0, counterMax: canCounter ? volley : 0, counterUnitId: guard?.id, lethal,
      attackerTroops: attacker.troops, defenderTroops: gate.gateHp, attackerTroopType: attacker.officerId ? state.officers.find((item) => item.id === attacker.officerId)?.troopType ?? 'guard' : 'guard', defenderTroopType: 'guard', triggeredTraits: [],
      terrainNotes: ['城门无人驻守 · 破门后可长驱直入', ...(guard ? ['邻近守军将放箭反击'] : [])],
      attackerDurability: attacker.weaponDurability ?? attacker.maxDurability ?? 0, attackerMaxDurability: attacker.maxDurability ?? 0, attackerRange: attackRange(state, attacker), statusSummary: [resolveCombatModifiers(attacker).attack ? `攻${Math.round(resolveCombatModifiers(attacker).attack * 100)}%` : '', resolveCombatModifiers(attacker).defense ? `防${Math.round(resolveCombatModifiers(attacker).defense * 100)}%` : ''].filter(Boolean).join(' · '),
      attackerStarving: ((attacker.factionId === battle.attackerFactionId ? battle.attackerSupply : battle.defenderSupply) ?? 1) === 0,
      defenderStarving: false, chainAllies: [], gateSplash: 0,
    };
  }
  if (!target) return { valid: false, reason: 'invalid attack target' };
  const plan = resolveAttackEligibility(state, attacker, target);
  if (!plan) return { valid: false, reason: attackEligibilityReason(state, attacker, target) };
  const attackerOfficer = attacker.officerId ? state.officers.find((item) => item.id === attacker.officerId) : undefined;
  const defenderOfficer = target.officerId ? state.officers.find((item) => item.id === target.officerId) : undefined;
  const attackerTerrain = getTile(battle, attacker.x, attacker.y)?.terrain ?? 'plain';
  const defenderTerrain = getTile(battle, target.x, target.y)?.terrain ?? 'plain';
  const matchup = getTroopMatchup(attackerOfficer?.troopType ?? 'guard', defenderOfficer?.troopType ?? 'guard', manhattan(attacker, target));
  const rawCanCounter = manhattan(attacker, target) <= attackRange(state, target) && (!defenderOfficer || canRangedFireThroughWall(battle, { ...target, troopType: defenderOfficer.troopType }, attacker));
  const lethal = plan.minDamage >= target.troops ? 'guaranteed' : plan.maxDamage >= target.troops ? 'possible' : 'none';
  const canCounter = rawCanCounter && lethal !== 'guaranteed';
  const remainingMax = Math.max(0, target.troops - plan.minDamage);
  const remainingMin = Math.max(0, target.troops - plan.maxDamage);
  const counterPlanMax = canCounter && remainingMax > 0 ? nationalStrikePlan(state, battle, { ...target, troops: remainingMax }, attacker, manhattan(attacker, target), true) : null;
  const counterPlanMin = canCounter && remainingMin > 0 ? nationalStrikePlan(state, battle, { ...target, troops: remainingMin }, attacker, manhattan(attacker, target), true) : null;
  const gate = battle.gates?.find((item) => item.x === target.x && item.y === target.y && item.gateHp > 0);
  const chainAllies = computeChainAssists(state, attackerUnitId, targetId);
  return {
    valid: true,
    isGate: false,
    isGatekeeper: Boolean(gate),
    minDamage: plan.minDamage,
    maxDamage: plan.maxDamage,
    counterMin: lethal === 'possible' || lethal === 'guaranteed' ? 0 : counterPlanMin ? Math.max(1, Math.min(attacker.troops, Math.floor(counterPlanMin.minDamage * .60))) : 0,
    counterMax: counterPlanMax ? Math.max(1, Math.min(attacker.troops, Math.floor(counterPlanMax.maxDamage * .60))) : 0,
    canCounter,
    lethal,
    attackerTroops: attacker.troops, defenderTroops: target.troops,
    attackerTroopType: attackerOfficer?.troopType ?? 'guard', defenderTroopType: defenderOfficer?.troopType ?? 'guard',
    triggeredTraits: [attacker.officerId ? traitIdForOfficer(attacker.officerId) : undefined, target.officerId ? traitIdForOfficer(target.officerId) : undefined].filter((value): value is NonNullable<typeof value> => Boolean(value)),
    matchup: matchup.relation,
    matchupLabel: matchup.label,
    attackerTerrain,
    defenderTerrain,
    terrainNotes: (() => {
      const notes: string[] = [];
      const defenderGate = battle.gates?.some((gate) => gate.x === target.x && gate.y === target.y && gate.gateHp > 0);
      if (defenderGate) notes.push('城门完好 · 城防生效 · 守方攻+10% · 减伤30%');
      else if (battle.type === 'siege' && (battle.gates ?? []).some((item) => item.gateHp <= 0)) notes.push('城门已破');
      else if (battle.type === 'siege' && (battle.gates ?? []).some((item) => item.gateHp > 0) && hasWallBetween(battle, attacker, target)) notes.push('城防掩护 · 减伤25%');
      if (attackerTerrain === 'forest' || defenderTerrain === 'forest') notes.push('林地：减伤20% · 骑攻-10%');
      if (attackerTerrain === 'mountain' || defenderTerrain === 'mountain') notes.push('山地：减伤28% · 弓攻+15%');
      if (attackerTerrain === 'water' || defenderTerrain === 'water') notes.push((attackerOfficer?.troopType === 'naval' || defenderOfficer?.troopType === 'naval') ? '水域：水师+20%' : '水域：陆军受阻');
      if (attackerOfficer?.troopType === 'mobile' && attackerTerrain === 'plain') notes.push('平原：骑兵冲锋+10%');
      const ownCamp = battle.attackerCamp?.x === attacker.x && battle.attackerCamp?.y === attacker.y || battle.defenderCamp?.x === target.x && battle.defenderCamp?.y === target.y;
      if (ownCamp) notes.push('己方营地：攻+5% · 减伤18% · 士气+5');
      return notes;
    })(),
    chainAllies,
    attackerDurability: attacker.weaponDurability ?? attacker.maxDurability ?? 0,
    attackerRange: attackRange(state, attacker), statusSummary: [resolveCombatModifiers(attacker).attack ? `攻${Math.round(resolveCombatModifiers(attacker).attack * 100)}%` : '', resolveCombatModifiers(attacker).defense ? `防${Math.round(resolveCombatModifiers(attacker).defense * 100)}%` : '', resolveCombatModifiers(target).attack ? `目标攻${Math.round(resolveCombatModifiers(target).attack * 100)}%` : '', resolveCombatModifiers(target).defense ? `目标防${Math.round(resolveCombatModifiers(target).defense * 100)}%` : '', resolveCombatModifiers(target).fortified ? '目标坚守减伤18%' : ''].filter(Boolean).join(' · '),
    attackerMaxDurability: attacker.maxDurability ?? 0,
    attackerStarving: ((attacker.factionId === battle.attackerFactionId ? battle.attackerSupply : battle.defenderSupply) ?? 1) === 0,
    defenderStarving: ((target.factionId === battle.attackerFactionId ? battle.attackerSupply : battle.defenderSupply) ?? 1) === 0,
    gateSplash: gate && manhattan(attacker, target) === 1 ? Math.max(4, Math.floor((('rawDamage' in plan ? (plan as { rawDamage: number }).rawDamage : (plan as { damage: number }).damage)) * V3_GATE_SPLASH_MULTIPLIER)) : 0,
  };
}

function battleActorId(command: Command): string | undefined {
  if (command.type === 'battleAttack') return command.attackerUnitId;
  if (command.type === 'battleChallengeDuel') return command.challengerUnitId;
  if (command.type === 'battleUseTactic' || command.type === 'battleUseItem' || command.type === 'battleBorrowWind'
    || command.type === 'battleQuenchWater' || command.type === 'battleDouseFire') return command.unitId;
  return undefined;
}

function withoutOptionalBattleMove(command: Command): Command {
  const clean = { ...command } as Command & { moveTo?: Point };
  delete clean.moveTo;
  return clean;
}

export function applyOptionalBattleMove(state: State, unitId: string, moveTo?: Point): { ok: true; state: State; moved: boolean } | { ok: false; reason: string } {
  if (!moveTo) return { ok: true, state, moved: false };
  const battle = state.battle; const actor = getUnit(state, unitId);
  if (!battle || !actor || actor.eliminated || actor.troops <= 0) return { ok: false, reason: 'invalid move actor' };
  if (actor.factionId !== battle.activeFactionId) return { ok: false, reason: 'out of turn' };
  if (actor.acted) return { ok: false, reason: 'unit acted' };
  if (actor.x === moveTo.x && actor.y === moveTo.y) return { ok: true, state, moved: false };
  if (!computeReachableTiles(state, unitId).some((point) => point.x === moveTo.x && point.y === moveTo.y)) return { ok: false, reason: 'unreachable tile' };
  const movedState = cloneState(state); const movedActor = getUnit(movedState, unitId);
  if (!movedActor) return { ok: false, reason: 'missing unit' };
  movedActor.x = moveTo.x; movedActor.y = moveTo.y; movedActor.acted = false;
  return { ok: true, state: movedState, moved: true };
}

export function previewBattleCommand(state: State, command: Command): CommandPreview {
  const unitId = battleActorId(command);
  const moveTo = 'moveTo' in command ? command.moveTo : undefined;
  if (!unitId || !moveTo) return previewBattleCommandCore(state, command);
  const moved = applyOptionalBattleMove(state, unitId, moveTo);
  if (!moved.ok) return { valid: false, reason: moved.reason };
  return previewBattleCommandCore(moved.state, withoutOptionalBattleMove(command));
}

function dispatchBattleCommandCore(state: State, command: Command): Transition {
  const battle = getBattle(state); if (!battle) return command.type === 'cancel' ? { outcome: 'cancelled', state, eventLog: [] } : illegal(state, 'no battle');
  if (battle.activeDuel?.status === 'active' && command.type !== 'duelAction' && command.type !== 'cancel') return illegal(state, 'active duel');
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return illegal(state, 'pending duel');
  if (command.type === 'battleChangeFormation') {
    const validation = previewBattleCommand(state, command);
    if (!validation.valid) return illegal(state, validation.reason ?? 'formation change unavailable');
    const next = battleDraft(state); const nextBattle = next.battle!; const side = nextBattle.activeFactionId;
    const commander = nextBattle.commanderIds?.[side];
    const unit = nextBattle.units.find((item) => item.officerId === commander && item.factionId === side)!;
    unit.stamina -= 12; unit.acted = true; next.officers.find((officer) => officer.id === unit.officerId)!.stamina = unit.stamina;
    nextBattle.formations = { ...(nextBattle.formations ?? {}), [side]: command.formation };
    nextBattle.formationChangedSides = [...(nextBattle.formationChangedSides ?? []), side];
    return transitionApplied(state, next, [event(state, 'event-formation-change', { factionId: side, formation: command.formation, unitId: unit.id })]);
  }
  if (command.type === 'duelAction') return duelAction(state, command);
  if (command.type === 'battleAttack') return attack(state, command);
  if (command.type === 'battleUseItem') return useBattleItem(state, command);
  if (command.type === 'battleUseTactic' && command.tacticId !== 'tactic-fire') return tactic(state, command);
  if (command.type === 'battleBorrowWind') {
    const reason = validateBorrowWind(state,command.unitId,command.direction); if (reason) return illegal(state,reason);
    const next=battleDraft(state); const detail=borrowWind(next,command.unitId,command.direction);
    return transitionApplied(state,next,[detail]);
  }
  if (command.type === 'battleQuenchWater') {
    const point={x:command.x,y:command.y}; const reason=validateWaterQuench(state,command.unitId,point); if(reason)return illegal(state,reason);
    const next=battleDraft(state); const events=useWaterQuench(next,command.unitId,point);
    return transitionApplied(state,next,events);
  }
  if (command.type === 'battleDouseFire') {
    const point={x:command.x,y:command.y}; const reason=validateDouse(state,command.unitId,point); if(reason)return illegal(state,reason);
    const next=battleDraft(state); return transitionApplied(state,next,douseFire(next,command.unitId,point));
  }
  if (command.type === 'battleUseTactic' && command.tacticId === 'tactic-fire') {
    const target=command.targetPoint ?? (command.targetUnitId ? getUnit(state,command.targetUnitId) : undefined);
    if(!target)return illegal(state,'invalid fire target');
    const reason=validateFireAttempt(state,command.unitId,target);if(reason)return illegal(state,reason);
    const next=battleDraft(state);const events=useFireTactic(next,command.unitId,target);
    return transitionApplied(state,next,events);
  }
  if (command.type === 'battleChallengeDuel') return duelOffer(state, command);
  if (command.type === 'battleRespondDuel') return duelResponse(state, command);
  if (command.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId);
    if (!actor || actor.eliminated || actor.factionId !== battle.activeFactionId || actor.acted || !computeReachableTiles(state, command.unitId).some((point) => point.x === command.x && point.y === command.y)) return illegal(state, 'unreachable tile');
    const next = battleDraft(state); const moved = getUnit(next, command.unitId); if (!moved) return illegal(state, 'missing unit'); moved.x = command.x; moved.y = command.y; moved.acted = true; const events = [event(state, 'event-move-commit'), ...maybeSettle(next).events]; return transitionApplied(state, next, events);
  }
  if (command.type === 'battleRetreat') {
    const plan = retreatPlan(state, command); if ('reason' in plan) return illegal(state, plan.reason);
    const next = battleDraft(state);
    if (command.unitId !== undefined) {
      const unit = next.battle!.units.find((item) => item.id === command.unitId)!;
      const attritionLoss = applyBattleLoss(unit, Math.min(Math.max(0, unit.troops - 1), Math.ceil(unit.troops * .10)), 'attrition');
      unit.eliminated = true; unit.fate = 'retreated'; unit.retreatCityId = plan.retreatCityId!; unit.acted = true;
      if (unit.officerId) {
        const officer = next.officers.find((item) => item.id === unit.officerId);
        const retreatCity = next.cities.find((city) => city.id === unit.retreatCityId);
        if (officer && retreatCity) {
          for (const city of next.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officer.id);
          officer.status = 'stationed'; officer.cityId = retreatCity.id; officer.expeditionUnitId = null; officer.troops = unit.troops; officer.stamina = unit.stamina;
          if (!retreatCity.stationedOfficers.includes(officer.id)) retreatCity.stationedOfficers.push(officer.id);
        }
      }
      for (const ally of next.battle!.units) if (ally.id !== unit.id && ally.factionId === unit.factionId && ally.troops > 0 && !ally.eliminated) ally.morale = Math.max(0, (ally.morale ?? 80) - 5);
      const settled = maybeSettle(next);
      const events = [event(state, 'event-battle-withdrawal', { factionId: unit.factionId, defender: battle.activeFactionId === battle.defenderFactionId,
        singleUnit: true, unitId: unit.id, officerId: unit.officerId, targetCityId: plan.retreatCityId,
        remainingTroops: unit.troops, attritionLoss, reason: 'tactical withdrawal' }), ...settled.events];
      return transitionApplied(state, next, events);
    }
    for (const unit of next.battle!.units) if (unit.factionId === battle.activeFactionId) applyBattleLoss(unit, 15, 'attrition');
    let retreatContext: { retreatedGarrison: number; garrisonAttrition: number } | undefined;
    if (plan.defenderRetreatId) {
      const destination = next.cities.find(({ id }) => id === plan.defenderRetreatId)!;
      const garrisonUnit = next.battle!.units.find((unit) => unit.factionId === battle.defenderFactionId && !unit.officerId);
      const targetCity = next.cities.find(({ id }) => id === battle.targetCityId);
      const garrisonAttrition = Math.min(targetCity?.garrison ?? 0, 15);
      const retreatedGarrison = (targetCity?.garrison ?? 0) - garrisonAttrition;
      destination.garrison = Math.min(10000, destination.garrison + retreatedGarrison + (garrisonUnit?.troops ?? 0));
      if (targetCity) targetCity.garrison = 0;
      retreatContext = { retreatedGarrison, garrisonAttrition };
    }
    const result = settle(next, !!plan.defenderRetreatId, plan.defenderRetreatId, 'attackerRetreatId' in plan ? plan.attackerRetreatId : undefined, retreatContext);
    return transitionApplied(state, next, [event(state, 'event-battle-withdrawal', { factionId: battle.activeFactionId, defender: !!plan.defenderRetreatId,
      targetCityId: plan.defenderRetreatId ?? ('attackerRetreatId' in plan ? plan.attackerRetreatId : undefined) }), ...result.events]);
  }
  if (command.type === 'battleEndTurn') {
    const next = battleDraft(state); if (!next.battle) return illegal(state, 'no battle'); next.battle.activeFactionId = next.battle.activeFactionId === next.battle.attackerFactionId ? (next.battle.defenderFactionId ?? next.battle.attackerFactionId) : next.battle.attackerFactionId;
    const events: SimEvent[] = [event(state, 'event-battle-end-turn')];
    if (next.battle.activeFactionId === next.battle.attackerFactionId) {
      events.push(...advanceV3Environment(next));
      if (!next.battle) return transitionApplied(state, next, events);
      next.battle.formationChangedSides = [];
      const limitReached = next.battle.round + 1 > next.battle.turnLimit;
      const attackerStarved = (next.battle.attackerStarveRounds ?? 0) >= 2;
      const defenderStarved = next.battle.type === 'siege' && (next.battle.defenderStarveRounds ?? 0) >= 3;
      if (limitReached || attackerStarved || defenderStarved) events.push(...settle(next, defenderStarved && !attackerStarved).events);
      else {
        const settled = maybeSettle(next); events.push(...settled.events);
        if (!settled.settled) events.push(...advanceV3Round(next));
      }
      return transitionApplied(state, next, events);
    }
    return transitionApplied(state, next, events);
  }
  if (command.type === 'battleWait') {
    const validation = previewBattleCommandCore(state, command);
    if (!validation.valid) return illegal(state, validation.reason ?? 'invalid wait');
    const next = battleDraft(state); const actor = getUnit(next, command.unitId)!;
    actor.acted = true;
    return transitionApplied(state, next, [event(state, 'event-wait-commit', { unitId: actor.id }), ...maybeSettle(next).events]);
  }
  return illegal(state, 'unsupported battle command');
}

export function dispatchBattleCommand(state: State, command: Command): Transition {
  const unitId = battleActorId(command);
  const moveTo = 'moveTo' in command ? command.moveTo : undefined;
  if (!unitId || !moveTo) return dispatchBattleCommandCore(state, command);
  const moved = applyOptionalBattleMove(state, unitId, moveTo);
  if (!moved.ok) return illegal(state, moved.reason);
  const withoutMove = withoutOptionalBattleMove(command);
  const validation = previewBattleCommandCore(moved.state, withoutMove);
  if (!validation.valid) return illegal(state, validation.reason ?? 'invalid action');
  const result = dispatchBattleCommandCore(moved.state, withoutMove);
  if (!moved.moved || result.outcome !== 'applied') return result.outcome === 'applied' ? result : illegal(state, result.reason ?? 'invalid action');
  const moveEvent = event(state, 'event-move-commit', { unitId, x: moveTo.x, y: moveTo.y });
  result.eventLog = [moveEvent, ...result.eventLog];
  result.state.events = state.events.concat(result.eventLog);
  result.state.step = state.step + 1;
  return result;
}
