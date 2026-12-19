import { drawUint32 } from './prng.js';
import { applyExperienceGain, duelRoundResolution, duelStrikeDamage, isFourWayAdjacent, tacticChancePercent, tacticDamage } from './m1Formulas.js';
import { cloneState, event, illegal } from './strategic.js';
import { derivedOfficerAttributes } from './scenario.js';
import type { Battle, BattleTile, BattleUnit, Command, CommandPreview, Officer, SimEvent, State, Transition, TroopType } from './types.js';

const costs = { mobile: { plain: 1, water: 2, mountain: 3 }, guard: { plain: 1, water: 3, mountain: 2 } } as const;
type Point = { x: number; y: number };
function getBattle(state: State): Battle | null { return state.battle; }
function getUnit(state: State, id: string): BattleUnit | undefined { return state.battle?.units.find((item) => item.id === id); }
function getTile(battle: Battle, x: number, y: number): BattleTile | undefined { return battle.tiles.find((tile) => tile.x === x && tile.y === y); }
function adjacentPoints(x: number, y: number): Point[] { return [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]; }
function manhattan(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function transitionApplied(state: State, next: State, events: SimEvent[]): Transition { next.step += 1; next.events.push(...events); return { outcome: 'applied', state: next, eventLog: events }; }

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
      const total = current.cost + costs[troopType][terrain];
      const key = tileKey(point);
      if (total > budget || (costsSeen.get(key) ?? Infinity) <= total) continue;
      costsSeen.set(key, total); queue.push({ point, cost: total });
    }
  }
  return costsSeen;
}

