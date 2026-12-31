import type { Battle, BattleUnit, FireRoot, SimEvent, State, WindDir } from './types.js';
import { applyBattleLoss } from './battle.js';
import { tacticTierForIntellect } from './m1Formulas.js';
import { hasTriggeredTrait, markTraitTriggered, traitIdForOfficer } from './v3Traits.js';
import { activeFormation, formationProfiles } from './v3Formations.js';
import { resolveZeroTroopUnits } from './battle.js';
import { computeFireDirectDamage, computeTacticOdds } from './v3TacticForecast.js';
import { defenderSupplyCostPerRound, expeditionSupplyCostPerRound } from './v3Rules.js';
import { getFireFlammability, isTileIgnitable, type FireFlammability } from './fireTerrain.js';
export { getFireFlammability, isTileIgnitable } from './fireTerrain.js';

type Point = { x: number; y: number };
type Side = 'attacker' | 'defender';
const dirs: WindDir[] = ['n','e','s','w'];
const key = (point: Point) => `${point.x},${point.y}`;
const tileAt = (battle: Battle, point: Point) => battle.tiles.find((tile) => tile.x === point.x && tile.y === point.y);
const sideOf = (battle: Battle, unit: BattleUnit): Side => unit.factionId === battle.attackerFactionId ? 'attacker' : 'defender';
const activeFire = (battle: Battle) => battle.tiles.filter((tile) => tile.burnState === 'burning');
const burnable = (state: State, point: Point) => {
  const battle = state.battle!; const tile = tileAt(battle, point);
  const ship = battle.units.some((unit) => unit.troops > 0 && unit.x === point.x && unit.y === point.y && officerFor(state, unit)?.troopType === 'naval' && !(unit.burningTurns && unit.burningTurns > 0) && battle.round >= (unit.fireCooldownUntilRound ?? 0));
  return Boolean(tile && (ship || isTileIgnitable(battle, point)));
};
const gateAt = (battle: Battle, point: Point) => battle.gates?.some((gate) => gate.x === point.x && gate.y === point.y && gate.gateHp > 0) ?? false;
function streamNext(cursor: number) {
  let value = cursor >>> 0;
  value ^= value << 13; value ^= value >>> 17; value ^= value << 5;
  value >>>= 0;
  return { value, cursor: value || 1 };
}
function turnWind(wind: WindDir, roll: number): WindDir {
  const index = dirs.indexOf(wind);
  return dirs[(index + (roll % 100 >= 75 ? 3 : 1)) % 4]!;
}
function drawWindPlan(battle: Battle, from: WindDir) {
  const draw = streamNext(battle.windCursor ?? 1); battle.windCursor = draw.cursor;
  const roll = draw.value % 100;
  return roll < 50 ? from : turnWind(from, roll);
}
function fireEvent(state: State, type: string, extra: Record<string, unknown> = {}): SimEvent {
  const battle = state.battle!;
  return { type, step: state.step + 1, battleId: battle.id, round: battle.round, sourceId: null, rootId: null, tileId: null, unitId: null, before: null, after: null, reason: null, cursor: battle.fireCursor ?? null, ...extra };
}
function unitById(state: State, unitId: string) { return state.battle?.units.find((unit) => unit.id === unitId); }
function officerFor(state: State, unit: BattleUnit) { return state.officers.find((officer) => officer.id === unit.officerId); }
function hasTactic(state: State, unit: BattleUnit, id: string, tier: number) {
  const officer = officerFor(state, unit);
  return Boolean(officer && officer.tacticIds.includes(id) && tacticTierForIntellect(officer.baseAttributes.intellect) >= tier);
}
function lineClear(battle: Battle, start: Point, end: Point, includeEnd = false) {
  let x = start.x; let y = start.y;
  const dx = Math.abs(end.x - x); const dy = Math.abs(end.y - y); const sx = x < end.x ? 1 : -1; const sy = y < end.y ? 1 : -1;
  let error = dx - dy;
  while (x !== end.x || y !== end.y) {
    const oldX = x; const oldY = y; const twice = 2 * error;
    if (twice > -dy) { error -= dy; x += sx; }
    if (twice < dx) { error += dx; y += sy; }
    if (x !== end.x || y !== end.y || includeEnd) {
      const point = { x, y };
      if (tileAt(battle, point)?.terrain === 'wall' || gateAt(battle, point)) return false;
    }
    if (oldX !== x && oldY !== y) {
      if (tileAt(battle,{x,y:oldY})?.terrain === 'wall' || gateAt(battle,{x,y:oldY}) || tileAt(battle,{x:oldX,y})?.terrain === 'wall' || gateAt(battle,{x:oldX,y})) return false;
    }
  }
  return true;
}
function canAct(state: State, unit: BattleUnit | undefined): unit is BattleUnit {
  const battle = state.battle!;
  return Boolean(unit && unit.officerId && unit.troops > 0 && !unit.acted && unit.factionId === battle.activeFactionId);
}
function ensureRoundLedgers(battle: Battle) {
  if (battle.fireRound !== battle.round) {
    battle.fireRound = battle.round;
    battle.fireRoundStartTroops = Object.fromEntries(battle.units.map((unit) => [unit.id, unit.troops]));
    battle.fireDamageByUnit = {};
    battle.fireMoraleByUnit = {};
  }
}
function applyFireDamage(state: State, unit: BattleUnit, requested: number, moraleLoss: number, sourceId: string, rootId: string | null, tileId: string, reason: string) {
  const battle = state.battle!; ensureRoundLedgers(battle);
  let damageRequest = requested;
  if (reason !== 'direct' && tileAt(battle, unit)?.terrain === 'forest') damageRequest = Math.floor(damageRequest * 1.3);
  if (reason === 'sustain') {
    const formation = activeFormation(battle, unit.factionId, battle.commanderIds?.[unit.factionId ?? '']);
    if (formation) damageRequest = Math.max(0, Math.floor(damageRequest * (1 + formationProfiles[formation].fire / 100)));
    const protectors = battle.units.filter((ally) => ally.troops > 0 && ally.factionId === unit.factionId && ally.officerId
      && traitIdForOfficer(ally.officerId) === 'protect-army' && !hasTriggeredTrait(battle.traitTriggers, ally.officerId, 'protect-army')
      && Math.abs(ally.x-unit.x)+Math.abs(ally.y-unit.y) === 1).sort((a,b)=>a.officerId!.localeCompare(b.officerId!));
    const protector = protectors[0];
    if (protector?.officerId) { damageRequest = Math.floor(damageRequest * .8); battle.traitTriggers = markTraitTriggered(battle.traitTriggers, protector.officerId, 'protect-army'); }
  }
  const start = battle.fireRoundStartTroops?.[unit.id] ?? unit.troops;
  // Per-round caps prevent one fire chain from deleting a full unit before it can respond.
  const cap = Math.floor(start * .18);
  const used = battle.fireDamageByUnit?.[unit.id] ?? 0;
  const damage = Math.max(0, Math.min(damageRequest, cap - used, Math.max(0, unit.troops - 1)));
  const moraleUsed = battle.fireMoraleByUnit?.[unit.id] ?? 0;
  const morale = Math.max(0, Math.min(moraleLoss, 12 - moraleUsed, unit.morale ?? 80));
  const before = { troops: unit.troops, morale: unit.morale ?? 80 };
  applyBattleLoss(unit, damage, 'fire');
  if (damage <= 0) unit.morale = Math.max(0, (unit.morale ?? 80) - morale);
  const actualMoraleLoss = Math.max(0, before.morale - (unit.morale ?? 0));
  battle.fireDamageByUnit![unit.id] = used + damage;
  battle.fireMoraleByUnit![unit.id] = moraleUsed + morale;
  return fireEvent(state, 'fire-hit', { sourceId, rootId, tileId, unitId: unit.id, before, after: { troops: unit.troops, morale: unit.morale }, reason, damage, moraleLoss: actualMoraleLoss, cursor: battle.fireCursor });
}
function createRoot(battle: Battle, point: Point): FireRoot {
  battle.fireRootSequence = (battle.fireRootSequence ?? 0) + 1;
  const id = `${battle.id}:${battle.fireRootSequence}`;
  const root = { id, createdRound: battle.round, createdOrder: battle.fireRootSequence, tileIds: [key(point)], rallyTriggered: false };
  (battle.fireRoots ??= []).push(root);
  return root;
}
function setBurning(state: State, point: Point, root: FireRoot, sourceId: string, reason: string) {
  const battle = state.battle!; const tile = tileAt(battle, point)!; const before = { burnState: tile.burnState, ttl: tile.ttl, spent: tile.spent };
  tile.burnState = 'burning'; tile.ttl = tile.fuel ?? 0; tile.bornRound = battle.round; tile.rootId = root.id; tile.spent = false;
  if (!root.tileIds.includes(key(point))) root.tileIds.push(key(point));
  return fireEvent(state, reason === 'spread' ? 'fire-spread' : 'fire-start', { sourceId, rootId: root.id, tileId: key(point), before, after: { burnState: tile.burnState, ttl: tile.ttl, spent: tile.spent }, reason });
}
function unitAt(state: State, point: Point) { return state.battle!.units.find((unit) => unit.troops > 0 && unit.x === point.x && unit.y === point.y); }

