import { dispatchCommand, previewCommand } from './index.js';
import { computeReachableTiles, troopProfiles } from './battle.js';
import { aiShouldTriggerTacticalRetreat, tacticChancePercent, tacticDamage } from './m1Formulas.js';
import { derivedOfficerAttributes } from './scenario.js';
import { runGame, type AiGameReport } from './gameRunner.js';
import type { AiDifficulty, Command, RuleMode, SimEvent, State, Transition } from './types.js';

export type { AiDifficulty } from './types.js';
export type { AiGameReport } from './gameRunner.js';

interface Candidate { command: Command; score: number }
const byScore = (a: Candidate, b: Candidate) => b.score - a.score;

function economyCandidates(state: State, factionId: string, reserve: number, controlled = false): Candidate[] {
  const owned = state.cities.filter((city) => city.factionId === factionId);
  const candidates: Candidate[] = [];
  for (const [index, city] of owned.entries()) {
    if (city.gold >= 20) {
      if (city.farm < 100) candidates.push({ command: { type: 'developFarm', factionId, cityId: city.id }, score: 22 + (100 - city.farm) / 5 });
      if (city.commerce < 100) candidates.push({ command: { type: 'developCommerce', factionId, cityId: city.id }, score: 20 + (100 - city.commerce) / 5 });
    }
    // Controlled supply has a reinforced city and a lighter neighboring garrison.
    const targetGarrison = controlled ? (index === 0 ? 200 : 120) : 180;
    const amount = Math.min(25, targetGarrison - city.garrison, Math.floor((city.food - city.garrison - reserve) / 2));
    if (amount > 0) candidates.push({ command: { type: 'levyTroops', factionId, cityId: city.id, amount }, score: 36 + amount / 2 });
    for (const edge of state.edges) {
      const otherId = edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : null;
      const weak = owned.find((target) => target.id === otherId);
      if (!weak) continue;
      const need = weak.garrison + reserve - weak.food;
      const surplus = city.food - city.garrison - reserve;
      const amount = Math.min(need + edge.transitLoss, Math.floor(surplus / 2), 120);
      if (need > 0 && amount > edge.transitLoss) candidates.push({ command: { type: 'transportSupply', factionId, fromCityId: city.id, toCityId: weak.id, amount }, score: 50 + amount / 10 });
    }
  }
  return candidates;
}

// The controlled policy exercises the same transactions, but never orders an invasion.
export function chooseControlledCommand(state: State): Command {
  const factionId = state.activeFactionId;
  return economyCandidates(state, factionId, 180, true).sort(byScore)
    .find(({ command }) => previewCommand(state, command).valid)?.command ?? { type: 'endFactionTurn', factionId };
}

