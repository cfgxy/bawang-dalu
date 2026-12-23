import { previewCommand } from './index.js';
import { monthlyCityConsumption, relationBetween } from './factions.js';
import { SCENARIO_START_YEAR } from './nationalScenario.js';
import { derivedOfficerAttributes } from './scenario.js';
import type { AiDifficulty, City, Command, Officer, RouteKind, State } from './types.js';

const bounded = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const stationed = (state: State, city: City) => state.officers.filter((officer) =>
  officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === city.factionId);

function officerPower(state: State, officer: Officer, troops: number): number {
  const { martial, defense, intellect } = derivedOfficerAttributes(state, officer.id);
  const usableTactics = state.tactics.filter((tactic) => officer.tacticIds.includes(tactic.id) && officer.stamina >= tactic.staminaCost).length;
  return troops * (1 + (martial + defense) / 400) + Math.min(troops, usableTactics * (4 + intellect / 20));
}

export function evaluateCityDefensePower(state: State, city: City, routeKind?: RouteKind): number {
  const rank = { capital: 36, pass: 12, commandery: 5, neutral: 0 } as const;
  const garrisonDefense = Math.min(city.garrison, 58) + Math.max(0, city.garrison - 58) * 0.15;
  const officerDefense = stationed(state, city).reduce(
    (sum, officer) => sum + 4 + officerPower(state, officer, officer.troops) * 0.06,
    0,
  );
  return garrisonDefense + officerDefense + city.defense * 0.5 + (city.rank ? rank[city.rank] : 0) + (routeKind === 'mountain' ? 12 : 0);
}