export function initializeV3FireBattle(battle: Battle, firstRoll: number) {
  // Independent seeded cursors keep wind and fire deterministic without consuming the strategic PRNG stream.
  battle.windCursor = (firstRoll || 1) >>> 0;
  battle.fireCursor = ((battle.windCursor ^ 0x9e3779b9) >>> 0) || 1;
  const natural = streamNext(battle.windCursor); battle.windCursor = natural.cursor;
  battle.naturalWind = dirs[natural.value % 4]!;
  battle.plannedNaturalWind = drawWindPlan(battle, battle.naturalWind);
  battle.plannedWindRound = 3;
  battle.windOverride = null; battle.windUsedSides = []; battle.fireAttempts = [];
  battle.fireRoots = []; battle.fireRootSequence = 0; battle.fireChain = 0;
  battle.fireRound = battle.round;
  battle.fireRoundStartTroops = Object.fromEntries(battle.units.map((unit) => [unit.id, unit.troops]));
  battle.fireDamageByUnit = {}; battle.fireMoraleByUnit = {};
}

export function validateBorrowWind(state: State, unitId: string, direction: WindDir) {
  const battle = state.battle!; const unit = unitById(state, unitId); const officer = unit && officerFor(state, unit);
  const skyBonus = officer && traitIdForOfficer(officer.id) === 'observe-sky' && !hasTriggeredTrait(battle.traitTriggers, officer.id, 'observe-sky');
  if (!canAct(state, unit) || !officer || officer.baseAttributes.intellect < 90 || !officer.tacticIds.some((id) => id === 'tactic-fire' || id === 'tactic-flood') || unit.stamina < (skyBonus ? 18 : 24)) return 'invalid wind command';
  const current = battle.windOverride?.dir ?? battle.naturalWind;
  if (!current || direction === current || (battle.windUsedSides ?? []).includes(sideOf(battle, unit)) || battle.windOverride?.lockedRound === battle.round) return 'wind unavailable';
  return null;
}
export function borrowWind(state: State, unitId: string, direction: WindDir) {
  const battle = state.battle!; const unit = unitById(state, unitId)!; const side = sideOf(battle, unit);
  const before = { wind: battle.windOverride?.dir ?? battle.naturalWind, stamina: unit.stamina, acted: unit.acted };
  const officer = officerFor(state, unit); const skyBonus = officer && traitIdForOfficer(officer.id) === 'observe-sky' && !hasTriggeredTrait(battle.traitTriggers, officer.id, 'observe-sky');
  unit.stamina -= skyBonus ? 18 : 24; unit.acted = true; if (officer) { officer.stamina = unit.stamina; if (skyBonus) battle.traitTriggers = markTraitTriggered(battle.traitTriggers, officer.id, 'observe-sky'); }
  battle.windUsedSides ??= []; if (!battle.windUsedSides.includes(side)) battle.windUsedSides.push(side);
  battle.windOverride = { dir: direction, remainingEnvSteps: 2, lockedRound: battle.round };
  return fireEvent(state, 'wind-borrow', { sourceId: unit.id, unitId: unit.id, before, after: { wind: direction, stamina: unit.stamina, acted: true }, reason: side, cursor: battle.windCursor });
}