export function chooseStrategicAiCommand(state: State, factionId: string, difficulty: AiDifficulty = state.aiDifficulty): Command {
  const fallback: Command = { type: 'endFactionTurn', factionId };
  const faction = state.factions.find((item) => item.id === factionId);
  if (state.phase !== 'strategic' || state.activeFactionId !== factionId || !faction || faction.commandsRemaining <= 0) return fallback;

  const advanced = difficulty === 'advanced';
  const candidates = economyCandidates(state, factionId, advanced ? 100 : 60);
  const roster = state.officers.filter((officer) => officer.factionId === factionId && officer.status === 'stationed');
  const recruit = state.officers.find((officer) => officer.status === 'inactive' && officer.factionId === null);
  for (const source of state.cities.filter((city) => city.factionId === factionId)) {
    if (recruit && source.stationedOfficers.length < 4) {
      candidates.push({ command: { type: 'recruitOfficer', factionId, cityId: source.id, officerId: recruit.id }, score: roster.length < 4 ? 75 : 12 });
    }
    for (const edge of state.edges) {
      const targetId = edge.from === source.id ? edge.to : edge.to === source.id ? edge.from : null;
      const target = state.cities.find((city) => city.id === targetId);
      if (!target || target.factionId === factionId) continue;
      const defender = state.officers.find((officer) => officer.id === target.stationedOfficers[0]);
      for (const commander of roster.filter((officer) => officer.cityId === source.id)) {
        const troops = Math.min(source.garrison, commander.troops);
        if (troops < 55) continue;
        const attack = commander.baseAttributes;
        const defense = defender?.baseAttributes;
        const tacticEdge = defense && commander.tacticIds.length && commander.stamina >= 12
          ? Math.max(0, attack.intellect - defense.intellect) * (difficulty === 'classic' ? 0.9 : 1.8) : 0;
        const force = defender?.troops ?? target.garrison;
        const advantage = troops - force + tacticEdge - target.defense / (advanced ? 2 : 3);
        if (advantage < (advanced ? 25 : 20)) continue;
        const score = advanced
          ? 100 + advantage + (target.factionId === null ? 18 : 0) + Math.min(25, (target.food - source.garrison) / 40)
          : 100;
        candidates.push({ command: { type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, troops }, score });
      }
    }
  }
  return candidates.sort(byScore).find(({ command }) => previewCommand(state, command).valid)?.command ?? fallback;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function chooseBattleAiCommand(state: State, difficulty: AiDifficulty = state.aiDifficulty): Command {
  const fallback: Command = { type: 'battleEndTurn' };
  const battle = state.battle;
  if (!battle) return fallback;
  const legal = (command: Command) => previewCommand(state, command).valid;
  if (battle.pendingDuel) {
    const { challengerUnitId, challengedUnitId } = battle.pendingDuel;
    const strength = (id: string) => {
      const unit = battle.units.find((item) => item.id === id);
      if (!unit?.officerId) return 0;
      const attrs = derivedOfficerAttributes(state, unit.officerId);
      return unit.stamina + attrs.martial + attrs.defense;
    };
    const command: Command = { type: 'battleRespondDuel', response: strength(challengedUnitId) >= strength(challengerUnitId) ? 'accept' : 'decline' };
    return legal(command) ? command : fallback;
  }

  const own = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0);
  const enemies = battle.units.filter((unit) => unit.factionId !== battle.activeFactionId && unit.troops > 0);
  const gateTargets = battle.type === 'siege' && battle.activeFactionId === battle.attackerFactionId && battle.gateDefense > 0
    ? battle.units.filter((unit) => unit.factionId !== battle.activeFactionId && unit.troops === 0) : [];
  const targets = [...enemies, ...gateTargets];
  const actors = own.filter((unit) => !unit.acted);
  if (actors.length === 0) return fallback;

  const retreat: Command = { type: 'battleRetreat' };
  // Commit to retreat at the verified force disadvantage, without predicting a future random draw.
  if (battle.activeFactionId === battle.attackerFactionId && aiShouldTriggerTacticalRetreat(
    own.reduce((sum, unit) => sum + unit.troops, 0), enemies.reduce((sum, unit) => sum + unit.troops, 0), 100, 0,
  ).shouldAttempt && legal(retreat)) return retreat;

  const candidates: Candidate[] = [];
  for (const actor of actors) {
    const officer = state.officers.find((item) => item.id === actor.officerId);
    const martial = officer ? derivedOfficerAttributes(state, officer.id).martial : 20;
    for (const target of targets) {
      const gap = distance(actor, target);
      const opposing = state.officers.find((item) => item.id === target.officerId);
      if (gap >= 1 && gap <= troopProfiles[officer?.troopType ?? 'guard'].attackRange) {
        const defense = opposing ? derivedOfficerAttributes(state, opposing.id).defense : 10;
        const damage = Math.max(1, Math.floor(martial / 4) + 10 - Math.floor(defense / 10));
        candidates.push({ command: { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: target.id },
          score: target.troops <= damage ? 200 : damage + (battle.gateDefense > 0 ? 5 : 0) });
      }
      if (!officer || target.troops === 0) continue;
      for (const tactic of state.tactics) {
        if (tactic.category !== 'control' || !officer.tacticIds.includes(tactic.id) || actor.stamina < tactic.staminaCost || gap > tactic.range) continue;
        const chance = tacticChancePercent(gap, officer.baseAttributes.intellect, opposing?.baseAttributes.intellect ?? 0, officer.level, opposing?.level ?? 0, 0, state.ruleMode);
        const damage = tacticDamage(officer.baseAttributes.intellect, target.troops, 2, 0, state.ruleMode);
        const score = chance * damage / 100 - (difficulty === 'classic' ? 3 : 0);
        if (score > 0) candidates.push({ command: { type: 'battleUseTactic', unitId: actor.id, targetUnitId: target.id, tacticId: tactic.id }, score });
      }
    }
  }
  const action = candidates.sort(byScore).find(({ command }) => legal(command));
  if (action) return action.command;

  for (const actor of actors) {
    const closestFirst = [...targets].sort((a, b) => distance(a, actor) - distance(b, actor));
    for (const target of closestFirst) {
      for (const tile of computeReachableTiles(state, actor.id, target)) {
        const move: Command = { type: 'battleMove', unitId: actor.id, ...tile };
        if (legal(move)) return move;
      }
    }
  }
  return fallback;
}

export function stepAiOnce(state: State, difficulty?: AiDifficulty): { state: State; command: Command; outcome: Transition['outcome']; eventLog: SimEvent[] } {
  const command = chooseAiCommand(state, difficulty);
  const result = dispatchCommand(state, command);
  return { state: result.state, command, outcome: result.outcome, eventLog: result.eventLog };
}

export function chooseAiCommand(state: State, difficulty?: AiDifficulty): Command {
  return state.phase === 'battle' ? chooseBattleAiCommand(state, difficulty) : chooseStrategicAiCommand(state, state.activeFactionId, difficulty);
}

export function runAiGame(ruleMode: RuleMode, seed: number, options?: { maxMonths?: number; maxCommandsPerMonth?: number; difficulty?: AiDifficulty }): AiGameReport {
  return runGame(ruleMode, seed, options?.maxMonths ?? 100, options?.maxCommandsPerMonth ?? 10_000,
    (state) => chooseAiCommand(state, options?.difficulty));
}
