import { dispatchCommand, previewCommand } from './index.js';
import { computeReachableTiles, troopProfiles } from './battle.js';
import { aiShouldTriggerTacticalRetreat, tacticChancePercent, tacticDamage } from './m1Formulas.js';
import { derivedOfficerAttributes } from './scenario.js';
import { chooseV3NationalBattleCommand } from './nationalAi.js';
import { monthlyCityConsumption } from './factions.js';
import { officerCarryCap } from './nationalEconomy.js';
import { runGame, type AiGameReport } from './gameRunner.js';
import { chooseNationalCommand } from './nationalAi.js';
import { formationProfiles } from './v3Formations.js';
import { canRangedFireThroughWall, isV3Ruleset } from './v3Rules.js';
import type { AiDifficulty, Battle, City, Command, GameOptions, Officer, RuleMode, SimEvent, State, Transition } from './types.js';

export type { AiDifficulty } from './types.js';
export type { AiGameReport } from './gameRunner.js';

interface Candidate { command: Command; score: number }
const byScore = (a: Candidate, b: Candidate) => b.score - a.score;

function otherCity(edge: State['edges'][number], cityId: string) {
  return edge.from === cityId ? edge.to : edge.to === cityId ? edge.from : null;
}

function economyCandidates(state: State, factionId: string, reserve: number, controlled = false): Candidate[] {
  const owned = new Map(state.cities.filter((city) => city.factionId === factionId).map((city) => [city.id, city]));
  const candidates: Candidate[] = [];
  let index = 0;
  for (const city of owned.values()) {
    if (city.gold >= 20) {
      if (city.farm < 100) candidates.push({ command: { type: 'developFarm', factionId, cityId: city.id }, score: 22 + (100 - city.farm) / 5 });
      if (city.commerce < 100) candidates.push({ command: { type: 'developCommerce', factionId, cityId: city.id }, score: 20 + (100 - city.commerce) / 5 });
    }
    // Controlled supply has a reinforced city and a lighter neighboring garrison.
    const targetGarrison = controlled ? (index === 0 ? 200 : 120) : 180;
    index += 1;
    const surplus = city.food - city.garrison - reserve;
    const amount = Math.min(25, targetGarrison - city.garrison, Math.floor(surplus / 2));
    if (amount > 0) candidates.push({ command: { type: 'levyTroops', factionId, cityId: city.id, amount }, score: 36 + amount / 2 });
    if (surplus < 2) continue;
    for (const edge of state.edges) {
      const otherId = otherCity(edge, city.id);
      const weak = otherId ? owned.get(otherId) : undefined;
      if (!weak) continue;
      const need = weak.garrison + reserve - weak.food;
      const amount = Math.min(need + edge.transitLoss, Math.floor(surplus / 2), 120);
      if (need > 0 && amount > edge.transitLoss) candidates.push({ command: { type: 'transportSupply', factionId, fromCityId: city.id, toCityId: weak.id, amount }, score: 50 + amount / 10 });
    }
  }
  return candidates;
}

// The controlled policy exercises the same transactions, but never orders an invasion.
export function chooseControlledCommand(state: State): Command {
  const factionId = state.activeFactionId;
  if (state.scenarioId !== 'national-campaign') {
    return economyCandidates(state, factionId, 180, true).sort(byScore)
      .find(({ command }) => previewCommand(state, command).valid)?.command ?? { type: 'endFactionTurn', factionId };
  }
  const owned = state.cities.filter((city) => city.factionId === factionId);
  const candidates: Candidate[] = [];
  const add = (command: Command, score: number) => {
    if (previewCommand(state, command).valid) candidates.push({ command, score });
  };
  for (const city of owned) {
    const officers = state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id
      && officer.factionId === factionId && officer.stamina >= 15);
    const worker = officers.slice().sort((a, b) => (b.baseAttributes.charisma ?? 50) - (a.baseAttributes.charisma ?? 50)
      || a.id.localeCompare(b.id))[0];
    const consumption = monthlyCityConsumption(state, city);
    if ((city.order ?? 50) < 75 && worker) add({ type: 'pacifyCity', factionId, cityId: city.id, officerId: worker.id }, 120 + 75 - (city.order ?? 50));
    if (city.food < consumption * 3 && city.gold >= 20) add({ type: 'tradeFood', factionId, cityId: city.id, amount: 10, direction: 'buy' }, 112 + consumption * 3 - city.food);
    if (city.garrison < 180 && !city.starving) add({ type: 'levyTroops', factionId, cityId: city.id, amount: Math.min(20, 180 - city.garrison) }, 88);
    for (const officer of officers) {
      const delta = Math.min(20, officerCarryCap(officer, state.ruleset) - officer.troops, city.garrison);
      if (delta >= 10) add({ type: 'assignTroops', factionId, cityId: city.id, officerId: officer.id, delta }, 75);
    }
    if (worker && city.farm < 100) add({ type: 'developFarm', factionId, cityId: city.id, officerId: worker.id }, 72 + (100 - city.farm) / 5);
    if (worker && city.commerce < 100) add({ type: 'developCommerce', factionId, cityId: city.id, officerId: worker.id }, 70 + (100 - city.commerce) / 5);
    if (worker && city.defense < 30) add({ type: 'buildDefense', factionId, cityId: city.id, officerId: worker.id }, 68);
    for (const source of owned) {
      if (source.id === city.id || source.food <= monthlyCityConsumption(state, source) * 4) continue;
      const amount = Math.min(120, source.food - monthlyCityConsumption(state, source) * 3);
      if (amount >= 10) add({ type: 'transportSupply', factionId, fromCityId: source.id, toCityId: city.id, amount }, 96 + (consumption * 3 - city.food) / 10);
    }
  }
  return candidates.sort(byScore).find(({ command }) => previewCommand(state, command).valid)?.command
    ?? { type: 'endFactionTurn', factionId };
}