export function chooseNationalCommand(state: State, factionId: string, difficulty: AiDifficulty): Command {
  const advanced = difficulty === 'advanced';
  const firstMonth = state.year === SCENARIO_START_YEAR && state.month === 0;
  const cooledCities = new Set<unknown>();
  let monthBoundaries = 0;
  let alreadyExpanded = false;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const entry = state.events[i]!;
    if (entry.type === 'event-month-open' && ++monthBoundaries === 2) break;
    if (entry.type === 'event-battle-settlement' && entry.attackerWon === true) cooledCities.add(entry.targetCityId);
    if (entry.type === 'event-faction-surrendered' && Array.isArray(entry.cityIds)) {
      for (const cityId of entry.cityIds) cooledCities.add(cityId);
    }
    if (monthBoundaries === 0 && (entry.type === 'event-dispatch-departure' && entry.attackerFactionId === factionId
      || entry.type === 'event-faction-surrendered' && entry.toFactionId === factionId)) alreadyExpanded = true;
  }

  const cities = new Map(state.cities.map((city) => [city.id, city]));
  const neighbors = (city: City) => state.edges.flatMap((edge) => {
    const other = cities.get(edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : '');
    return other ? [{ city: other, edge }] : [];
  });
  const candidates: { command: Command; score: number }[] = [];
  const add = (command: Command, score: number) => candidates.push({ command, score });
  const own = state.cities.filter((city) => city.factionId === factionId);
  const free = state.officers.filter((officer) => officer.status === 'inactive' && officer.factionId === null);
  const recruit = advanced ? free.sort((a, b) => (b.baseAttributes.politics ?? 0) - (a.baseAttributes.politics ?? 0))[0] : free[0];
  const prisoner = state.officers.find((officer) => officer.status === 'captured' && officer.captorFactionId === factionId);
  const rivals = new Map<string, number>();
  for (const source of own) {
    const commanders = stationed(state, source);
    const sourceDefense = evaluateCityDefensePower(state, source);
    const adjacent = neighbors(source);
    const threats = adjacent.filter(({ city }) => city.factionId && city.factionId !== factionId
      && relationBetween(state, factionId, city.factionId)?.status !== 'truce');
    const consumption = monthlyCityConsumption(state, source);
    const shortFood = source.food < consumption * 2;
    const base = { factionId, cityId: source.id };
    if (source.farm < 100) add({ type: 'developFarm', ...base }, shortFood ? 84 : 54 + (100 - source.farm) / 8);
    if (source.commerce < 100) add({ type: 'developCommerce', ...base }, 54 + (100 - source.commerce) / 8);
    if (source.defense < (threats.length ? 30 : 20)) add({ type: 'buildDefense', ...base }, 76 + (30 - source.defense) / 3);
    if (!shortFood && source.garrison < 180) add({ type: 'levyTroops', ...base, amount: Math.min(25, 180 - source.garrison) },
      source.garrison < 115 ? bounded(76 + (115 - source.garrison) / 4, 76, 94) : 61);
    for (const { city: target, edge } of adjacent) {
      if (target.factionId !== factionId) continue;
      const need = monthlyCityConsumption(state, target) * 2 - target.food;
      const amount = Math.min(120, need + edge.transitLoss, source.food - consumption * 2);
      if (need > 0 && amount > edge.transitLoss) add({ type: 'transportSupply', factionId, fromCityId: source.id, toCityId: target.id, amount }, bounded(76 + need / 12, 76, 94));
    }
    if (source.stationedOfficers.length < 4) {
      const staffing = bounded(72 + (3 - commanders.length) * 4, 72, 88);
      if (recruit) add({ type: 'recruitOfficer', ...base, officerId: recruit.id }, staffing);
      if (prisoner) add({ type: 'persuadePrisoner', ...base, officerId: prisoner.id }, Math.min(88, staffing + 1));
    }
    if (advanced) for (const officer of commanders) for (const item of state.equipment) {
      if (!item.holderOfficerId && !officer.equipmentIds.some((id) => state.equipment.find((gear) => gear.id === id)?.category === item.category)) {
        add({ type: 'transferEquipment', factionId, officerId: officer.id, equipmentId: item.id }, bounded(58 + (item.martialModifier ?? 0) + item.defenseModifier / 2 + 2 * (item.movementModifier ?? 0), 54, 74));
      }
    }
    for (const { city } of threats) {
      const threatRatio = evaluateCityDefensePower(state, city) / Math.max(1, sourceDefense);
      if (threatRatio >= 1.02) rivals.set(city.factionId!, Math.max(threatRatio, rivals.get(city.factionId!) ?? 0));
    }
    if (alreadyExpanded || cooledCities.has(source.id) || shortFood) continue;
    for (const { city: target, edge } of adjacent) {
      if (target.factionId === factionId || (target.factionId !== null && !threats.some(({ city }) => city.id === target.id))
        || (firstMonth && target.factionId !== null)) continue;
      const defense = evaluateCityDefensePower(state, target, edge.routeKind);
      const vulnerable = target.factionId === null || !stationed(state, target).length || target.food < target.garrison * 2
        || !neighbors(target).some(({ city }) => city.factionId === target.factionId);
      for (const commander of commanders) {
        const troops = Math.min(source.garrison - 60, commander.troops);
        if (troops < 55) continue;
        const ratio = officerPower(state, commander, troops) / Math.max(1, defense);
        if (ratio < 1.25 || (ratio < 1.5 && !vulnerable)) continue;
        const bonus = advanced ? (commander.baseAttributes.command - 50) / 10 : 0;
        add({ type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id, commanderId: commander.id, troops },
          bounded(64 + (ratio - 1.25) * 30 + (target.factionId === null ? 6 : 0) + bonus, 64, 84));
      }
    }
  }
  const multiFront = rivals.size >= 2;
  const activeTruces = state.diplomacy.filter((relation) => relation.factionIds.includes(factionId) && relation.status === 'truce').length;
  for (const [targetFactionId, threatRatio] of rivals) {
    if (multiFront && activeTruces < 1) {
      add({ type: 'proposeTruce', factionId, targetFactionId, durationMonths: advanced ? 3 : 2 }, bounded(68 + (threatRatio - 1) * 18, 68, 82));
    }
    // Absorbing a faction counts toward this month's expansion as well.
    if (!firstMonth && !alreadyExpanded && state.cities.filter(({ factionId }) => factionId === targetFactionId).length === 1) {
      const command: Command = { type: 'demandSurrender', factionId, targetFactionId };
      const terms = previewCommand(state, command);
      if (terms.valid) add(command, 86 + 9 * (terms.successProbability ?? 0));
    }
  }
  return candidates.sort((a, b) => b.score - a.score).find(({ command }) => previewCommand(state, command).valid)?.command
    ?? { type: 'endFactionTurn', factionId };
}
