import { drawUint32 } from './prng.js';
import { applyExperienceGain, duelRoundResolution, duelStrikeDamage, isFourWayAdjacent, tacticChancePercent, tacticDamage, tacticTierForIntellect } from './m1Formulas.js';
import { cloneState, event, illegal } from './strategic.js';
import { derivedOfficerAttributes } from './scenario.js';
import { settleFactions } from './factions.js';
import { resolveDuelRound, canTriggerDuel, type DuelAction } from './duel.js';
import type { Battle, BattleTile, BattleUnit, Command, CommandPreview, Officer, SimEvent, State, Transition, TroopType, Terrain } from './types.js';

export const troopProfiles: Record<TroopType, { movement: number; terrainCosts: Record<Terrain, number>; attackRange: number }> = {
  mobile: { movement: 4, terrainCosts: { plain: 1, water: 2, mountain: 3, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 1 },
  guard: { movement: 3, terrainCosts: { plain: 1, water: 3, mountain: 2, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 1 },
  archer: { movement: 3, terrainCosts: { plain: 1, water: 3, mountain: 2, forest: 2, wall: 999, gate: 1, camp: 1 }, attackRange: 3 },
  naval: { movement: 3, terrainCosts: { plain: 2, water: 1, mountain: 3, forest: 3, wall: 999, gate: 2, camp: 2 }, attackRange: 2 },
};
export const nationalTroopProfiles = { ...troopProfiles, mobile: { ...troopProfiles.mobile, movement: 6, terrainCosts: { ...troopProfiles.mobile.terrainCosts, water: 3 } }, guard: { ...troopProfiles.guard, movement: 4 }, archer: { ...troopProfiles.archer, movement: 4 }, naval: { ...troopProfiles.naval, movement: 5 } };
function profileFor(state: State, troopType: TroopType) { return state.scenarioId === 'national-campaign' ? nationalTroopProfiles[troopType] : troopProfiles[troopType]; }
export function nationalTacticChance(actorIntellect: number, targetIntellect: number, actorLevel: number, targetLevel: number, terrainBonus = 0, specialistBonus = 0, distance = 0) {
  const raw = 50 + Math.floor((actorIntellect - targetIntellect) / 2) + 3 * (actorLevel - targetLevel) + terrainBonus + Math.min(12, specialistBonus) - distance * 4;
  return Math.max(10, Math.min(90, raw));
}
type Point = { x: number; y: number };
function getBattle(state: State): Battle | null { return state.battle; }
function getUnit(state: State, id: string): BattleUnit | undefined { return state.battle?.units.find((item) => item.id === id); }
function getTile(battle: Battle, x: number, y: number): BattleTile | undefined { return battle.tiles.find((tile) => tile.x === x && tile.y === y); }
function adjacentPoints(x: number, y: number): Point[] { return [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]; }
function manhattan(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function hasWallBetween(battle: Battle, from: Point, to: Point) { let x=from.x,y=from.y; const dx=Math.abs(to.x-from.x),dy=Math.abs(to.y-from.y),sx=x<to.x?1:-1,sy=y<to.y?1:-1; let err=dx-dy; while(x!==to.x||y!==to.y){const e2=2*err;if(e2>-dy){err-=dy;x+=sx;}if(e2<dx){err+=dx;y+=sy;}if((x!==to.x||y!==to.y)&&getTile(battle,x,y)?.terrain==='wall')return true;}return false; }


function battleDraft(state: State) { return cloneState({ ...state, events: [] }); }
function transitionApplied(state: State, next: State, events: SimEvent[]): Transition { next.step += 1; next.events = state.events.concat(events); return { outcome: 'applied', state: next, eventLog: events }; }

function tileKey({ x, y }: Point) { return `${x},${y}`; }

function shortestTileCosts(battle: Battle, actor: BattleUnit, troopType: TroopType, starts: Point[], budget: number, reverse = false) {
  const costsSeen = new Map(starts.map((point) => [tileKey(point), 0]));
  const queue = starts.map((point) => ({ point, cost: 0 }));
  while (queue.length > 0) {
    queue.sort((left, right) => left.cost - right.cost);
    const current = queue.shift()!;
    if (current.cost !== costsSeen.get(tileKey(current.point))) continue;
    for (const point of adjacentPoints(current.point.x, current.point.y)) {
      if (battle.gates?.some((g) => g.x === point.x && g.y === point.y && g.gateHp > 0)) continue;
      const tile = getTile(battle, point.x, point.y); if (!tile) continue;
      if (battle.units.some((unit) => unit.factionId !== actor.factionId && unit.x === point.x && unit.y === point.y)) continue;
      // A reverse search pays the cost of entering the tile it just came from.
      const terrain = reverse ? getTile(battle, current.point.x, current.point.y)!.terrain : tile.terrain;
      const total = current.cost + (battle.width === 9 ? nationalTroopProfiles : troopProfiles)[troopType].terrainCosts[terrain];
      const key = tileKey(point);
      if (total > budget || (costsSeen.get(key) ?? Infinity) <= total) continue;
      costsSeen.set(key, total); queue.push({ point, cost: total });
    }
  }
  return costsSeen;
}

export function computeReachableTiles(state: State, unitId: string, toward?: Point): Point[] {
  const battle = getBattle(state); const actor = getUnit(state, unitId);
  if (!battle || !actor?.officerId || actor.troops <= 0) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer) return [];
  const mount = state.equipment.find((item) => item.category === 'mount' && officer.equipmentIds.includes(item.id));
  const budget = Math.max(1, profileFor(state, officer.troopType).movement + (mount?.movementModifier ?? 0) - Number(actor.statusEffects.some(({ kind }) => kind === 'slowed')));
  const steps = shortestTileCosts(battle, actor, officer.troopType, [actor], budget);
  const occupied = new Set(battle.units.map(tileKey));
  const reachable = [...steps.keys()].filter((key) => !occupied.has(key)).map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x: x!, y: y! };
  });
  if (!toward) return reachable;

  const range = profileFor(state, officer.troopType).attackRange;
  const approach = battle.tiles.filter((point) => manhattan(point, toward) >= 1 && manhattan(point, toward) <= range
    && (!occupied.has(tileKey(point)) || tileKey(point) === tileKey(actor)));
  const remaining = shortestTileCosts(battle, actor, officer.troopType, approach, Infinity, true);
  const costToGoal = (point: Point) => remaining.get(tileKey(point)) ?? Infinity;
  return reachable.filter((point) => costToGoal(point) < costToGoal(actor)).sort((a, b) => costToGoal(a) - costToGoal(b));
}