export function validateFireAttempt(state: State, unitId: string, point: Point) {
  const battle = state.battle!; const unit = unitById(state, unitId); const officer = unit && officerFor(state, unit); const tile = tileAt(battle, point);
  const occupant = unitAt(state, point);
  if (!canAct(state, unit) || !officer || !hasTactic(state, unit, 'tactic-fire', 1) || unit.stamina < 15 || !tile || Math.abs(unit.x-point.x)+Math.abs(unit.y-point.y) < 1 || Math.abs(unit.x-point.x)+Math.abs(unit.y-point.y) > 3 || !lineClear(battle, unit, point)) return 'invalid fire target';
  if (getFireFlammability(tile) === 'none' && !(occupant && officerFor(state, occupant)?.troopType === 'naval')) return '水面不可引燃';
  if (occupant?.burningTurns && occupant.burningTurns > 0) return `余烬冷却 · 剩 ${Math.max(0,(occupant.fireCooldownUntilRound ?? battle.round + 1)-battle.round)} 轮`;
  if (occupant?.fireCooldownUntilRound !== undefined && battle.round < occupant.fireCooldownUntilRound) return `余烬冷却 · 剩 ${occupant.fireCooldownUntilRound-battle.round} 轮`;
  if (!burnable(state, point)) return tile.fireCooldownUntilRound !== undefined && battle.round < tile.fireCooldownUntilRound ? `余烬冷却 · 剩 ${tile.fireCooldownUntilRound-battle.round} 轮` : 'invalid fire target';
  if (occupant && occupant.factionId === unit.factionId) return 'friendly occupied tile';
  if ((battle.fireAttempts ?? []).includes(sideOf(battle, unit))) return 'fire attempt already used';
  if (activeFire(battle).length >= 10) return 'fire cap reached';
  return null;
}
export function useFireTactic(state: State, unitId: string, point: Point) {
  const battle = state.battle!; const unit = unitById(state, unitId)!; const officer = officerFor(state, unit)!; const tile = tileAt(battle, point)!;
  ensureRoundLedgers(battle);
  const before = { stamina: unit.stamina, troops: tileAt(battle, point)?.fuel, burnState: tile.burnState };
  unit.stamina -= 15; unit.acted = true; officer.stamina = unit.stamina;
  battle.fireAttempts ??= []; const side = sideOf(battle, unit); if (!battle.fireAttempts.includes(side)) battle.fireAttempts.push(side);
  const rootDraw = streamNext(battle.fireCursor ?? 1); battle.fireCursor = rootDraw.cursor;
  const occupant = unitAt(state, point); const defender = occupant && occupant.factionId !== unit.factionId ? officerFor(state, occupant) : undefined;
  const odds = computeTacticOdds(state, unit, { target: occupant, targetPoint: point, tacticId: 'tactic-fire' });
  const p = Math.min(90, odds.chance + (getFireFlammability(tile) === 'high' ? 15 : 0));
  const redFlame = odds.triggeredTraits?.includes('red-flame') ?? false;
  const foresight = odds.triggeredTraits?.includes('foresight') ?? false;
  if (redFlame) battle.traitTriggers = markTraitTriggered(battle.traitTriggers, officer.id, 'red-flame');
  if (foresight && occupant?.officerId) battle.traitTriggers = markTraitTriggered(battle.traitTriggers, occupant.officerId, 'foresight');
  const roll = rootDraw.value % 100; const success = roll < p;
  const events: SimEvent[] = [];
  let damage = 0;
  if (success) {
    unit.tacticSuccesses = (unit.tacticSuccesses ?? 0) + 1;
    const root = createRoot(battle, point);
    if (occupant && officerFor(state, occupant)?.troopType === 'naval' && getFireFlammability(tile) === 'none') {
      occupant.burningTurns = 3; delete occupant.fireCooldownUntilRound;
      events.push(fireEvent(state, 'fire-start', { sourceId: unit.id, rootId: root.id, tileId: key(point), unitId: occupant.id, before: { burningTurns: undefined }, after: { burningTurns: 3 }, reason: 'warship-ignite' }));
    } else events.push(setBurning(state, point, root, unit.id, 'ignite'));
    if (occupant) {
      const beforeTroops = occupant.troops;
      events.push(applyFireDamage(state, occupant, computeFireDirectDamage(occupant.troops, tile.fuel ?? 1), 4, unit.id, root.id, key(point), 'direct'));
      damage = beforeTroops - occupant.troops;
    }
  } else events.push(fireEvent(state, 'event-legal-attempt-failed', { command: 'tactic-fire', unitId: unit.id, reason: 'fire-resisted' }));
  events.push(fireEvent(state, 'event-tactic-resolve', { unitId: unit.id, tacticId: 'tactic-fire', success, damage }));
  return events;
}

