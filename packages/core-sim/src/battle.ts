import { drawUint32 } from './prng.js';
import { applyExperienceGain, duelRoundResolution, duelStrikeDamage, isFourWayAdjacent, tacticChancePercent, tacticDamage } from './m1Formulas.js';
import { cloneState, event, illegal } from './strategic.js';
import { derivedOfficerAttributes } from './scenario.js';
import { settleFactions } from './factions.js';
import type { Battle, BattleTile, BattleUnit, Command, CommandPreview, Officer, SimEvent, State, Transition, TroopType } from './types.js';

export const troopProfiles = {
  mobile: { movement: 4, terrainCosts: { plain: 1, water: 2, mountain: 3 }, attackRange: 1 },
  guard: { movement: 3, terrainCosts: { plain: 1, water: 3, mountain: 2 }, attackRange: 1 },
  naval: { movement: 3, terrainCosts: { plain: 2, water: 1, mountain: 3 }, attackRange: 2 },
  archer: { movement: 4, terrainCosts: { plain: 1, water: 2, mountain: 2 }, attackRange: 3 },
} as const;
type Point = { x: number; y: number };
function getBattle(state: State): Battle | null { return state.battle; }
function getUnit(state: State, id: string): BattleUnit | undefined { return state.battle?.units.find((item) => item.id === id); }
function getTile(battle: Battle, x: number, y: number): BattleTile | undefined { return battle.tiles.find((tile) => tile.x === x && tile.y === y); }
function adjacentPoints(x: number, y: number): Point[] { return [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]; }
function manhattan(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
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
      const tile = getTile(battle, point.x, point.y); if (!tile) continue;
      if (battle.units.some((unit) => unit.factionId !== actor.factionId && unit.x === point.x && unit.y === point.y)) continue;
      // A reverse search pays the cost of entering the tile it just came from.
      const terrain = reverse ? getTile(battle, current.point.x, current.point.y)!.terrain : tile.terrain;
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
  if (!battle || !actor?.officerId || actor.troops <= 0) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer) return [];
  const mount = state.equipment.find((item) => item.category === 'mount' && officer.equipmentIds.includes(item.id));
  const budget = Math.max(1, troopProfiles[officer.troopType].movement + (mount?.movementModifier ?? 0) - Number(actor.statusEffects.some(({ kind }) => kind === 'slowed')));
  const steps = shortestTileCosts(battle, actor, officer.troopType, [actor], budget);
  const occupied = new Set(battle.units.map(tileKey));
  const reachable = [...steps.keys()].filter((key) => !occupied.has(key)).map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x: x!, y: y! };
  });
  if (!toward) return reachable;

  const range = troopProfiles[officer.troopType].attackRange;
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
    if (target.delegation) target.delegation = null;
    target.garrison = attackers.reduce((sum, unit) => sum + Math.max(0, unit.troops), 0);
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
      if (source.factionId === battle.attackerFactionId) moveOfficer(unit, source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
      source.garrison += Math.max(0, unit.troops);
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
  const gateBroken = battle.type !== 'siege' || battle.gateDefense === 0;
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
  const attrs = (unit: BattleUnit) => unit.officerId ? derivedOfficerAttributes(state, unit.officerId) : { martial: 20, defense: 10 };
  const damageAgainst = (damage: number, target: BattleUnit) => {
    const troopType = state.officers.find(({ id }) => id === target.officerId)?.troopType;
    const water = getTile(battle, target.x, target.y)?.terrain === 'water';
    const defenseBonus = troopType === 'guard' && state.scenarioId === 'national-campaign' || troopType === 'naval' && water;
    return Math.max(1, Math.floor(damage * (defenseBonus ? 0.9 : 1) * (target.statusEffects.some(({ kind }) => kind === 'fortified') ? 0.75 : 1)));
  };
  const a = attrs(attacker), d = attrs(defender);
  const navalBonus = attackRange(state, attacker) === 2 && getTile(battle, attacker.x, attacker.y)?.terrain === 'water' ? 4 : 0;
  const damage = damageAgainst(Math.floor(a.martial / 4) + 10 + navalBonus - Math.floor(d.defense / 10), defender);
  const counter = distance <= attackRange(state, defender) ? damageAgainst(Math.floor(d.martial / 5) + 5 - Math.floor(a.defense / 12), attacker) : 0;
  return { damage, counter };
}

function attackRange(state: State, unit: BattleUnit) {
  return troopProfiles[state.officers.find(({ id }) => id === unit.officerId)?.troopType ?? 'guard'].attackRange;
}