export function computeReachableTiles(state: State, unitId: string, toward?: Point): Point[] {
  const battle = getBattle(state); const actor = getUnit(state, unitId);
  if (!battle || !actor?.officerId) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer) return [];
  const budget = officer.troopType === 'mobile' ? 4 : 3;
  const steps = shortestTileCosts(battle, actor, officer.troopType, [actor], budget);
  const occupied = new Set(battle.units.map(tileKey));
  const reachable = [...steps.keys()].filter((key) => !occupied.has(key)).map((key) => {
    const [x, y] = key.split(',').map(Number);
    return { x: x!, y: y! };
  });
  if (!toward) return reachable;

  const approach = adjacentPoints(toward.x, toward.y).filter((point) => getTile(battle, point.x, point.y)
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

function settle(state: State, attackerWon: boolean): { state: State; events: SimEvent[] } {
  const battle = state.battle;
  if (!battle) return { state, events: [] };
  const target = state.cities.find((city) => city.id === battle.targetCityId);
  const source = state.cities.find((city) => city.id === battle.sourceCityId);
  if (!target || !source) return { state, events: [] };
  const events: SimEvent[] = [event(state, 'event-battle-settlement', { attackerWon })];
  const attackers = battle.units.filter((item) => item.factionId === battle.attackerFactionId);
  const defenders = battle.units.filter((item) => item.factionId !== battle.attackerFactionId);
  const moveOfficer = (unit: BattleUnit, cityId: string | null, status: Officer['status']) => {
    if (!unit.officerId) return;
    const officer = state.officers.find((item) => item.id === unit.officerId); if (!officer) return;
    officer.status = status; officer.cityId = cityId; officer.expeditionUnitId = null;
    officer.troops = Math.max(0, unit.troops); officer.stamina = Math.max(0, unit.stamina); officer.statusEffects = [];
    if (cityId) {
      const city = state.cities.find((item) => item.id === cityId);
      if (city && !city.stationedOfficers.includes(officer.id)) city.stationedOfficers.push(officer.id);
    }
  };
  for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => !battle.units.some((unit) => unit.officerId === id));
  if (attackerWon) {
    target.factionId = battle.attackerFactionId; target.defense = 0; target.fortified = false;
    target.garrison = attackers.reduce((sum, unit) => sum + Math.max(0, unit.troops), 0);
    for (const unit of attackers) {
      if (unit.troops > 0) moveOfficer(unit, target.id, 'stationed');
      else if (source.factionId === battle.attackerFactionId) moveOfficer(unit, source.id, 'stationed');
      else moveOfficer(unit, null, 'captured');
    }
    for (const unit of defenders) if (unit.officerId) {
      const officer = state.officers.find((item) => item.id === unit.officerId);
      const retreat = officer ? adjacentFriendlyCity(state, target.id, officer.factionId) : undefined;
      moveOfficer(unit, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
    for (const officerId of [...target.stationedOfficers]) {
      const officer = state.officers.find((item) => item.id === officerId);
      if (!officer || officer.factionId === battle.attackerFactionId) continue;
      target.stationedOfficers = target.stationedOfficers.filter((id) => id !== officerId);
      const retreat = adjacentFriendlyCity(state, target.id, officer.factionId);
      const synthetic: BattleUnit = { id: `retreat-${officerId}`, officerId, factionId: officer.factionId, x: 0, y: 0, troops: officer.troops, stamina: officer.stamina, acted: false, statusEffects: [] };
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
  for (const faction of state.factions) {
    if (state.cities.every((city) => city.factionId !== faction.id)) {
      faction.ended = true; events.push(event(state, 'event-faction-eliminated', { factionId: faction.id }));
    }
  }
  if (state.cities.every((city) => city.factionId !== 'faction-002')) { state.phase = 'ended'; state.ended = true; events.push(event(state, 'event-unification-ending')); }
  if (state.cities.every((city) => city.factionId !== 'faction-001')) { state.phase = 'ended'; state.ended = true; events.push(event(state, 'event-defeat-ending')); }
  return { state, events };
}
export function settleBattle(state: State, attackerWon: boolean): State { return settle(state, attackerWon).state; }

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

function attack(state: State, command: Extract<Command, { type: 'battleAttack' }>): Transition {
  const battle = getBattle(state); if (!battle) return illegal(state, 'no battle'); if (battle.pendingDuel) return illegal(state, 'pending duel');
  const attacker = getUnit(state, command.attackerUnitId); const defender = getUnit(state, command.defenderUnitId);
  const siegeGateAttack = battle.type === 'siege' && battle.gateDefense > 0 && defender?.troops === 0;
  if (!attacker || !defender || attacker.factionId !== battle.activeFactionId || defender.factionId === attacker.factionId || attacker.acted || (!siegeGateAttack && defender.troops <= 0) || manhattan(attacker, defender) !== 1) return illegal(state, 'invalid attack');
  const next = cloneState(state); const nextAttacker = getUnit(next, attacker.id); const nextDefender = getUnit(next, defender.id);
  if (!nextAttacker || !nextDefender || !next.battle) return illegal(state, 'invalid battle state');
  const attrs = nextAttacker.officerId ? derivedOfficerAttributes(next, nextAttacker.officerId) : { martial: 20, defense: 10 };
  const targetAttrs = nextDefender.officerId ? derivedOfficerAttributes(next, nextDefender.officerId) : { martial: 20, defense: 10 };
  const damage = Math.max(1, Math.floor(attrs.martial / 4) + 10 - Math.floor(targetAttrs.defense / 10));
  nextDefender.troops = Math.max(0, nextDefender.troops - damage); nextAttacker.acted = true;
  if (next.battle.type === 'siege') next.battle.gateDefense = Math.max(0, next.battle.gateDefense - Math.max(1, Math.floor(damage / 2)));
  if (nextDefender.troops > 0) nextAttacker.troops = Math.max(0, nextAttacker.troops - Math.max(1, Math.floor(targetAttrs.martial / 5) + 5 - Math.floor(attrs.defense / 12)));
  const events: SimEvent[] = [event(state, 'event-attack-resolve', { damage })]; const settled = maybeSettle(next); events.push(...settled.events);
  return transitionApplied(state, next, events);
}

function tactic(state: State, command: Extract<Command, { type: 'battleUseTactic' }>): Transition {
  const battle = getBattle(state); if (!battle) return illegal(state, 'no battle'); if (battle.pendingDuel) return illegal(state, 'pending duel');
  const actor = getUnit(state, command.unitId); const target = getUnit(state, command.targetUnitId); const data = state.tactics.find((item) => item.id === command.tacticId);
  if (!actor || !target || !data || !actor.officerId || actor.acted || actor.factionId !== battle.activeFactionId || actor.stamina < data.staminaCost || manhattan(actor, target) > data.range) return illegal(state, 'invalid tactic');
  const officer = state.officers.find((item) => item.id === actor.officerId);
  if (!officer || !officer.tacticIds.includes(data.id) || (data.category === 'control') === (target.factionId === actor.factionId)) return illegal(state, 'invalid tactic target');
  const next = cloneState(state); const nextActor = getUnit(next, actor.id); const nextTarget = getUnit(next, target.id); const nextOfficer = next.officers.find((item) => item.id === actor.officerId);
  if (!nextActor || !nextTarget || !nextOfficer) return illegal(state, 'invalid tactic state');
  const targetOfficer = nextTarget.officerId ? next.officers.find((item) => item.id === nextTarget.officerId) : undefined;
  const chance = tacticChancePercent(manhattan(actor, target), nextOfficer.baseAttributes.intellect, targetOfficer?.baseAttributes.intellect ?? 0, nextOfficer.level, targetOfficer?.level ?? 0, 0, next.ruleMode);
  const draw = drawUint32(next.prng); next.prng = draw.next; const success = draw.value % 100 < chance;
  nextActor.stamina = Math.max(0, nextActor.stamina - data.staminaCost); nextOfficer.stamina = nextActor.stamina; nextActor.acted = true;
  if (success && data.category === 'control') { nextTarget.troops = Math.max(0, nextTarget.troops - tacticDamage(nextOfficer.baseAttributes.intellect, nextTarget.troops, draw.value % 6, 0, next.ruleMode)); nextTarget.statusEffects = [{ kind: 'disrupted', remainingRounds: 2 }]; }
  if (success && data.category === 'support') { nextTarget.stamina = Math.min(100, nextTarget.stamina + 30); nextTarget.statusEffects = [{ kind: 'rallied', remainingRounds: 2 }]; }
  const events: SimEvent[] = success ? [event(state, 'event-tactic-resolve', { success: true })] : [event(state, 'event-legal-attempt-failed'), event(state, 'event-tactic-resolve', { success: false })];
  const settled = maybeSettle(next); events.push(...settled.events); return transitionApplied(state, next, events);
}

function duelOffer(state: State, command: Extract<Command, { type: 'battleChallengeDuel' }>): Transition {
  const battle = getBattle(state); const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
  if (!battle || battle.pendingDuel || !challenger || !challenged || challenger.factionId !== battle.activeFactionId || challenger.acted || challenged.factionId === challenger.factionId || !challenger.officerId || !challenged.officerId || !isFourWayAdjacent(challenger, challenged)) return illegal(state, 'invalid duel');
  const next = cloneState(state); if (!next.battle) return illegal(state, 'no battle'); next.battle.pendingDuel = { challengerUnitId: challenger.id, challengedUnitId: challenged.id }; return transitionApplied(state, next, [event(state, 'event-duel-offer')]);
}
function duelResponse(state: State, command: Extract<Command, { type: 'battleRespondDuel' }>): Transition {
  const battle = getBattle(state); if (!battle?.pendingDuel) return illegal(state, 'no pending duel');
  const pending = battle.pendingDuel; const next = cloneState(state); const challenger = getUnit(next, pending.challengerUnitId); const challenged = getUnit(next, pending.challengedUnitId);
  if (!next.battle || !challenger || !challenged) return illegal(state, 'invalid duel state'); challenger.acted = true;
  if (command.response === 'decline') { challenged.troops = Math.max(0, challenged.troops - 10); next.battle.pendingDuel = null; return transitionApplied(state, next, [event(state, 'event-duel-outcome', { result: 'declined' })]); }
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

export function previewBattleCommand(state: State, command: Command): CommandPreview {
  const battle = getBattle(state);
  if (!battle) return { valid: false, reason: 'no battle' };
  if (battle.pendingDuel && command.type !== 'battleRespondDuel' && command.type !== 'cancel') return { valid: false, reason: 'pending duel' };
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId); const reachable = computeReachableTiles(state, command.unitId); const valid = Boolean(actor && actor.factionId === battle.activeFactionId && !actor.acted && reachable.some((point) => point.x === command.x && point.y === command.y));
    return valid ? { valid, reachable } : { valid, reachable, reason: actor?.acted ? 'unit acted' : 'unreachable tile' };
  }
  if (command.type === 'battleAttack') {
    const attacker = getUnit(state, command.attackerUnitId);
    const defender = getUnit(state, command.defenderUnitId);
    const siegeGateAttack = battle.type === 'siege' && battle.gateDefense > 0 && defender?.troops === 0;
    const valid = Boolean(attacker && defender && attacker.factionId === battle.activeFactionId && !attacker.acted && (defender.troops > 0 || siegeGateAttack) && defender.factionId !== attacker.factionId && manhattan(attacker, defender) === 1);
    if (!valid) return { valid: false, reason: 'invalid attack' };
    if (state.ruleMode === 'modernized') {
      const attrs = attacker?.officerId ? derivedOfficerAttributes(state, attacker.officerId) : { martial: 20, defense: 10 };
      const target = defender?.officerId ? derivedOfficerAttributes(state, defender.officerId) : { martial: 20, defense: 10 };
      const damage = Math.max(1, Math.floor(attrs.martial / 4) + 10 - Math.floor(target.defense / 10));
      return { valid: true, damageBounds: { min: damage, max: damage }, successProbability: 1 };
    }
    return { valid: true };
  }
  if (command.type === 'battleUseTactic') {
    const actor = getUnit(state, command.unitId); const target = getUnit(state, command.targetUnitId); const data = state.tactics.find((item) => item.id === command.tacticId); const officer = actor?.officerId ? state.officers.find((item) => item.id === actor.officerId) : undefined; const targetOfficer = target?.officerId ? state.officers.find((item) => item.id === target.officerId) : undefined;
  if (!data || !actor || !target || !officer) return { valid: false, reason: 'invalid tactic' };
    const valid = Boolean(actor && target && data && officer && actor.factionId === battle.activeFactionId && !actor.acted && actor.stamina >= data.staminaCost && officer.tacticIds.includes(data.id) && manhattan(actor, target) <= data.range && ((data.category === 'control') !== (target.factionId === actor.factionId)));
    if (!valid) return { valid: false, reason: 'invalid tactic' };
    const chance = tacticChancePercent(manhattan(actor!, target!), officer!.baseAttributes.intellect, targetOfficer?.baseAttributes.intellect ?? 0, officer!.level, targetOfficer?.level ?? 0, 0, state.ruleMode);
    if (state.ruleMode === 'modernized') return { valid: true, damageBounds: data.category === 'control' ? { min: 0, max: tacticDamage(officer!.baseAttributes.intellect, target!.troops, 5, 0, state.ruleMode) } : { min: 0, max: 0 }, successProbability: chance / 100 };
    return { valid: true };
  }
  if (command.type === 'battleRespondDuel') return battle.pendingDuel !== null ? { valid: true } : { valid: false, reason: 'no pending duel' };
  if (command.type === 'battleChallengeDuel') {
    const challenger = getUnit(state, command.challengerUnitId); const challenged = getUnit(state, command.challengedUnitId);
    const valid = Boolean(challenger && challenged && challenger.factionId === battle.activeFactionId && !challenger.acted && challenged.factionId !== challenger.factionId && challenger.officerId && challenged.officerId && isFourWayAdjacent(challenger, challenged));
    return valid ? { valid: true } : { valid: false, reason: 'invalid duel' };
  }
  if (command.type === 'battleRetreat') {
    const valid = battle.units.some((unit) => unit.factionId === battle.attackerFactionId && unit.troops > 0);
    return valid ? { valid: true } : { valid: false, reason: 'no attacking unit' };
  }
  if (command.type === 'battleEndTurn' || command.type === 'cancel') return { valid: true };
  return { valid: false, reason: 'unsupported battle command' };
}

export function dispatchBattleCommand(state: State, command: Command): Transition {
  if (command.type === 'battleAttack') return attack(state, command);
  if (command.type === 'battleUseTactic') return tactic(state, command);
  if (command.type === 'battleChallengeDuel') return duelOffer(state, command);
  if (command.type === 'battleRespondDuel') return duelResponse(state, command);
  const battle = getBattle(state); if (!battle) return command.type === 'cancel' ? { outcome: 'cancelled', state, eventLog: [] } : illegal(state, 'no battle');
  if (battle.pendingDuel && command.type !== 'cancel') return illegal(state, 'pending duel');
  if (command.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command.type === 'battleMove') {
    const actor = getUnit(state, command.unitId);
    if (!actor || actor.factionId !== battle.activeFactionId || actor.acted || !computeReachableTiles(state, command.unitId).some((point) => point.x === command.x && point.y === command.y)) return illegal(state, 'unreachable tile');
    const next = cloneState(state); const moved = getUnit(next, command.unitId); if (!moved) return illegal(state, 'missing unit'); moved.x = command.x; moved.y = command.y; moved.acted = true; return transitionApplied(state, next, [event(state, 'event-move-commit')]);
  }
  if (command.type === 'battleRetreat') {
    if (!battle.units.some((unit) => unit.factionId === battle.attackerFactionId && unit.troops > 0)) return illegal(state, 'no attacking unit');
    const next = cloneState(state); if (next.battle) for (const item of next.battle.units) if (item.factionId === next.battle.attackerFactionId) item.troops = Math.max(0, item.troops - 15);
    const settled = maybeSettle(next); const events = [event(state, 'event-battle-withdrawal'), ...settled.events]; if (!settled.settled) { const result = settle(next, false); events.push(...result.events); } return transitionApplied(state, next, events);
  }
  if (command.type === 'battleEndTurn') {
    const next = cloneState(state); if (!next.battle) return illegal(state, 'no battle'); next.battle.activeFactionId = next.battle.activeFactionId === next.battle.attackerFactionId ? (next.battle.defenderFactionId ?? next.battle.attackerFactionId) : next.battle.attackerFactionId;
    if (next.battle.activeFactionId === next.battle.attackerFactionId) { next.battle.round += 1; for (const item of next.battle.units) { item.acted = false; item.statusEffects = item.statusEffects.map((effect) => ({ ...effect, remainingRounds: effect.remainingRounds - 1 })).filter((effect) => effect.remainingRounds > 0); } }
    const events: SimEvent[] = [event(state, 'event-battle-end-turn')]; if (next.battle.round > next.battle.turnLimit) events.push(...settle(next, false).events); return transitionApplied(state, next, events);
  }
  return illegal(state, 'unsupported battle command');
}