export function validateWaterQuench(state: State, unitId: string, point: Point) {
  const battle = state.battle!; const unit = unitById(state, unitId);
  if (!canAct(state, unit) || !unit || !hasTactic(state, unit, 'tactic-flood', 2) || unit.stamina < 18 || Math.abs(unit.x-point.x)+Math.abs(unit.y-point.y) > 2 || !tileAt(battle,point) || !lineClear(battle,unit,point,true)) return 'invalid water quench';
  return null;
}
function quenchTile(state: State, point: Point, sourceId: string, reason: string) {
  const battle = state.battle!; const tile = tileAt(battle,point);
  const ship = battle.units.find((unit) => unit.troops > 0 && unit.x === point.x && unit.y === point.y && unit.burningTurns && unit.burningTurns > 0);
  if (ship) { const before = { burningTurns: ship.burningTurns, fireCooldownUntilRound: ship.fireCooldownUntilRound }; ship.burningTurns = 0; ship.fireCooldownUntilRound = battle.round + 3; return fireEvent(state,'fire-quench',{sourceId,rootId:null,tileId:key(point),unitId:ship.id,before,after:{burningTurns:0,fireCooldownUntilRound:ship.fireCooldownUntilRound},reason}); }
  if (!tile || getFireFlammability(tile) === 'none' || tile.burnState === 'charred') return null;
  const before = { burnState: tile.burnState, ttl: tile.ttl, wetThrough: tile.wetThrough };
  if (tile.burnState === 'burning') { tile.burnState = 'charred'; tile.ttl = 0; tile.fireCooldownUntilRound = battle.round + 3; }
  tile.wetThrough = battle.round + 1;
  return fireEvent(state, 'fire-quench', { sourceId, rootId: tile.rootId, tileId: key(point), before, after: { burnState: tile.burnState, ttl: tile.ttl, wetThrough: tile.wetThrough }, reason });
}
export function wetV3FloodLanding(state: State, point: Point, sourceId: string) {
  return quenchTile(state, point, sourceId, 'flood-landing');
}
export function useWaterQuench(state: State, unitId: string, point: Point) {
  const battle = state.battle!; const unit = unitById(state,unitId)!; unit.stamina -= 18; unit.acted = true;
  const officer = officerFor(state,unit); if (officer) officer.stamina = unit.stamina;
  const events: SimEvent[] = [];
  for (const target of [point,{x:point.x+1,y:point.y},{x:point.x-1,y:point.y},{x:point.x,y:point.y+1},{x:point.x,y:point.y-1}]) {
    if (!lineClear(battle,unit,target,true)) continue;
    const event = quenchTile(state,target,unit.id,'water-tactic'); if (event) events.push(event);
  }
  return events;
}
export function validateDouse(state: State, unitId: string, point: Point) {
  const battle = state.battle!; const unit = unitById(state,unitId); const tile = tileAt(battle,point);
  const burningShip = battle.units.some((target)=>target.x===point.x&&target.y===point.y&&target.troops>0&&(target.burningTurns??0)>0);
  if (!canAct(state,unit) || !unit || Math.abs(unit.x-point.x)+Math.abs(unit.y-point.y)>1 || tile?.burnState !== 'burning' && !burningShip) return 'invalid fire douse';
  return null;
}
export function douseFire(state: State, unitId: string, point: Point) {
  const unit = unitById(state,unitId)!; const battle=state.battle!; const tile=tileAt(battle,point)!;
  const before={burnState:tile.burnState,ttl:tile.ttl,wetThrough:tile.wetThrough};
  unit.acted = true;tile.burnState='charred';tile.ttl=0;tile.fireCooldownUntilRound=battle.round+3;
  return [fireEvent(state,'fire-quench',{sourceId:unit.id,rootId:tile.rootId,tileId:key(point),unitId:unit.id,before,after:{burnState:tile.burnState,ttl:tile.ttl,wetThrough:tile.wetThrough},reason:'manual-douse'})];
}

