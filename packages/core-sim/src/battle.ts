import { drawUint32 } from './prng.js';
import { applyExperienceGain, duelRoundResolution, duelStrikeDamage, isFourWayAdjacent, tacticChancePercent, tacticDamage } from './m1Formulas.js';
import { cloneState, event, illegal } from './strategic.js';
import { derivedOfficerAttributes } from './scenario.js';
import type { Battle, BattleUnit, Command, CommandPreview, State, Transition, Officer } from './types.js';

const costs = { mobile: { plain: 1, water: 2, mountain: 3 }, guard: { plain: 1, water: 3, mountain: 2 } } as const;
function unit(state: State, id: string) { return state.battle?.units.find((item) => item.id === id); }
function distance(a: BattleUnit, b: BattleUnit) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function terrainAt(battle: Battle, x: number, y: number) { return battle.tiles.find((tile) => tile.x === x && tile.y === y); }
function neighbors(x: number, y: number) { return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]; }

export function computeReachableTiles(state: State, unitId: string) {
  if (!state.battle) return [];
  const actor = unit(state, unitId); if (!actor || actor.officerId === null) return [];
  const officer = state.officers.find((item) => item.id === actor.officerId); if (!officer) return [];
  const occupied = new Map(state.battle.units.filter((item) => item.id !== actor.id).map((item) => [`${item.x},${item.y}`, item]));
  const best = new Map<string, number>([[`${actor.x},${actor.y}`, 0]]); const queue: Array<{ x: number; y: number; cost: number }> = [{ x: actor.x, y: actor.y, cost: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost); const current = queue.shift()!;
    for (const [x, y] of neighbors(current.x, current.y)) {
      const tile = terrainAt(state.battle, x, y); if (!tile) continue;
      const blocker = occupied.get(`${x},${y}`); if (blocker && blocker.factionId !== actor.factionId) continue;
      const stepCost = costs[officer.troopType][tile.terrain]; const total = current.cost + stepCost;
      if (total > (officer.troopType === 'mobile' ? 4 : 3)) continue;
      if ((best.get(`${x},${y}`) ?? Infinity) <= total) continue;
      best.set(`${x},${y}`, total); queue.push({ x, y, cost: total });
    }
  }
  return [...best.keys()].filter((key) => key !== `${actor.x},${actor.y}`).filter((key) => !occupied.has(key)).map((key) => { const [x, y] = key.split(',').map(Number); return { x, y }; });
}
function finish(state: State, next: State, events: ReturnType<typeof event>[]): Transition { next.step += 1; next.events.push(...events); return { outcome: 'applied', state: next, eventLog: events }; }
function surviving(state: State, factionId: string | null) { return state.battle?.units.filter((item) => item.factionId === factionId && item.troops > 0) ?? []; }
function settle(state: State, attackerWon: boolean): State {
  if (!state.battle) return state;
  const next = state; const battle = next.battle; const target = next.cities.find((city) => city.id === battle.targetCityId)!; const source = next.cities.find((city) => city.id === battle.sourceCityId)!;
  const attackerUnits = battle.units.filter((item) => item.factionId === battle.attackerFactionId);
  const defenderUnits = battle.units.filter((item) => item.factionId !== battle.attackerFactionId);
  const moveOfficer = (item: BattleUnit, cityId: string | null, status: Officer['status']) => {
    if (!item.officerId) return;
    const officer = next.officers.find((value) => value.id === item.officerId)!;
    officer.status = status; officer.cityId = cityId; officer.expeditionUnitId = null; officer.troops = Math.max(0, item.troops); officer.stamina = Math.max(0, item.stamina);
    if (cityId) { const city = next.cities.find((value) => value.id === cityId)!; if (!city.stationedOfficers.includes(officer.id)) city.stationedOfficers.push(officer.id); }
  };
  for (const city of next.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => !next.officers.some((officer) => officer.id === id && officer.status === 'on-expedition'));
  if (attackerWon) {
    target.factionId = battle.attackerFactionId; target.defense = 0; target.fortified = false;
    for (const item of attackerUnits) if (item.troops > 0) moveOfficer(item, target.id, 'stationed'); else moveOfficer(item, null, 'inactive');
    for (const item of defenderUnits) if (item.officerId) {
      const defender = next.officers.find((officer) => officer.id === item.officerId)!;
      const retreat = next.cities.find((city) => city.id !== target.id && city.factionId === defender.factionId && city.edges.some((edgeId) => next.edges.find((edge) => edge.id === edgeId)?.from === target.id || next.edges.find((edge) => edge.id === edgeId)?.to === target.id));
      moveOfficer(item, retreat?.id ?? null, retreat ? 'stationed' : 'captured');
    }
    for (const officerId of [...target.stationedOfficers]) {
      const officer = next.officers.find((value) => value.id === officerId);
      if (officer && officer.factionId !== battle.attackerFactionId) {
        target.stationedOfficers = target.stationedOfficers.filter((id) => id !== officer.id);
        officer.status = 'captured'; officer.cityId = null; officer.expeditionUnitId = null;
      }
    }
  } else {
    for (const item of attackerUnits) if (item.troops > 0) moveOfficer(item, source.id, 'stationed'); else moveOfficer(item, null, 'inactive');
    for (const item of defenderUnits) if (item.troops > 0 && item.officerId) moveOfficer(item, target.id, 'stationed'); else if (item.officerId) moveOfficer(item, null, 'captured');
  }
  const threshold = [100, 200, 350, 500];
  for (const item of battle.units) if (item.officerId && item.troops > 0) {
    const key = `${battle.id}:${item.officerId}:participation`; if (next.awards.includes(key)) continue;
    next.awards.push(key); const officer = next.officers.find((value) => value.id === item.officerId)!; const result = applyExperienceGain(officer.experience, officer.level, Math.max(1, 10 - item.troops / 100), threshold, officer.baseAttributes.martial);
    officer.experience = result.experience; officer.level = result.level; officer.baseAttributes.martial = result.attribute; officer.troopLimit += result.leveledUp ? 40 : 0; if (result.leveledUp && !officer.tacticIds.includes('tactic-disrupt')) officer.tacticIds.push('tactic-disrupt');
  }
  next.battle = null; next.phase = 'strategic'; next.lastRestorePoint = { kind: 'post-battle', month: next.month, step: next.step + 1 };
  for (const faction of next.factions) if (next.cities.every((city) => city.factionId !== faction.id)) { faction.ended = true; next.events.push({ type: 'event-faction-eliminated', step: next.step, factionId: faction.id }); }
  if (next.cities.every((city) => city.factionId !== 'faction-002')) { next.phase = 'ended'; next.ended = true; next.events.push({ type: 'event-unification-ending', step: next.step }); }
  if (next.cities.every((city) => city.factionId !== 'faction-001')) { next.phase = 'ended'; next.ended = true; next.events.push({ type: 'event-defeat-ending', step: next.step }); }
  return next;
}
function maybeSettle(next: State) {
  if (!next.battle) return false;
  const defendersRemaining = next.battle.units.filter((item) => item.factionId !== next.battle!.attackerFactionId && item.troops > 0).length;
  const attackersRemaining = next.battle.units.filter((item) => item.factionId === next.battle!.attackerFactionId && item.troops > 0).length;
  if (attackersRemaining === 0 || defendersRemaining === 0 && (next.battle.type !== 'siege' || next.battle.gateDefense === 0)) {
    const attackerWon = defendersRemaining === 0 && (next.battle.type !== 'siege' || next.battle.gateDefense === 0);
    settle(next, attackerWon); return true;
  }
  return false;
}
function attack(state: State, command: Extract<Command, { type: 'battleAttack' }>): Transition {
  if (!state.battle) return illegal(state, 'no battle'); if (state.battle.pendingDuel) return illegal(state, 'pending duel');
  const attacker = unit(state, command.attackerUnitId); const defender = unit(state, command.defenderUnitId);
  if (!attacker || !defender || attacker.factionId !== state.battle.activeFactionId || defender.factionId === attacker.factionId || attacker.acted || distance(attacker, defender) !== 1) return illegal(state, 'invalid attack');
  const next = cloneState(state); const a = unit(next, attacker.id)!; const d = unit(next, defender.id)!;
  const attrs = a.officerId ? derivedOfficerAttributes(next, a.officerId) : { martial: 20, defense: 10 }; const dAttrs = d.officerId ? derivedOfficerAttributes(next, d.officerId) : { martial: 20, defense: 10 };
  const damage = Math.max(1, Math.floor(attrs.martial / 4) + 10 - Math.floor(dAttrs.defense / 10)); d.troops = Math.max(0, d.troops - damage); a.acted = true;
  if (next.battle.type === 'siege') next.battle.gateDefense = Math.max(0, next.battle.gateDefense - Math.max(1, Math.floor(damage / 2)));
  if (d.troops > 0 && isFourWayAdjacent(a, d)) { const counter = Math.max(1, Math.floor(dAttrs.martial / 5) + 5 - Math.floor(attrs.defense / 12)); a.troops = Math.max(0, a.troops - counter); }
  const events = [event(state, 'event-attack-resolve', { damage })]; if (!maybeSettle(next)) return finish(state, next, events); return finish(state, next, events);
}
function tactic(state: State, command: Extract<Command, { type: 'battleUseTactic' }>): Transition {
  if (!state.battle) return illegal(state, 'no battle'); if (state.battle.pendingDuel) return illegal(state, 'pending duel');
  const actor = unit(state, command.unitId); const target = unit(state, command.targetUnitId); const tacticData = state.tactics.find((item) => item.id === command.tacticId);
  if (!actor || !target || !tacticData || !actor.officerId || actor.acted || distance(actor, target) > tacticData.range) return illegal(state, 'invalid tactic');
  const officer = state.officers.find((item) => item.id === actor.officerId)!; if (!officer.tacticIds.includes(tacticData.id)) return illegal(state, 'tactic locked');
  const enemy = target.factionId !== actor.factionId; if ((tacticData.category === 'control') !== enemy) return illegal(state, 'tactic category');
  const next = cloneState(state); const a = unit(next, actor.id)!; const t = unit(next, target.id)!; const actorOfficer = next.officers.find((item) => item.id === actor.officerId)!;
  const chance = tacticChancePercent(distance(actor, target), actorOfficer.baseAttributes.intellect, t.officerId ? next.officers.find((item) => item.id === t.officerId)!.baseAttributes.intellect : 0, actorOfficer.level, 0, 0, next.ruleMode);
  const draw = drawUint32(next.prng); next.prng = draw.next; const success = draw.value % 100 < chance; actorOfficer.stamina = Math.max(0, actorOfficer.stamina - tacticData.staminaCost); a.stamina = actorOfficer.stamina; a.acted = true;
  if (success) { if (tacticData.category === 'control') { t.troops = Math.max(0, t.troops - tacticDamage(actorOfficer.baseAttributes.intellect, t.troops, draw.value % 6, 0, next.ruleMode)); t.statusEffects = [{ kind: 'disrupted', remainingRounds: 2 }]; } else { t.stamina = Math.min(100, t.stamina + 30); t.statusEffects = [{ kind: 'rallied', remainingRounds: 2 }]; } }
  const events = success ? [event(state, 'event-tactic-resolve', { success: true })] : [event(state, 'event-legal-attempt-failed'), event(state, 'event-tactic-resolve', { success: false })];
  return finish(state, next, events);
}
function duelOffer(state: State, command: Extract<Command, { type: 'battleChallengeDuel' }>): Transition {
  if (!state.battle || state.battle.pendingDuel) return illegal(state, 'duel unavailable'); const challenger = unit(state, command.challengerUnitId); const challenged = unit(state, command.challengedUnitId);
  if (!challenger || !challenged || challenger.factionId !== state.battle.activeFactionId || challenged.factionId === challenger.factionId || !challenger.officerId || !challenged.officerId || !isFourWayAdjacent(challenger, challenged)) return illegal(state, 'invalid duel');
  const next = cloneState(state); next.battle!.pendingDuel = { challengerUnitId: challenger.id, challengedUnitId: challenged.id }; return finish(state, next, [event(state, 'event-duel-offer')]);
}
function duelResponse(state: State, command: Extract<Command, { type: 'battleRespondDuel' }>): Transition {
  if (!state.battle?.pendingDuel) return illegal(state, 'no pending duel'); const pending = state.battle.pendingDuel; const next = cloneState(state); const challenger = unit(next, pending.challengerUnitId)!; const challenged = unit(next, pending.challengedUnitId)!;
  challenger.acted = true;
  if (command.response === 'decline') { challenged.troops = Math.max(0, challenged.troops - 10); next.battle!.pendingDuel = null; return finish(state, next, [event(state, 'event-duel-outcome', { result: 'declined' })]); }
  let challengerHp = challenger.stamina; let challengedHp = challenged.stamina; let guard = 0;
  while (duelRoundResolution(challengerHp, challengedHp) === 'ongoing' && guard < 20) { const cRoll = drawUint32(next.prng); next.prng = cRoll.next; const dRoll = drawUint32(next.prng); next.prng = dRoll.next; challengerHp = duelStrikeDamage(challengerHp, dRoll.value % 10); challengedHp = duelStrikeDamage(challengedHp, cRoll.value % 10); guard += 1; }
  const result = duelRoundResolution(challengerHp, challengedHp); challenger.stamina = challengerHp; challenged.stamina = challengedHp; if (challengerHp <= 0) challenger.troops = 0; if (challengedHp <= 0) challenged.troops = 0; next.battle!.pendingDuel = null; maybeSettle(next);
  return finish(state, next, [event(state, 'event-duel-outcome', { result })]);
}
export function previewBattleCommand(state: State, command: Command): CommandPreview { if (command.type === 'battleMove' && state.battle) return { valid: computeReachableTiles(state, command.unitId).some((tile) => tile.x === command.x && tile.y === command.y), reachable: computeReachableTiles(state, command.unitId) }; return { valid: state.phase === 'battle' }; }
export function dispatchBattleCommand(state: State, command: Command): Transition {
  if (command.type === 'battleAttack') return attack(state, command); if (command.type === 'battleUseTactic') return tactic(state, command); if (command.type === 'battleChallengeDuel') return duelOffer(state, command); if (command.type === 'battleRespondDuel') return duelResponse(state, command);
  if (!state.battle) return illegal(state, 'no battle');
  if (command.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (state.battle.pendingDuel) return illegal(state, 'pending duel');
  if (command.type === 'battleMove') { const actor = unit(state, command.unitId); if (!actor || actor.factionId !== state.battle.activeFactionId || !computeReachableTiles(state, command.unitId).some((tile) => tile.x === command.x && tile.y === command.y)) return illegal(state, 'unreachable tile'); const next = cloneState(state); const moved = unit(next, command.unitId)!; moved.x = command.x; moved.y = command.y; moved.acted = true; return finish(state, next, [event(state, 'event-move-commit')]); }
  if (command.type === 'battleRetreat') { const next = cloneState(state); if (next.battle) next.battle.units.filter((item) => item.factionId === next.battle!.attackerFactionId).forEach((item) => { item.troops = Math.max(0, item.troops - 15); }); settle(next, false); return finish(state, next, [event(state, 'event-battle-withdrawal')]); }
  if (command.type === 'battleEndTurn') { const next = cloneState(state); next.battle.activeFactionId = next.battle.activeFactionId === next.battle.attackerFactionId ? (next.battle.defenderFactionId ?? next.battle.attackerFactionId) : next.battle.attackerFactionId; if (next.battle.activeFactionId === null) next.battle.activeFactionId = next.battle.attackerFactionId; if (next.battle.activeFactionId === next.battle.attackerFactionId) { next.battle.round += 1; next.battle.units.forEach((item) => { item.acted = false; item.statusEffects = item.statusEffects.map((effect) => ({ ...effect, remainingRounds: effect.remainingRounds - 1 })).filter((effect) => effect.remainingRounds > 0); }); } if (next.battle.round > next.battle.turnLimit) settle(next, false); return finish(state, next, [event(state, 'event-battle-end-turn')]); }
  return illegal(state, 'unsupported battle command');
}
export const settleBattle = settle;