function attack(state: State, command: Extract<Command, { type: 'battleAttack' }>): Transition {
  const plan = attackPlan(state, command); if (!plan) return illegal(state, 'invalid attack');
  const next = battleDraft(state);
  const attacker = getUnit(next, command.attackerUnitId)!; const defender = getUnit(next, command.defenderUnitId)!;
  defender.troops = Math.max(0, defender.troops - plan.damage); attacker.acted = true;
  // The five-city slice retains M2's gate attrition on either side's strike.
  if (next.battle!.type === 'siege' && (state.scenarioId === 'five-city' || attacker.factionId === next.battle!.attackerFactionId)) {
    next.battle!.gateDefense = Math.max(0, next.battle!.gateDefense - Math.max(1, Math.floor(plan.damage / 2)));
  }
  if (defender.troops > 0) attacker.troops = Math.max(0, attacker.troops - plan.counter);
  const events: SimEvent[] = [event(state, 'event-attack-resolve', { damage: plan.damage })];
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
  const chance = tacticChancePercent(distance, officer.baseAttributes.intellect, targetOfficer?.baseAttributes.intellect ?? 0, officer.level, targetOfficer?.level ?? 0, bonus, state.ruleMode);
  const damage = (roll: number) => {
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
    if (next.scenarioId === 'five-city') target.statusEffects = [effect];
    else target.statusEffects = [...target.statusEffects.filter((status) => status.kind !== kind), effect];
    if (kind === 'rallied') target.stamina = Math.min(100, target.stamina + 30);
    if (kind === 'fortified' && next.battle!.type === 'siege' && actor.factionId === next.battle!.defenderFactionId) {
      const gateMax = next.cities.find(({ id }) => id === next.battle!.targetCityId)!.defense;
      next.battle!.gateDefense = Math.min(gateMax, next.battle!.gateDefense + 15);
    }
  }
  const events: SimEvent[] = success ? [] : [event(state, 'event-legal-attempt-failed')];
  events.push(event(state, 'event-tactic-resolve', { success, damage }));
  events.push(...maybeSettle(next).events);
  return transitionApplied(state, next, events);
}

function duelChallengeValid(battle: Battle, challenger?: BattleUnit, challenged?: BattleUnit) {
  return Boolean(challenger && challenged && challenger.troops > 0 && challenged.troops > 0 && challenger.factionId === battle.activeFactionId
    && !challenger.acted && challenged.factionId !== challenger.factionId && challenger.officerId && challenged.officerId && isFourWayAdjacent(challenger, challenged));
}

function duelOffer(state: State, command: Extract<Command, { type: 'battleChallengeDuel' }>): Transition {
  const battle = getBattle(state); const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
  if (!battle || !duelChallengeValid(battle, challenger, challenged)) return illegal(state, 'invalid duel');
  const next = battleDraft(state); next.battle!.pendingDuel = { challengerUnitId: command.challengerUnitId, challengedUnitId: command.challengedUnitId }; return transitionApplied(state, next, [event(state, 'event-duel-offer')]);
}
function duelResponse(state: State, command: Extract<Command, { type: 'battleRespondDuel' }>): Transition {
  const battle = getBattle(state); if (!battle?.pendingDuel) return illegal(state, 'no pending duel');
  const pending = battle.pendingDuel; const next = battleDraft(state); const challenger = getUnit(next, pending.challengerUnitId); const challenged = getUnit(next, pending.challengedUnitId);
  if (!next.battle || !challenger || !challenged) return illegal(state, 'invalid duel state'); challenger.acted = true;
  if (command.response === 'decline') { challenged.troops = Math.max(0, challenged.troops - 10); next.battle.pendingDuel = null; return transitionApplied(state, next, [event(state, 'event-duel-outcome', { result: 'declined' }), ...maybeSettle(next).events]); }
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
  if (command.type === 'battleRespondDuel') return battle.pendingDuel !== null ? { valid: true } : { valid: false, reason: 'no pending duel' };
  if (command.type === 'battleChallengeDuel') {
    const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
    const valid = duelChallengeValid(battle, challenger, challenged);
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
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return illegal(state, 'pending duel');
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
      if (next.battle.round > next.battle.turnLimit) events.push(...settle(next, false).events);
      else events.push(...maybeSettle(next).events);
    }
    return transitionApplied(state, next, events);
  }
  return illegal(state, 'unsupported battle command');
}