function directionVector(dir: WindDir): Point { return dir === 'n' ? {x:0,y:-1} : dir === 'e' ? {x:1,y:0} : dir === 's' ? {x:0,y:1} : {x:-1,y:0}; }
function targetIgnitable(battle: Battle, point: Point, round: number) {
  const tile = tileAt(battle,point);
  return Boolean(tile && (tile.fuel ?? 0) > 0 && tile.burnState !== 'charred' && tile.burnState !== 'burning' && !(tile.wetThrough !== null && tile.wetThrough !== undefined && tile.wetThrough >= round) && !tile.spent);
}
function diagonalPassThroughClear(battle: Battle, point: Point, round: number) {
  const tile=tileAt(battle,point);
  return Boolean(tile&&getFireFlammability(tile)!=='none'&&(tile.burnState==='burning'||round >= (tile.fireCooldownUntilRound??0))&&!(tile.wetThrough!==null&&tile.wetThrough!==undefined&&tile.wetThrough>=round));
}
type SpreadCandidate = { source: ReturnType<typeof activeFire>[number]; target: Point; root: FireRoot; diagonal: boolean; probability: number };
function projectSource(battle: Battle, source: ReturnType<typeof activeFire>[number], root: FireRoot, vector: Point, round: number, map: Map<string, SpreadCandidate>) {
  const forward = {x:source.x+vector.x,y:source.y+vector.y};
  const perp = {x:-vector.y,y:vector.x};
  const points = [{target:forward,diagonal:false}, {target:{x:forward.x+perp.x,y:forward.y+perp.y},diagonal:true}, {target:{x:forward.x-perp.x,y:forward.y-perp.y},diagonal:true}];
  points.push({target:{x:source.x+vector.x*2,y:source.y+vector.y*2},diagonal:false});
  if (getFireFlammability(source) === 'high') points.push({target:{x:source.x+vector.x*3,y:source.y+vector.y*3},diagonal:false});
  for (const item of points) {
    if (!targetIgnitable(battle,item.target,round)) continue;
    if (item.diagonal) {
      const side = { x: item.target.x - forward.x, y: item.target.y - forward.y };
      if (!diagonalPassThroughClear(battle,forward,round) || !diagonalPassThroughClear(battle,{x:source.x+side.x,y:source.y+side.y},round)) continue;
    }
    const target = tileAt(battle,item.target)!;
    const high = getFireFlammability(target) === 'high';
    const distance = Math.abs(item.target.x-source.x)+Math.abs(item.target.y-source.y);
    const probability = Math.max(5,(item.diagonal ? target.fuel === 1 ? 10 : target.fuel === 2 ? 30 : 55 : target.fuel === 1 ? 35 : target.fuel === 2 ? 75 : 100) + (high ? 15 : 0) - Math.max(0,distance-2)*10);
    const candidate = { source, target:item.target, root, diagonal:item.diagonal, probability };
    const id = key(item.target); const previous = map.get(id);
    if (!previous || probability > previous.probability || probability === previous.probability && Number(item.diagonal) < Number(previous.diagonal) || probability === previous.probability && item.diagonal === previous.diagonal && (root.createdOrder < previous.root.createdOrder || root.createdOrder === previous.root.createdOrder && source.y*9+source.x < previous.source.y*9+previous.source.x)) map.set(id,candidate);
  }
}
function adjustedDamage(unit: BattleUnit, state: State, rate: number) {
  const officer = officerFor(state,unit); let multiplier = officer && officer.baseAttributes.intellect >= 90 ? .75 : 1;
  if (unit.statusEffects.some((effect) => effect.kind === 'fortified')) multiplier *= .8;
  return Math.floor(unit.troops*rate*Math.max(.5,multiplier));
}
function spreadAndDamage(state: State, oldBurning: ReturnType<typeof activeFire>, round: number) {
  const battle = state.battle!; const events: SimEvent[] = [];
  const damageTargets = new Map<string, string>();
  for (const tile of oldBurning) if ((tile.bornRound ?? 0) < round) for (const unit of battle.units.filter((item) => item.troops > 0 && item.x===tile.x && item.y===tile.y).sort((a,b)=>a.id.localeCompare(b.id))) {
    if (damageTargets.has(unit.id)) continue; damageTargets.set(unit.id,tile.rootId ?? '');
    const fireLevel=tile.fuel ?? 1; const percent=fireLevel===1?5:fireLevel===2?8:10; const loss=fireLevel===1?3:fireLevel===2?4:5;
    events.push(applyFireDamage(state,unit,adjustedDamage(unit,state,percent/100),loss,tile.rootId ?? '',tile.rootId ?? '',key(tile),'sustain'));
  }
  const wind=battle.windOverride?.dir ?? battle.naturalWind ?? 'e'; const vector=directionVector(wind);
  const sources=activeFire(battle).filter((tile)=>(tile.bornRound ?? 0)<=round).sort((a,b)=>a.y*9+a.x-(b.y*9+b.x));
  const candidates=new Map<string,SpreadCandidate>();
  for(const source of sources){const root=battle.fireRoots?.find((item)=>item.id===source.rootId);if(root)projectSource(battle,source,root,vector,round,candidates);}
  const ordered=[...candidates.values()].sort((a,b)=>Number(a.diagonal)-Number(b.diagonal)||(b.target && (tileAt(battle,b.target)?.fuel??0))-(tileAt(battle,a.target)?.fuel??0)||a.target.y*9+a.target.x-(b.target.y*9+b.target.x));
  const draws: Array<{candidate:SpreadCandidate;value:number}> = [];
  for(const candidate of ordered.slice(0,30)){const draw=streamNext(battle.fireCursor??1);battle.fireCursor=draw.cursor;draws.push({candidate,value:draw.value%100});}
  const sourceCounts=new Map<string,number>();let added=0;const newlyAdded:Array<{point:Point;root:FireRoot}> = [];
  for(const {candidate,value} of draws){
    if(value>=candidate.probability||added>=4||activeFire(battle).length>=10)continue;
    const root=candidate.root;const count=sourceCounts.get(key(candidate.source))??0;
    if(count>=2||root.tileIds.length>=8||!targetIgnitable(battle,candidate.target,round))continue;
    sourceCounts.set(key(candidate.source),count+1);added++;
    events.push(setBurning(state,candidate.target,root,root.id,'spread'));newlyAdded.push({point:candidate.target,root});
  }
  for(const root of battle.fireRoots??[]){
    if(!root.rallyTriggered&&root.tileIds.length>=4){root.rallyTriggered=true;const near=newlyAdded.filter((entry)=>entry.root.id===root.id).map((entry)=>entry.point);for(const unit of battle.units.filter((item)=>item.troops>0&&near.some((point)=>Math.abs(item.x-point.x)+Math.abs(item.y-point.y)<=1)))events.push(applyFireDamage(state,unit,0,4,root.id,root.id,'','camp-chain'));}
  }
  for(const tile of oldBurning.filter((item)=>(item.bornRound??0)<round&&item.hasWarehouse&&!item.warehouseDetonated).sort((a,b)=>a.y*9+a.x-(b.y*9+b.x))){
    const warehouse=tileAt(battle,tile);if(!warehouse||warehouse.warehouseDetonated)continue;warehouse.warehouseDetonated=true;
    for(const point of [{x:tile.x,y:tile.y},{x:tile.x+1,y:tile.y},{x:tile.x-1,y:tile.y},{x:tile.x,y:tile.y+1},{x:tile.x,y:tile.y-1}]){
      for(const unit of battle.units.filter((item)=>item.troops>0&&item.x===point.x&&item.y===point.y).sort((a,b)=>a.id.localeCompare(b.id)))events.push(applyFireDamage(state,unit,adjustedDamage(unit,state,.04),6,tile.rootId??'',tile.rootId??'',key(point),'depot-blast'));
    }
    if (battle.defenderSupply !== undefined) {
      const burn = Math.max(30, Math.ceil((battle.defenderSupplyInitial ?? battle.defenderSupply) * .4));
      const actualBurn = Math.min(burn, battle.defenderSupply);
      battle.defenderSupply = Math.max(0, battle.defenderSupply - actualBurn);
      battle.defenderFoodConsumed = (battle.defenderFoodConsumed ?? 0) + actualBurn;
      events.push(fireEvent(state, 'event-defender-supply-burn', {
        tileId: key(tile),
        amount: actualBurn,
        remaining: battle.defenderSupply,
      }));
    }
    events.push(fireEvent(state,'depot-blast',{rootId:tile.rootId,tileId:key(tile),sourceId:tile.rootId,reason:'warehouse',before:false,after:true}));
  }
  return events;
}