function livingUnits(battle: Battle, factionId: string | null): BattleUnit[] { return battle.units.filter((item) => item.factionId === factionId && item.troops > 0); }
function adjacentFriendlyCity(state: State, cityId: string, factionId: string | null) {
  if (!factionId) return undefined;
  return state.cities.find((city) => city.id !== cityId && city.factionId === factionId && city.edges.some((edgeId) => {
    const edge = state.edges.find((item) => item.id === edgeId); return edge?.from === cityId || edge?.to === cityId;
  }));
}

function settle(state: State, attackerWon: boolean, defenderRetreatId?: string): { state: State; events: SimEvent[] } {
  const battle = state.battle;
  if (!battle) return { state, events: [] };
  const target = state.cities.find((city) => city.id === battle.targetCityId);
  const source = state.cities.find((city) => city.id === battle.sourceCityId);
  if (!target || !source) return { state, events: [] };
  const attackers = battle.units.filter((item) => item.factionId === battle.attackerFactionId);
  const defenders = battle.units.filter((item) => item.factionId !== battle.attackerFactionId);
  const remaining = (units: BattleUnit[]) => units.reduce((sum, unit) => sum + Math.max(0, unit.troops), 0);
  const events: SimEvent[] = [event(state, 'event-battle-settlement', {
    attackerWon, attackerFactionId: battle.attackerFactionId, defenderFactionId: battle.defenderFactionId,
    sourceCityId: source.id, targetCityId: target.id, battleType: battle.type,
    attackerLosses: battle.attackerInitialTroops === undefined ? null : Math.max(0, battle.attackerInitialTroops - remaining(attackers)),
    defenderLosses: battle.defenderInitialTroops === undefined ? null : Math.max(0, battle.defenderInitialTroops - remaining(defenders)),
    gateDefenseRemaining: battle.gateDefense,
  })];
  const moveOfficer = (unit: BattleUnit, cityId: string | null, status: Officer['status']) => {
    if (!unit.officerId) return;
    const officer = state.officers.find((item) => item.id === unit.officerId); if (!officer) return;
    officer.captorFactionId = status === 'captured' ? (unit.factionId === battle.attackerFactionId ? battle.defenderFactionId : battle.attackerFactionId) : null;
    officer.status = status === 'captured' && !officer.captorFactionId ? 'inactive' : status;
    if (officer.status === 'captured') events.push(event(state, 'event-prisoner-captured', { officerId: officer.id, factionId: officer.captorFactionId, cityId: target.id }));
    if (officer.status === 'inactive') officer.factionId = null;
    officer.cityId = cityId; officer.expeditionUnitId = null;
    officer.troops = Math.max(0, unit.troops); officer.stamina = Math.max(0, unit.stamina); officer.statusEffects = [];
    if (cityId) {
      const city = state.cities.find((item) => item.id === cityId);
      if (city && !city.stationedOfficers.includes(officer.id)) city.stationedOfficers.push(officer.id);
    }
  };
  for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => !battle.units.some((unit) => unit.officerId === id));
  if (attackerWon) {
    target.factionId = battle.attackerFactionId; target.defense = 0; target.fortified = false;
    if (state.scenarioId === 'national-campaign') {
      const roll = drawUint32(state.prng); state.prng = roll.next;
      target.order = Math.max(0, (target.order ?? 50) - (10 + roll.value % 11));
      target.cooldownMonths = 1;
    }
    if (target.delegation) target.delegation = null;
    target.garrison = state.scenarioId === 'national-campaign' ? 0 : attackers.reduce((sum, unit) => sum + Math.max(0, unit.troops), 0);
    for (const unit of attackers) {
      if (unit.troops > 0) moveOfficer(unit, target.id, 'stationed');
      else if (source.factionId === battle.attackerFactionId) moveOfficer(unit, source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
    }
    for (const unit of defenders) if (unit.officerId) {
      const officer = state.officers.find((item) => item.id === unit.officerId);
      const retreat = defenderRetreatId ? state.cities.find(({ id }) => id === defenderRetreatId) : officer ? adjacentFriendlyCity(state, target.id, officer.factionId) : undefined;
      moveOfficer(unit, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
    for (const officerId of [...target.stationedOfficers]) {
      const officer = state.officers.find((item) => item.id === officerId);
      if (!officer || officer.factionId === battle.attackerFactionId) continue;
      target.stationedOfficers = target.stationedOfficers.filter((id) => id !== officerId);
      const retreat = adjacentFriendlyCity(state, target.id, officer.factionId);
      const synthetic: BattleUnit = { id: `retreat-${officerId}`, officerId, factionId: officer.factionId, x: 0, y: 0, troops: defenderRetreatId ? Math.max(0, officer.troops - 15) : officer.troops, stamina: officer.stamina, acted: false, statusEffects: [] };
      moveOfficer(synthetic, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
  } else {
    for (const unit of attackers) {
      if (state.scenarioId === 'national-campaign') unit.troops = Math.max(0, unit.troops - Math.ceil(unit.troops * .15));
      if (source.factionId === battle.attackerFactionId) moveOfficer(unit, source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
      if (state.scenarioId !== 'national-campaign') source.garrison += Math.max(0, unit.troops);
    }
    for (const unit of defenders) if (unit.officerId) moveOfficer(unit, target.id, 'stationed');
    const neutral = defenders.find((item) => item.officerId === null);
    if (neutral) target.garrison = Math.max(0, neutral.troops);
  }
  if (!attackerWon) source.garrison = Math.max(0, source.garrison);
  const thresholds = [100, 200, 350, 500];
  const awardExperience = (unit: BattleUnit, source: 'participation' | 'victory') => {
    if (!unit.officerId || unit.troops <= 0) return;
    const key = `${battle.id}:${unit.officerId}:${source}`;
    if (state.awards.includes(key)) return;
    state.awards.push(key);
    const officer = state.officers.find((item) => item.id === unit.officerId);
    if (!officer) return;
    const oldLevel = officer.level;
    const result = applyExperienceGain(officer.experience, officer.level, 20, thresholds, officer.baseAttributes.martial);
    officer.experience = result.experience; officer.level = result.level;
    if (result.leveledUp) {
      officer.baseAttributes.martial = result.attribute; officer.troopLimit += 40;
      if (!officer.tacticIds.includes('tactic-disrupt')) officer.tacticIds.push('tactic-disrupt');
      if (result.level > oldLevel) events.push(event(state, 'event-upgrade-unlock', { officerId: officer.id }));
    }
  };
  for (const unit of battle.units) {
    awardExperience(unit, 'participation');
    if (attackerWon && unit.factionId === battle.attackerFactionId) awardExperience(unit, 'victory');
  }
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

function maybeSettle(state: State): { settled: boolean; events: SimEvent[] } {
  const battle = state.battle; if (!battle) return { settled: false, events: [] };
  const defendersRemaining = battle.units.filter((item) => item.factionId !== battle.attackerFactionId && item.troops > 0).length;
  const attackersRemaining = livingUnits(battle, battle.attackerFactionId).length;
  const gateBroken = battle.type !== 'siege' || battle.gateDefense === 0 || (state.scenarioId === 'national-campaign' && defendersRemaining === 0);
  if (attackersRemaining === 0 || defendersRemaining === 0 && gateBroken) {
    const settled = settle(state, defendersRemaining === 0 && gateBroken); return { settled: true, events: settled.events };
  }
  return { settled: false, events: [] };
}

function attackPlan(state: State, command: Extract<Command, { type: 'battleAttack' }>) {
  const battle = state.battle!;
  const attacker = getUnit(state, command.attackerUnitId); const defender = getUnit(state, command.defenderUnitId);
  const gateAttack = battle.type === 'siege' && battle.gateDefense > 0 && attacker?.factionId === battle.attackerFactionId && defender?.troops === 0;
  if (!attacker || !defender || attacker.troops <= 0 || attacker.factionId !== battle.activeFactionId || defender.factionId === attacker.factionId || attacker.acted || (!gateAttack && defender.troops <= 0)) return null;
  const distance = manhattan(attacker, defender);
  if (distance < 1 || distance > attackRange(state, attacker)) return null;
  const attackerOfficer = attacker.officerId ? state.officers.find(({ id }) => id === attacker.officerId) : undefined;
  if (attackerOfficer?.troopType === 'archer' && distance > 1) {
    if (hasWallBetween(battle, attacker, defender)) return null;
  }
  const attrs = (unit: BattleUnit) => unit.officerId ? derivedOfficerAttributes(state, unit.officerId) : { martial: 20, intellect: 20, command: 20, defense: 10, troopLimit: 200, stamina: 100 };
  const damageAgainst = (damage: number, target: BattleUnit) => {
    const troopType = state.officers.find(({ id }) => id === target.officerId)?.troopType;
    const water = getTile(battle, target.x, target.y)?.terrain === 'water';
    const defenseBonus = troopType === 'guard' && state.scenarioId === 'national-campaign' || troopType === 'naval' && water;
    return Math.max(1, Math.floor(damage * (defenseBonus ? 0.9 : 1) * (target.statusEffects.some(({ kind }) => kind === 'fortified') ? 0.75 : 1)));
  };
  const a = attrs(attacker), d = attrs(defender);
  if (state.scenarioId === 'national-campaign') {
    const attackerType = state.officers.find(({ id }) => id === attacker.officerId)?.troopType ?? 'guard';
    const defenderType = state.officers.find(({ id }) => id === defender.officerId)?.troopType ?? 'guard';
    const matrix: Record<TroopType, Record<TroopType, number>> = {
      guard: { guard: 1, mobile: .9, archer: 1.1, naval: .8 }, mobile: { guard: 1.1, mobile: 1, archer: 1.2, naval: .75 },
      archer: { guard: 1.1, mobile: .85, archer: 1, naval: .85 }, naval: { guard: .95, mobile: .9, archer: .9, naval: 1 },
    };
    const terrain = getTile(battle, defender.x, defender.y)?.terrain ?? 'plain';
    const terrainMult = attackerType === 'naval' ? (terrain === 'water' ? 1.15 : .8) : attackerType === 'archer' && distance === 1 ? .75 : 1;
    const factor = attacker.troops <= 1 ? .03 : .05 + .95 * Math.sqrt(Math.min(1, attacker.troops / 600));
    const attackPower = 60 + a.martial * 1.15 + a.command * .55;
    const defensePower = 30 + d.defense * .5;
    const raw = Math.floor(attackPower * factor * Math.max(.1, matrix[attackerType][defenderType]) * terrainMult * 100 / (100 + defensePower));
    const jitter = 0;
    const damage = Math.max(1, Math.min(defender.troops, raw + jitter));
    const counter = defender.troops > 0 && distance <= attackRange(state, defender) ? Math.max(1, Math.min(attacker.troops, Math.floor((30 + d.martial * 1.15 + d.command * .55) * (defender.troops <= 1 ? .03 : .05 + .95 * Math.sqrt(Math.min(1, defender.troops / 600))) * .6 * 100 / (100 + 30 + a.defense * .5)))) : 0;
    return { damage, counter };
  }
  const navalBonus = attackRange(state, attacker) === 2 && getTile(battle, attacker.x, attacker.y)?.terrain === 'water' ? 4 : 0;
    const damage = damageAgainst(Math.floor(a.martial / 4) + 10 + navalBonus - Math.floor(d.defense / 10), defender);
  const counter = distance <= attackRange(state, defender) ? damageAgainst(Math.floor(d.martial / 5) + 5 - Math.floor(a.defense / 12), attacker) : 0;
  return { damage, counter };
}

function attackRange(state: State, unit: BattleUnit) {
  return profileFor(state, state.officers.find(({ id }) => id === unit.officerId)?.troopType ?? 'guard').attackRange;
}

function attack(state: State, command: Extract<Command, { type: 'battleAttack' }>): Transition {
  const next = battleDraft(state); const gateMatch = command.defenderUnitId.match(/^gate:(\d+),(\d+)$/);
  if (gateMatch && next.scenarioId === 'national-campaign' && next.battle?.gates) {
    const attacker = getUnit(next, command.attackerUnitId); const gate = next.battle.gates.find((g) => g.x === Number(gateMatch[1]) && g.y === Number(gateMatch[2]));
    const defenders = next.battle.units.some((u) => u.factionId !== next.battle!.attackerFactionId && u.troops > 0);
    if (!attacker || !gate || !defenders || attacker.factionId !== next.battle.activeFactionId || gate.gateHp <= 0 || manhattan(attacker, gate) > attackRange(next, attacker)) return illegal(state, 'invalid gate attack');
    const roll = drawUint32(next.prng); next.prng = roll.next; const damage = Math.max(1, Math.floor((60 + (attacker.officerId ? derivedOfficerAttributes(next, attacker.officerId).martial * 1.15 : 20) * .05 * 100 / 130)) + (roll.value % 7) - 3);
    gate.gateHp = Math.max(0, gate.gateHp - damage); if (gate.gateHp === 0) { const tile = getTile(next.battle, gate.x, gate.y); if (tile) tile.terrain = 'plain'; } next.battle.gateDefense = next.battle.gates.reduce((sum, g) => sum + g.gateHp, 0); attacker.acted = true;
    return transitionApplied(state, next, [event(state, 'event-attack-resolve', { damage, gate: command.defenderUnitId })]);
  }
  const plan = attackPlan(state, command); if (!plan) return illegal(state, 'invalid attack');
  const attacker = getUnit(next, command.attackerUnitId)!; const defender = getUnit(next, command.defenderUnitId)!;
  const roll = next.scenarioId === 'national-campaign' ? drawUint32(next.prng) : null; if (roll) next.prng = roll.next;
  const damage = Math.max(1, Math.min(defender.troops, plan.damage + (roll ? (roll.value % 7) - 3 : 0)));
  defender.troops = Math.max(0, defender.troops - damage); attacker.acted = true; attacker.damageDealt = (attacker.damageDealt ?? 0) + damage;
  // The five-city slice retains M2's gate attrition on either side's strike.
  if (next.battle!.type === 'siege' && (state.scenarioId === 'five-city' || attacker.factionId === next.battle!.attackerFactionId)) {
    next.battle!.gateDefense = Math.max(0, next.battle!.gateDefense - Math.max(1, Math.floor(plan.damage / 2)));
  }
  if (defender.troops > 0) attacker.troops = Math.max(0, attacker.troops - plan.counter);
  const events: SimEvent[] = [event(state, 'event-attack-resolve', { damage })];
  events.push(...maybeSettle(next).events);
  return transitionApplied(state, next, events);
}

function tacticPlan(state: State, command: Extract<Command, { type: 'battleUseTactic' }>) {
  const battle = state.battle!;
  const actor = getUnit(state, command.unitId); const target = getUnit(state, command.targetUnitId);
  const data = state.tactics.find((item) => item.id === command.tacticId);
  const officer = state.officers.find(({ id }) => id === actor?.officerId);
  if (!actor || !target || !data || !officer || actor.troops <= 0 || target.troops <= 0 || actor.acted || actor.factionId !== battle.activeFactionId || actor.stamina < data.staminaCost || manhattan(actor, target) > data.range) return { reason: 'invalid tactic' } as const;
  if (!officer.tacticIds.includes(data.id) || (data.category === 'control') === (target.factionId === actor.factionId)) return { reason: 'invalid tactic target' } as const;
  const targetOfficer = state.officers.find(({ id }) => id === target.officerId);
  const distance = manhattan(actor, target);
  const terrain = getTile(battle, target.x, target.y)?.terrain;
  const nearWater = battle.tiles.some((tile) => tile.terrain === 'water' && manhattan(tile, target) <= 1);
  const bonus = data.id === 'tactic-flood' ? (nearWater ? 25 : -15)
    : data.id === 'tactic-fire' ? (terrain === 'water' ? -20 : 5)
      : data.id === 'tactic-ambush' ? (terrain === 'mountain' ? 25 : -5) : 0;
  const terrainBonus = data.id === 'tactic-fire' && terrain === 'forest' ? 10 : data.id === 'tactic-flood' && nearWater ? 10 : data.id === 'tactic-ambush' && (terrain === 'mountain' || terrain === 'forest') ? 8 : 0;
  const chance = state.scenarioId === 'national-campaign'
    ? nationalTacticChance(officer.baseAttributes.intellect, targetOfficer?.baseAttributes.intellect ?? 0, officer.level, targetOfficer?.level ?? 0, terrainBonus, officer.tacticIds.includes('tactic-repair') && data.id === 'tactic-repair' ? 12 : 0, distance)
    : tacticChancePercent(distance, officer.baseAttributes.intellect, targetOfficer?.baseAttributes.intellect ?? 0, officer.level, targetOfficer?.level ?? 0, bonus, state.ruleMode);
  if (state.scenarioId === 'national-campaign') {
    const tier = tacticTierForIntellect(officer.baseAttributes.intellect);
    const required: Record<string, number> = { 'tactic-fire': 1, 'tactic-disrupt': 1, 'tactic-rally': 1, 'tactic-repair': 1, 'tactic-flood': 2, 'tactic-ambush': 2, 'tactic-rockfall': 2, 'tactic-feint': 2, 'tactic-heal': 2 };
    if (tier < (required[data.id] ?? 1)) return { reason: 'insufficient tactic tier' } as const;
    if (data.id === 'tactic-rockfall' && terrain !== 'mountain' || data.id === 'tactic-ambush' && terrain !== 'mountain' && terrain !== 'forest') return { reason: 'invalid tactic terrain' } as const;
  }
  const damage = (roll: number) => {
    if (state.scenarioId === 'national-campaign') {
      const ratio = (min: number, max: number) => min + (Math.abs(roll) % 100) / 100 * (max - min);
      if (data.id === 'tactic-feint' || data.id === 'tactic-rally' || data.id === 'tactic-heal' || data.id === 'tactic-repair') return 0;
      let multiplier = data.id === 'tactic-fire' ? ratio(.08, .25) : data.id === 'tactic-flood' ? ratio(.06, .22) : data.id === 'tactic-ambush' ? ratio(.08, .25) : data.id === 'tactic-rockfall' ? ratio(.10, .28) : ratio(0, .05);
      if (data.id === 'tactic-fire' && terrain === 'forest') multiplier = Math.min(.25, multiplier + .10);
      if (data.id === 'tactic-fire' && terrain === 'water' || data.id === 'tactic-flood' && terrain !== 'water') multiplier *= .5;
      return Math.floor(target.troops * multiplier);
    }
    const base = tacticDamage(officer.baseAttributes.intellect, target.troops, roll, 0, state.ruleMode);
    switch (data.id) {
      case 'tactic-fire': return Math.floor(base / (terrain === 'water' ? 6 : 3));
      case 'tactic-flood': return Math.floor(base / (nearWater ? 2 : 5));
      case 'tactic-ambush': return Math.floor(base * (terrain === 'mountain' ? 1 : 0.75));
      default: return data.category === 'control' ? base : 0;
    }
  };
  return { chance, damage, data, duration: data.id === 'tactic-flood' && !nearWater || data.id === 'tactic-ambush' ? 1 : 2 } as const;
}

function tactic(state: State, command: Extract<Command, { type: 'battleUseTactic' }>): Transition {
  const plan = tacticPlan(state, command); if ('reason' in plan) return illegal(state, plan.reason);
  const next = battleDraft(state); const actor = getUnit(next, command.unitId)!; const target = getUnit(next, command.targetUnitId)!;
  const draw = drawUint32(next.prng); next.prng = draw.next; const success = draw.value % 100 < plan.chance;
  actor.stamina -= plan.data.staminaCost; actor.acted = true;
  next.officers.find(({ id }) => id === actor.officerId)!.stamina = actor.stamina;
  const damage = success ? plan.damage(draw.value % 6) : 0;
  if (success) {
    target.troops = Math.max(0, target.troops - damage);
    const kind = plan.data.effect ?? (plan.data.category === 'control' ? 'disrupted' : 'rallied');
    const effect = { kind, remainingRounds: plan.duration };
    if (kind === 'rallied') { target.stamina = Math.min(100, target.stamina + 30); target.morale = Math.min(100, (target.morale ?? 80) + 15); }

    else target.statusEffects = [...target.statusEffects.filter((status) => status.kind !== kind), effect];
    if (plan.data.id === 'tactic-heal' && next.scenarioId === 'national-campaign') {
      const maxTroops = target.officerId ? Math.max(target.troops, next.officers.find(({ id }) => id === target.officerId)?.troopLimit ?? target.troops) : target.troops;
      const hasMedkit = Boolean(actor.officerId && next.officers.find(({ id }) => id === actor.officerId)?.equipmentIds.some((id) => next.equipment.find((item) => item.id === id)?.category === 'aid'));
      const heal = Math.min(Math.ceil(maxTroops * (hasMedkit ? .15 : .10)), 80);
      target.troops = Math.min(maxTroops, target.troops + heal);
    }
    if (plan.data.id === 'tactic-feint' && target.morale !== undefined) target.morale = Math.max(0, target.morale - 15);
    if (plan.data.id === 'tactic-ambush' && target.morale !== undefined) target.morale = Math.max(0, target.morale - 10);
    if (plan.data.id === 'tactic-flood') {
      const dx = Math.sign(target.x - actor.x); const dy = Math.sign(target.y - actor.y); const nx = target.x + dx; const ny = target.y + dy;
      if (getTile(next.battle!, nx, ny) && !next.battle!.units.some((unit) => unit !== target && unit.x === nx && unit.y === ny)) { target.x = nx; target.y = ny; }
    }
    if (plan.data.id === 'tactic-repair' && next.battle!.type === 'siege' && actor.factionId === next.battle!.defenderFactionId) next.battle!.gateDefense = Math.min(next.battle!.maxGateHp ?? next.battle!.gateDefense + 10, next.battle!.gateDefense + 10);

  }
  const events: SimEvent[] = success ? [] : [event(state, 'event-legal-attempt-failed')];
  events.push(event(state, 'event-tactic-resolve', { success, damage }));
  events.push(...maybeSettle(next).events);
  return transitionApplied(state, next, events);
}

function duelChallengeValid(state: State, battle: Battle, challenger?: BattleUnit, challenged?: BattleUnit) {
  if (!challenger || !challenged || !challenger.officerId || !challenged.officerId) return false;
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
    if (next.scenarioId === 'national-campaign') {
      for (const unit of next.battle.units.filter((item) => item.factionId === challenged.factionId)) unit.morale = Math.max(0, (unit.morale ?? 80) - 8);
    } else challenged.troops = Math.max(0, challenged.troops - 10);
    next.battle.pendingDuel = null;
    return transitionApplied(state, next, [event(state, 'event-duel-outcome', { result: 'declined', moralePenalty: next.scenarioId === 'national-campaign' ? 8 : 0 }), ...maybeSettle(next).events]);
  }
  if (next.scenarioId === 'national-campaign') {
    const cMartial = challenger.officerId ? derivedOfficerAttributes(next, challenger.officerId).martial : 0;
    const dMartial = challenged.officerId ? derivedOfficerAttributes(next, challenged.officerId).martial : 0;
    next.battle.activeDuel = { round: 1, maxRounds: 10, challengerId: challenger.id, defenderId: challenged.id, challengerStamina: 100, defenderStamina: 100, challengerHp: 100, defenderHp: 100, challengerMartial: cMartial, defenderMartial: dMartial, log: [], status: 'active', winnerUnitId: null };
    next.battle.pendingDuel = null;
    return transitionApplied(state, next, [event(state, 'event-duel-start', { challengerId: challenger.id, defenderId: challenged.id })]);
  }
  const challengerOfficer = challenger.officerId ? next.officers.find((item) => item.id === challenger.officerId) : undefined;
  const challengedOfficer = challenged.officerId ? next.officers.find((item) => item.id === challenged.officerId) : undefined;
  const challengerAttrs = challengerOfficer ? derivedOfficerAttributes(next, challengerOfficer.id) : { martial: 0, defense: 0 };
  const challengedAttrs = challengedOfficer ? derivedOfficerAttributes(next, challengedOfficer.id) : { martial: 0, defense: 0 };
  let challengerHp = Math.max(1, challenger.stamina + challengerAttrs.martial - challengedAttrs.defense);
  let challengedHp = Math.max(1, challenged.stamina + challengedAttrs.martial - challengerAttrs.defense);
  let rounds = 0;
  while (duelRoundResolution(challengerHp, challengedHp) === 'ongoing' && rounds < 20) {
    const challengerRoll = drawUint32(next.prng); next.prng = challengerRoll.next; const challengedRoll = drawUint32(next.prng); next.prng = challengedRoll.next;
    challengerHp = duelStrikeDamage(challengerHp, challengedRoll.value % 10); challengedHp = duelStrikeDamage(challengedHp, challengerRoll.value % 10); rounds += 1;
  }
  const result = duelRoundResolution(challengerHp, challengedHp); challenger.stamina = Math.max(0, Math.min(100, challengerHp)); challenged.stamina = Math.max(0, Math.min(100, challengedHp));
  if (challengerHp <= 0) challenger.troops = 0; if (challengedHp <= 0) challenged.troops = 0; next.battle.pendingDuel = null;
  const events: SimEvent[] = [event(state, 'event-duel-outcome', { result })]; const settled = maybeSettle(next); events.push(...settled.events); return transitionApplied(state, next, events);
}

function duelAction(state: State, command: Extract<Command, { type: 'duelAction' }>): Transition {
  const battle = state.battle; const duel = battle?.activeDuel;
  if (!battle || !duel || duel.status !== 'active') return illegal(state, 'invalid duel state');
  const next = battleDraft(state); const current = next.battle!.activeDuel!;
  const options: DuelAction[] = ['steady', 'strike', 'guard', 'retreat'];
  const draw = drawUint32(next.prng); next.prng = draw.next;
  const opponent = options[draw.value % options.length]!;
  let updated = resolveDuelRound(current, command.action, opponent, draw.value);
  if (command.skipToEnd) while (updated.status === 'active') updated = resolveDuelRound(updated, command.action, opponent, draw.value);
  next.battle!.activeDuel = updated;
  if (updated.status === 'resolved') {
    const winner = updated.winnerUnitId; const loser = winner ? (winner === updated.challengerId ? updated.defenderId : updated.challengerId) : null;
    const winnerUnit = next.battle!.units.find((unit) => unit.id === winner); const loserUnit = next.battle!.units.find((unit) => unit.id === loser);
    if (loserUnit) { loserUnit.troops = Math.max(0, loserUnit.troops - Math.floor(loserUnit.troops * .30)); loserUnit.morale = Math.max(0, (loserUnit.morale ?? 80) - 20); }
    if (winnerUnit) winnerUnit.morale = Math.min(100, (winnerUnit.morale ?? 80) + 15);
    if (!winner && loserUnit) loserUnit.morale = Math.max(0, (loserUnit.morale ?? 80) - 2);
  }
  return transitionApplied(state, next, [event(state, 'event-duel-action', { action: command.action, opponent, round: updated.round, status: updated.status }), ...(updated.status === 'resolved' ? maybeSettle(next).events : [])]);
}
function retreatPlan(state: State, command: Extract<Command, { type: 'battleRetreat' }>) {
  const battle = state.battle!;
  if (command.unitId !== undefined) {
    const unit = getUnit(state, command.unitId);
    if (!unit || unit.factionId !== battle.activeFactionId || unit.troops <= 0) return { reason: 'invalid retreat unit' } as const;
  }
  if (battle.activeFactionId === battle.attackerFactionId) {
    if (!livingUnits(battle, battle.attackerFactionId).length) return { reason: 'no attacking unit' } as const;
    return { defenderRetreatId: undefined } as const;
  }
  const retreat = battle.activeFactionId === battle.defenderFactionId ? adjacentFriendlyCity(state, battle.targetCityId, battle.defenderFactionId) : undefined;
  return retreat ? { defenderRetreatId: retreat.id } as const : { reason: 'no retreat route' } as const;
}

export function previewBattleCommand(state: State, command: Command): CommandPreview {
  const battle = getBattle(state);
  if (!battle) return { valid: false, reason: 'no battle' };
  if (battle.activeDuel?.status === 'active' && command.type !== 'duelAction' && command.type !== 'cancel') return { valid: false, reason: 'active duel' };
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return { valid: false, reason: 'pending duel' };
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId); const reachable = computeReachableTiles(state, command.unitId); const valid = Boolean(actor && actor.factionId === battle.activeFactionId && !actor.acted && reachable.some((point) => point.x === command.x && point.y === command.y));
    return valid ? { valid, reachable } : { valid, reachable, reason: actor?.acted ? 'unit acted' : 'unreachable tile' };
  }
  if (command.type === 'battleAttack') {
    const plan = attackPlan(state, command);
    if (!plan) return { valid: false, reason: 'invalid attack' };
    return state.ruleMode === 'modernized' ? { valid: true, damageBounds: { min: plan.damage, max: plan.damage }, successProbability: 1 } : { valid: true };
  }
  if (command.type === 'battleUseTactic') {
    const plan = tacticPlan(state, command);
    if ('reason' in plan) return { valid: false, reason: plan.reason };
    return state.ruleMode === 'modernized'
      ? { valid: true, damageBounds: { min: 0, max: plan.damage(5) }, successProbability: plan.chance / 100 }
      : { valid: true };
  }
  if (command.type === 'duelAction') return battle.activeDuel?.status === 'active' ? { valid: true } : { valid: false, reason: 'invalid duel state' };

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

export function dispatchBattleCommand(state: State, command: Command): Transition {
  const battle = getBattle(state); if (!battle) return command.type === 'cancel' ? { outcome: 'cancelled', state, eventLog: [] } : illegal(state, 'no battle');
  if (battle.activeDuel?.status === 'active' && command.type !== 'duelAction' && command.type !== 'cancel') return illegal(state, 'active duel');
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return illegal(state, 'pending duel');
  if (command.type === 'duelAction') return duelAction(state, command);
  if (command.type === 'battleAttack') return attack(state, command);
  if (command.type === 'battleUseTactic') return tactic(state, command);
  if (command.type === 'battleChallengeDuel') return duelOffer(state, command);
  if (command.type === 'battleRespondDuel') return duelResponse(state, command);
  if (command.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId);
    if (!actor || actor.factionId !== battle.activeFactionId || actor.acted || !computeReachableTiles(state, command.unitId).some((point) => point.x === command.x && point.y === command.y)) return illegal(state, 'unreachable tile');
    const next = battleDraft(state); const moved = getUnit(next, command.unitId); if (!moved) return illegal(state, 'missing unit'); moved.x = command.x; moved.y = command.y; moved.acted = true; return transitionApplied(state, next, [event(state, 'event-move-commit')]);
  }
  if (command.type === 'battleRetreat') {
    const plan = retreatPlan(state, command); if ('reason' in plan) return illegal(state, plan.reason);
    const next = battleDraft(state);
    for (const unit of next.battle!.units) if (unit.factionId === battle.activeFactionId) unit.troops = Math.max(0, unit.troops - 15);
    if (plan.defenderRetreatId) {
      const target = next.cities.find(({ id }) => id === battle.targetCityId)!;
      const destination = next.cities.find(({ id }) => id === plan.defenderRetreatId)!;
      const garrisonUnit = next.battle!.units.find((unit) => unit.factionId === battle.defenderFactionId && !unit.officerId);
      destination.garrison = Math.min(10000, destination.garrison + (garrisonUnit?.troops ?? Math.max(0, target.garrison - 15)));
    }
    const result = settle(next, !!plan.defenderRetreatId, plan.defenderRetreatId);
    return transitionApplied(state, next, [event(state, 'event-battle-withdrawal', { factionId: battle.activeFactionId, defender: !!plan.defenderRetreatId }), ...result.events]);
  }
  if (command.type === 'battleEndTurn') {
    const next = battleDraft(state); if (!next.battle) return illegal(state, 'no battle'); next.battle.activeFactionId = next.battle.activeFactionId === next.battle.attackerFactionId ? (next.battle.defenderFactionId ?? next.battle.attackerFactionId) : next.battle.attackerFactionId;
    const events: SimEvent[] = [event(state, 'event-battle-end-turn')];
    if (next.battle.activeFactionId === next.battle.attackerFactionId) {
      next.battle.round += 1;
      for (const unit of next.battle.units) {
        if (unit.troops > 0 && unit.statusEffects.some(({ kind }) => kind === 'burning')) {
          const damage = Math.min(unit.troops, getTile(next.battle, unit.x, unit.y)?.terrain === 'water' ? 4 : 12);
          unit.troops -= damage;
          events.push(event(state, 'event-burning-tick', { unitId: unit.id, damage }));
        }
        unit.acted = false;
        unit.statusEffects = unit.statusEffects.map((effect) => ({ ...effect, remainingRounds: effect.remainingRounds - 1 })).filter((effect) => effect.remainingRounds > 0);
      }
      if (next.scenarioId === 'national-campaign' && next.battle!.attackerSupply !== undefined) {
        const alive = next.battle!.units.filter((unit) => unit.factionId === next.battle!.attackerFactionId && unit.troops > 0).reduce((sum, unit) => sum + unit.troops, 0);
        const use = Math.ceil(alive / 50); next.battle!.attackerSupply = Math.max(0, next.battle!.attackerSupply - use);
        events.push(event(state, 'event-expedition-supply-consumed', { amount: use, remaining: next.battle!.attackerSupply }));
      }
      if (next.battle!.round > next.battle!.turnLimit || next.battle!.attackerSupply === 0 && next.scenarioId === 'national-campaign') events.push(...settle(next, false).events);
      else events.push(...maybeSettle(next).events);
    }
    return transitionApplied(state, next, events);
  }
  return illegal(state, 'unsupported battle command');
}