export function chooseStrategicAiCommand(state: State, factionId: string, difficulty: AiDifficulty = state.aiDifficulty): Command {
  const fallback: Command = { type: 'endFactionTurn', factionId };
  const faction = state.factions.find((item) => item.id === factionId);
  if (state.phase !== 'strategic' || state.activeFactionId !== factionId || !faction || faction.commandsRemaining <= 0) return fallback;

  if (state.scenarioId === 'national-campaign') return chooseNationalCommand(state, factionId, difficulty);
  const advanced = difficulty === 'advanced';
  const own = state.cities.filter((city) => city.factionId === factionId);
  const cities = new Map<string, City>();
  for (const city of state.cities) cities.set(city.id, city);
  const officers = new Map<string, Officer>();
  const roster: Officer[] = [];
  for (const officer of state.officers) {
    officers.set(officer.id, officer);
    if (officer.factionId === factionId && officer.status === 'stationed') roster.push(officer);
  }
  const candidates = economyCandidates(state, factionId, advanced ? 100 : 60);
  const recruit = state.officers.find((officer) => officer.status === 'inactive' && officer.factionId === null);
  for (const source of own) {
    const neighbors: City[] = [];
    for (const edge of state.edges) {
      const cityId = otherCity(edge, source.id);
      const city = cityId ? cities.get(cityId) : undefined;
      if (city && city.factionId !== factionId) neighbors.push(city);
    }
    const commanders = roster.filter((officer) => officer.cityId === source.id);
    if (recruit && source.stationedOfficers.length < 4) {
      candidates.push({ command: { type: 'recruitOfficer', factionId, cityId: source.id, officerId: recruit.id }, score: roster.length < 4 ? 75 : 12 });
    }
    for (const target of neighbors) {
      const defender = officers.get(target.stationedOfficers[0] ?? '');
      for (const commander of commanders) {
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

function defenderHasSafeRetreat(state: State, battle: Battle): boolean {
  // The engine chooses the first friendly adjacent city in map order.
  const destination = state.cities.find((city) => city.id !== battle.targetCityId && city.factionId === battle.defenderFactionId
    && state.edges.some((edge) => otherCity(edge, city.id) === battle.targetCityId));
  return !!destination && !state.edges.some((edge) => {
    const neighbor = otherCity(edge, destination.id);
    return neighbor !== null && neighbor !== battle.targetCityId
      && state.cities.some((city) => city.id === neighbor && city.factionId === battle.attackerFactionId);
  });
}

function advancedTacticScore(state: State, battle: Battle, actor: Battle['units'][number], target: Battle['units'][number], tactic: State['tactics'][number]) {
  const terrain = battle.tiles.find((tile) => distance(tile, target) === 0)?.terrain;
  const nearWater = battle.tiles.some((tile) => tile.terrain === 'water' && distance(tile, target) <= 1);
  const alreadyAffected = target.statusEffects.some(({ kind }) => kind === tactic.effect);
  switch (tactic.id) {
    case 'tactic-rally': return target.stamina < 36 ? 36 : 0;
    case 'tactic-repair': {
      const gateMax = state.cities.find(({ id }) => id === battle.targetCityId)?.defense ?? 0;
      const repair = actor.factionId === battle.defenderFactionId && battle.type === 'siege' ? Math.min(15, gateMax - battle.gateDefense) : 0;
      return (alreadyAffected ? 0 : 10) + repair * 2.8;
    }
    case 'tactic-fire': return terrain !== 'water' && !alreadyAffected ? 100 : 0;
    case 'tactic-flood': return nearWater && !alreadyAffected ? 70 : 0;
    case 'tactic-ambush': return terrain === 'mountain' && !alreadyAffected ? 120 : 0;
    default: return 0;
  }
}

function improvedFormationCommand(battle: Battle, own: Battle['units'], legal: (command: Command) => boolean): Command | undefined {
  // Change formation only for a staffed, rested commander when the role-weighted profile score improves.
  if (battle.ruleset !== 'v3-p2') return undefined;
  const commanderId = battle.commanderIds?.[battle.activeFactionId];
  const commander = own.find((unit) => unit.officerId === commanderId);
  if (!commander || own.filter((unit) => unit.officerId).length < 2 || commander.stamina < 12) return undefined;
  const attacking = battle.activeFactionId === battle.attackerFactionId;
  const score = (profile: typeof formationProfiles[keyof typeof formationProfiles]) => profile.attack * (attacking ? 1.5 : 0.5)
    + profile.defense * (attacking ? 0.5 : 1.5) + profile.movement * 2;
  const current = battle.formations?.[battle.activeFactionId] ?? 'fish';
  const best = Object.entries(formationProfiles).sort((a, b) => score(b[1]) - score(a[1]))[0];
  if (!best || best[0] === current || score(best[1]) <= score(formationProfiles[current])) return undefined;
  const command: Command = { type: 'battleChangeFormation', formation: best[0] as keyof typeof formationProfiles };
  return legal(command) ? command : undefined;
}

function addBattleActionCandidates(state: State, battle: Battle, actors: Battle['units'], own: Battle['units'], targets: Battle['units'],
  difficulty: AiDifficulty, advanced: boolean, national: boolean, sideUsedTactic: boolean, candidates: Candidate[]) {
  for (const actor of actors) {
    const officer = state.officers.find((item) => item.id === actor.officerId);
    const martial = officer ? derivedOfficerAttributes(state, officer.id).martial : 20;
    for (const target of targets) {
      const gap = distance(actor, target);
      const opposing = state.officers.find((item) => item.id === target.officerId);
      if (gap >= 1 && gap <= troopProfiles[officer?.troopType ?? 'guard'].attackRange
        && canRangedFireThroughWall(battle, { ...actor, troopType: officer?.troopType ?? 'guard' }, target)) {
        const defense = opposing ? derivedOfficerAttributes(state, opposing.id).defense : 10;
        const damage = Math.max(1, Math.floor(martial / 4) + 10 - Math.floor(defense / 10));
        const command: Command = { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: target.id };
        const expected = advanced ? previewCommand(state, command).damageBounds?.min ?? damage : damage;
        const ranged = advanced && gap > troopProfiles[opposing?.troopType ?? 'guard'].attackRange;
        candidates.push({ command, score: target.troops <= expected ? 200 : expected + (battle.gateDefense > 0 ? 5 : 0) + (ranged ? 12 : 0) });
      }
      if (!officer || target.troops === 0) continue;
      for (const tactic of state.tactics) {
        if (tactic.category !== 'control' || !officer.tacticIds.includes(tactic.id) || actor.stamina < tactic.staminaCost
          || gap > tactic.range || national && (sideUsedTactic || actor.stamina < officer.stamina)) continue;
        const chance = tacticChancePercent(gap, officer.baseAttributes.intellect, opposing?.baseAttributes.intellect ?? 0, officer.level, opposing?.level ?? 0, 0, state.ruleMode);
        const damage = tacticDamage(officer.baseAttributes.intellect, target.troops, 2, 0, state.ruleMode);
        const command: Command = { type: 'battleUseTactic', unitId: actor.id, targetUnitId: target.id, tacticId: tactic.id };
        const preview = previewCommand(state, command);
        const expectedDamage = preview.damageBounds?.max ?? damage;
        const odds = preview.successProbability ?? chance / 100;
        const score = advanced ? odds * (expectedDamage + advancedTacticScore(state, battle, actor, target, tactic))
          + (expectedDamage >= target.troops && odds >= 0.75 ? 35 : 0)
          : national ? odds * expectedDamage * 0.45 - (difficulty === 'classic' ? 3 : 0)
            : chance * damage / 100 - (difficulty === 'classic' ? 3 : 0);
        if (score > 0 && preview.valid) candidates.push({ command, score });
      }
    }
    if (advanced && officer && !sideUsedTactic && actor.stamina === officer.stamina) for (const tactic of state.tactics) {
      if (tactic.category !== 'support' || !officer.tacticIds.includes(tactic.id) || actor.stamina < tactic.staminaCost) continue;
      for (const target of own) {
        const benefit = advancedTacticScore(state, battle, actor, target, tactic);
        if (benefit === 0 || distance(actor, target) > tactic.range) continue;
        const command: Command = { type: 'battleUseTactic', unitId: actor.id, targetUnitId: target.id, tacticId: tactic.id };
        const preview = previewCommand(state, command);
        if (preview.valid) candidates.push({ command, score: benefit * (preview.successProbability ?? 0.7) });
      }
    }
  }
}

function chooseBattleMovementCommand(state: State, battle: Battle, actors: Battle['units'], targets: Battle['units'], national: boolean,
  gateBroken: boolean, ownForce: number, rivalForce: number, gates: NonNullable<Battle['gates']>, advanced: boolean,
  legal: (command: Command) => boolean): Command | undefined {
  for (const actor of actors) {
    const camp = national ? actor.factionId === battle.attackerFactionId ? battle.defenderCamp : battle.attackerCamp : undefined;
    const mayAdvanceOnCamp = actor.factionId === battle.attackerFactionId ? gateBroken : gateBroken && ownForce >= rivalForce * 1.4;
    const enemyApproaches = targets.map((target) => ({ target, approach: computeReachableTiles(state, actor.id, target) }));
    const blockedByGate = national && actor.factionId === battle.attackerFactionId && gates.length > 0 && enemyApproaches.every(({ approach }) => approach.length === 0);
    let movementTargets: Array<{ x: number; y: number }>;
    if (blockedByGate) movementTargets = [...gates].sort((a, b) => distance(a, actor) - distance(b, actor));
    else if (actor.factionId === battle.attackerFactionId && camp && mayAdvanceOnCamp) movementTargets = [camp, ...targets];
    else movementTargets = [...targets, ...(camp && mayAdvanceOnCamp ? [camp] : [])].sort((a, b) => distance(a, actor) - distance(b, actor));
    for (const target of movementTargets) {
      const approach = enemyApproaches.find(({ target: enemy }) => enemy === target)?.approach ?? computeReachableTiles(state, actor.id, target);
      const officer = advanced ? state.officers.find(({ id }) => id === actor.officerId) : undefined;
      if (officer && troopProfiles[officer.troopType].attackRange === 2) {
        const positionScore = (point: { x: number; y: number }) => distance(point, target) === 2 ? 2 + Number(battle.tiles.some((tile) => tile.terrain === 'water' && distance(tile, point) === 0)) : 0;
        approach.sort((a, b) => positionScore(b) - positionScore(a));
      }
      for (const tile of approach) {
        const move: Command = { type: 'battleMove', unitId: actor.id, ...tile };
        if (legal(move)) return move;
      }
    }
  }
  return undefined;
}

export function chooseBattleAiCommand(state: State, difficulty: AiDifficulty = state.aiDifficulty): Command {
  const fallback: Command = { type: 'battleEndTurn' };
  const battle = state.battle;
  if (!battle) return fallback;
  const legal = (command: Command) => previewCommand(state, command).valid;
  if (battle.activeDuel?.status === 'active') {
    const duel = battle.activeDuel;
    const challenger = battle.units.find((unit) => unit.id === duel.challengerId);
    const defender = battle.units.find((unit) => unit.id === duel.defenderId);
    const own = challenger?.factionId === battle.activeFactionId ? duel.challengerHp : duel.defenderHp;
    const stamina = challenger?.factionId === battle.activeFactionId ? duel.challengerStamina : duel.defenderStamina;
    const martial = challenger?.factionId === battle.activeFactionId ? duel.challengerMartial : duel.defenderMartial;
    const opposingMartial = challenger?.factionId === battle.activeFactionId ? duel.defenderMartial : duel.challengerMartial;
    const action = own <= 25 ? 'retreat' : stamina < 30 ? 'guard' : martial >= opposingMartial ? 'strike' : 'steady';
    const command: Command = { type: 'duelAction', factionId: battle.activeFactionId, action, skipToEnd: true };
    return legal(command) ? command : fallback;
  }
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

  const own = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
  const enemies = battle.units.filter((unit) => unit.factionId !== battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
  const gateTargets = battle.type === 'siege' && battle.activeFactionId === battle.attackerFactionId && battle.gateDefense > 0
    ? battle.units.filter((unit) => unit.factionId !== battle.activeFactionId && unit.troops === 0) : [];
  const targets = [...enemies, ...gateTargets];
  const actors = own.filter((unit) => !unit.acted);
  if (actors.length === 0) return fallback;
  const formationChange = improvedFormationCommand(battle, own, legal);
  if (formationChange) return formationChange;
  if ((battle.ruleset === 'v3-p1' || battle.ruleset === 'v3-p2') && battle.scenarioId === 'national-campaign') {
    const command = chooseV3NationalBattleCommand(state);
    if (command) return command;
  }
  const sideUsedTactic = own.some((unit) => (unit.tacticSuccesses ?? 0) > 0);
  const national = state.scenarioId === 'national-campaign';
  const gateBroken = !battle.gates?.length || battle.gates.some((gate) => gate.gateHp === 0);
  const gates = national && battle.activeFactionId === battle.attackerFactionId && !gateBroken
    ? (battle.gates ?? []).filter((gate) => gate.gateHp > 0) : [];
  const gateCommands: Candidate[] = [];
  for (const actor of actors) {
    const officer = state.officers.find((item) => item.id === actor.officerId);
    const range = troopProfiles[officer?.troopType ?? 'guard'].attackRange;
    for (const gate of gates) {
      if (distance(actor, gate) <= range) {
        const command: Command = { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: `gate:${gate.x},${gate.y}` };
        if (legal(command)) gateCommands.push({ command, score: 160 - gate.gateHp / 10 });
      }
    }
  }

  const advanced = difficulty === 'advanced' && national;
  const retreat: Command = { type: 'battleRetreat' };
  const ownForce = own.reduce((sum, unit) => sum + unit.troops, 0);
  const rivalForce = enemies.reduce((sum, unit) => sum + unit.troops, 0);
  // Use public force strength, never a predicted random draw.
  if (battle.activeFactionId === battle.attackerFactionId && aiShouldTriggerTacticalRetreat(ownForce, rivalForce, 100, 0).shouldAttempt && legal(retreat)) return retreat;
  if (advanced && battle.activeFactionId === battle.defenderFactionId && rivalForce >= 100
    && ownForce * 3 < rivalForce && battle.gateDefense < 35 && defenderHasSafeRetreat(state, battle) && legal(retreat)) return retreat;

  const candidates: Candidate[] = [...gateCommands];
  addBattleActionCandidates(state, battle, actors, own, targets, difficulty, advanced, national, sideUsedTactic, candidates);
  if (national) for (const actor of actors) {
    const camp = actor.factionId === battle.attackerFactionId ? battle.defenderCamp : battle.attackerCamp;
    const mayOccupy = actor.factionId === battle.attackerFactionId
      ? gateBroken
      : gateBroken && ownForce >= rivalForce * 1.4;
    if (!camp || !mayOccupy) continue;
    const canEnterCamp = computeReachableTiles(state, actor.id)
      .some((point) => point.x === camp.x && point.y === camp.y);
    if (canEnterCamp) {
      candidates.push({ command: { type: 'battleMove', unitId: actor.id, ...camp }, score: 300 });
    } else if (actor.factionId === battle.attackerFactionId && !isV3Ruleset(battle.ruleset)) {
      for (const tile of computeReachableTiles(state, actor.id, camp)) {
        const command: Command = { type: 'battleMove', unitId: actor.id, ...tile };
        if (legal(command)) {
          candidates.push({ command, score: 180 });
          break;
        }
      }
    }
  }

  const action = candidates.sort(byScore).find(({ command }) => legal(command));
  if (action) return action.command;

  const move = chooseBattleMovementCommand(state, battle, actors, targets, national, gateBroken, ownForce, rivalForce, gates, advanced, legal);
  if (move) return move;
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

export function runAiGame(ruleMode: RuleMode, seed: number, options?: GameOptions & { maxMonths?: number; maxCommandsPerMonth?: number; difficulty?: AiDifficulty }): AiGameReport {
  return runGame(ruleMode, seed, options?.maxMonths ?? 100, options?.maxCommandsPerMonth ?? 10_000,
    (state) => chooseAiCommand(state, options?.aiDifficulty ?? options?.difficulty), options);
}