export function advanceV3Environment(state: State) {
  const battle=state.battle!; const round=battle.round; ensureRoundLedgers(battle);
  const oldBurning=activeFire(battle).map((tile)=>({...tile}));
  const events=spreadAndDamage(state,oldBurning,round);
  // Burning ships are mobile fire sources: resolve them from their current coordinates each environment step.
  const wind = battle.windOverride?.dir ?? battle.naturalWind ?? 'e';
  const vector = directionVector(wind);
  const burningShips = battle.units.filter((unit) => !unit.eliminated && unit.troops > 0 && (unit.burningTurns ?? 0) > 0
    && officerFor(state, unit)?.troopType === 'naval').sort((a, b) => a.id.localeCompare(b.id));
  for (const ship of burningShips) {
    const source = { x: ship.x, y: ship.y };
    events.push(applyFireDamage(state, ship, adjustedDamage(ship, state, .08), 4, ship.id, null, key(source), 'warship-sustain'));
    const point = { x: source.x + vector.x, y: source.y + vector.y };
    const target = tileAt(battle, point);
    const occupant = battle.units.find((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y);
    const targetIsShip = Boolean(occupant && officerFor(state, occupant)?.troopType === 'naval');
    const targetIsLand = Boolean(target && isTileIgnitable(battle, point));
    if ((targetIsShip || targetIsLand) && !(target?.burnState === 'burning') && (!occupant || (occupant.burningTurns ?? 0) <= 0)) {
      const draw = streamNext(battle.fireCursor ?? 1); battle.fireCursor = draw.cursor;
      if (draw.value % 100 < 45) {
        if (targetIsShip && occupant) {
          occupant.burningTurns = 3; delete occupant.fireCooldownUntilRound;
          events.push(fireEvent(state, 'fire-start', { sourceId: ship.id, rootId: null, tileId: key(point), unitId: occupant.id, before: { burningTurns: 0 }, after: { burningTurns: 3 }, reason: 'warship-spread' }));
        } else if (targetIsLand) {
          const root = createRoot(battle, point);
          events.push(setBurning(state, point, root, ship.id, 'warship-spread'));
        }
      }
    }
    ship.burningTurns = (ship.burningTurns ?? 1) - 1;
    if (ship.burningTurns <= 0 || ship.troops <= 0 || ship.eliminated) {
      ship.burningTurns = 0;
      ship.fireCooldownUntilRound = battle.round + 3;
    }
  }
  for(const tile of battle.tiles){
    if(tile.burnState==='burning'&&(tile.bornRound??round)<round){const before={burnState:tile.burnState,ttl:tile.ttl};tile.ttl=(tile.ttl??0)-1;if(tile.ttl<=0){tile.ttl=0;tile.burnState='charred';tile.fireCooldownUntilRound=round+3;tile.spent=false;events.push(fireEvent(state,'tile-char',{rootId:tile.rootId,tileId:key(tile),before,after:{burnState:tile.burnState,ttl:tile.ttl,fireCooldownUntilRound:tile.fireCooldownUntilRound},reason:'ttl-expired'}));}}
    if(tile.wetThrough===round)tile.wetThrough=null;
  }
  if(battle.windOverride){battle.windOverride.remainingEnvSteps-=1;if(battle.windOverride.remainingEnvSteps<=0)battle.windOverride=null;}
  for(const unit of battle.units){if(unit.eliminated||unit.troops<=0){if((unit.burningTurns??0)>0&&officerFor(state,unit)?.troopType==='naval')unit.fireCooldownUntilRound=battle.round+3;unit.acted=true;unit.burningTurns=0;continue;}unit.acted=false;unit.statusEffects=unit.statusEffects.map((effect)=>({...effect,remainingRounds:effect.remainingRounds-1})).filter((effect)=>effect.remainingRounds>0);const tile=tileAt(battle,unit);const ownCamp=unit.factionId===battle.attackerFactionId&&battle.attackerCamp||unit.factionId===battle.defenderFactionId&&battle.defenderCamp;if(tile?.terrain==='camp'&&ownCamp&&tile.x===ownCamp.x&&tile.y===ownCamp.y)unit.morale=Math.min(100,(unit.morale??80)+5);}
  if(battle.attackerSupply!==undefined){const alive=battle.units.filter((unit)=>unit.factionId===battle.attackerFactionId&&unit.troops>0&&!unit.eliminated).reduce((sum,unit)=>sum+unit.troops,0);const use=expeditionSupplyCostPerRound(alive);battle.attackerSupply=Math.max(0,battle.attackerSupply-use);events.push({type:'event-expedition-supply-consumed',step:state.step+1,amount:use,remaining:battle.attackerSupply});}
  if(battle.defenderSupply!==undefined&&battle.type==='siege'){const alive=battle.units.filter((unit)=>unit.factionId===battle.defenderFactionId&&unit.troops>0&&!unit.eliminated).reduce((sum,unit)=>sum+unit.troops,0);const use=defenderSupplyCostPerRound(alive);const consumed=Math.min(use,battle.defenderSupply);battle.defenderSupply=Math.max(0,battle.defenderSupply-use);battle.defenderFoodConsumed=(battle.defenderFoodConsumed??0)+consumed;events.push({type:'event-defender-supply-consumed',step:state.step+1,amount:consumed,remaining:battle.defenderSupply});}
  const starve=(side:'attacker'|'defender')=>{
    const supply=side==='attacker'?battle.attackerSupply:battle.defenderSupply;
    if(supply!==0)return;
    if(side==='attacker')battle.attackerStarveRounds=(battle.attackerStarveRounds??0)+1;
    else battle.defenderStarveRounds=(battle.defenderStarveRounds??0)+1;
    const factionId=side==='attacker'?battle.attackerFactionId:battle.defenderFactionId;
    for(const unit of battle.units.filter((item)=>item.factionId===factionId&&item.troops>0&&!item.eliminated)){
      unit.morale=Math.max(0,(unit.morale??80)-18);
      applyBattleLoss(unit, Math.max(10,Math.ceil(unit.troops*.12)), 'attrition');
    }
    events.push({type:'event-supply-starvation',step:state.step+1,side,starveRounds:side==='attacker'?battle.attackerStarveRounds:battle.defenderStarveRounds});
    events.push(...resolveZeroTroopUnits(state));
  };
  starve('attacker');
  if(state.battle)starve('defender');
  return events;
}

export function advanceV3Round(state: State) {
  const battle=state.battle!;
  const nextRound=battle.round+1; const events:SimEvent[]=[];
  if(battle.plannedWindRound===nextRound){const before=battle.naturalWind??'e'; battle.naturalWind=battle.plannedNaturalWind??before;const windEvent=fireEvent(state,'wind-shift',{before:{wind:before},after:{wind:battle.naturalWind},reason:'natural',cursor:battle.windCursor});windEvent.round=nextRound;events.push(windEvent);battle.plannedWindRound=nextRound+3;battle.plannedNaturalWind=drawWindPlan(battle,battle.naturalWind??'n');}
  battle.round=nextRound;battle.fireAttempts=[];battle.formationChangedSides=[];
  ensureRoundLedgers(battle);
  return events;
}
