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

  let monthsSinceCapture = 0;
  for (let index = state.events.length - 1; index >= 0 && monthsSinceCapture < 24; index -= 1) {
    const entry = state.events[index]!;
    if (entry.type === 'event-battle-settlement' && entry.attackerWon === true || entry.type === 'event-faction-surrendered') break;
    if (entry.type === 'event-month-open') monthsSinceCapture += 1;
  }
  const stalled = monthsSinceCapture >= 24;
  const truceAttempted = state.events.some((entry) => entry.factionId === factionId
    && (entry.type === 'event-truce-agreed' || entry.type === 'event-legal-attempt-failed' && entry.command === 'proposeTruce'));
  const cities = new Map(state.cities.map((city) => [city.id, city]));
  const neighbors = (city: City) => state.edges.flatMap((edge) => {
    const other = cities.get(edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : '');
    return other ? [{ city: other, edge }] : [];
  });
  const candidates: { command: Command; score: number }[] = [];
  const add = (command: Command, score: number) => candidates.push({ command, score });
  const own = state.cities.filter((city) => city.factionId === factionId);
  const prisoner = state.officers.find((officer) => officer.status === 'captured' && officer.captorFactionId === factionId);
  const rivals = new Map<string, number>();
  for (const source of own) {
    const commanders = stationed(state, source);
    const sourceDefense = evaluateCityDefensePower(state, source);
    const adjacent = neighbors(source);
    const threats = adjacent.filter(({ city }) => city.factionId && city.factionId !== factionId
      && relationBetween(state, factionId, city.factionId)?.status !== 'truce');
    const consumption = monthlyCityConsumption(state, source);
    const shortFood = source.food < consumption * 3;
    const base = { factionId, cityId: source.id };
    const workers = commanders.filter((officer) => officer.stamina >= 15);
    const bestWorker = workers.slice().sort((a, b) => {
      const score = (officer: Officer) => (officer.baseAttributes.politics ?? 50) + (officer.baseAttributes.charisma ?? 50);
      return score(b) - score(a) || a.id.localeCompare(b.id);
    })[0];
    const order = source.order ?? 50;
    if (order < 55 && bestWorker) {
      add({ type: 'pacifyCity', ...base, officerId: bestWorker.id }, 92 + (55 - order));
    } else if (order < 70 && bestWorker) {
      add({ type: 'pacifyCity', ...base, officerId: bestWorker.id }, 52 + (70 - order) / 2);
    }
    if (source.farm < 100) add({ type: 'developFarm', ...base, ...(bestWorker ? { officerId: bestWorker.id } : {}) }, shortFood ? 84 : 54 + (100 - source.farm) / 8);
    if (source.commerce < 100) add({ type: 'developCommerce', ...base, ...(bestWorker ? { officerId: bestWorker.id } : {}) }, 54 + (100 - source.commerce) / 8);
    if (source.defense < (threats.length ? 30 : 20) && bestWorker) add({ type: 'buildDefense', ...base, officerId: bestWorker.id }, 76 + (30 - source.defense) / 3);
    const marketLimit = Math.floor(source.population / 100);
    if (source.food < consumption * 3 && source.gold >= 20 && marketLimit >= 10) {
      add({ type: 'tradeFood', ...base, amount: 10, direction: 'buy' }, 94 + (consumption * 3 - source.food) / 10);
    } else if (source.food > consumption * 6 && marketLimit >= 10) {
      add({ type: 'tradeFood', ...base, amount: 10, direction: 'sell' }, 42);
    }
    if (!shortFood && !source.starving && source.garrison < 600) {
      add(
        { type: 'levyTroops', ...base, amount: Math.min(100, 600 - source.garrison) },
        source.garrison < 400 ? bounded(76 + (400 - source.garrison) / 12, 76, 94) : 61,
      );
    }
    for (const officer of workers) {
      const cap = Math.floor(200 + 6 * officer.baseAttributes.command + 80 * officer.level);
      const delta = Math.min(150, cap - officer.troops, source.garrison);
      if (delta >= 10 && source.food >= 1) {
        add(
          { type: 'assignTroops', ...base, officerId: officer.id, delta },
          63 + Math.min(20, (cap - officer.troops) / 20),
        );
      }
    }
    for (const { city: target, edge } of adjacent) {
      if (target.factionId !== factionId) continue;
      const need = monthlyCityConsumption(state, target) * 2 - target.food;
      const amount = Math.min(120, need + edge.transitLoss, source.food - consumption * 2);
      if (need > 0 && amount > edge.transitLoss) add({ type: 'transportSupply', factionId, fromCityId: source.id, toCityId: target.id, amount }, bounded(76 + need / 12, 76, 94));
    }
    const searchable = state.officers.some((officer) => officer.status === 'inactive' && !officer.discovered && officer.discoveryCityId === source.id)
      || state.equipment.some((item) => item.ownerType === 'lost' && item.discoveryCityId === source.id);
    if (searchable && bestWorker && source.gold >= 20 && source.food >= 10) {
      add({ type: 'searchCity', ...base, officerId: bestWorker.id }, 88);
    }
    if (source.stationedOfficers.length < 6) {
      const staffing = bounded(92 + (3 - commanders.length) * 2, 92, 96);
      const localRecruit = state.officers
        .filter((officer) => officer.status === 'inactive' && officer.factionId === null && officer.discovered && officer.discoveryCityId === source.id)
        .sort((a, b) => (b.baseAttributes.charisma ?? 50) - (a.baseAttributes.charisma ?? 50) || a.id.localeCompare(b.id))[0];
      if (localRecruit) add({ type: 'recruitOfficer', ...base, officerId: localRecruit.id }, staffing);
      if (prisoner) add({ type: 'persuadePrisoner', ...base, officerId: prisoner.id }, Math.min(96, staffing + 1));
    }
    for (const officer of commanders) {
      if ((officer.loyalty < 60 || (officer.shakenMonths ?? 0) > 0) && source.gold >= 30) {
        add({ type: 'rewardOfficer', factionId, officerId: officer.id, reward: 'gold', amount: 20 }, 70 + (60 - officer.loyalty) / 2);
      }
    }
    if (advanced) for (const officer of commanders) for (const item of state.equipment) {
      const holder = item.holderOfficerId ? state.officers.find(({ id }) => id === item.holderOfficerId) : undefined;
      const sameCity = item.ownerType === 'cityVault' && item.ownerCityId === source.id
        || holder?.factionId === factionId && holder.status === 'stationed' && holder.cityId === source.id;
      if (sameCity && !officer.equipmentIds.some((id) => state.equipment.find((gear) => gear.id === id)?.category === item.category)) {
        add({ type: 'transferEquipment', factionId, officerId: officer.id, equipmentId: item.id }, bounded(58 + (item.martialModifier ?? 0) + item.defenseModifier / 2 + 2 * (item.movementModifier ?? 0), 54, 74));
      }
    }
    for (const { city } of threats) {
      const threatRatio = evaluateCityDefensePower(state, city) / Math.max(1, sourceDefense);
      rivals.set(city.factionId!, Math.max(threatRatio, rivals.get(city.factionId!) ?? 0));
    }
    const sourceIsBorder = adjacent.some(({ city }) => city.factionId !== factionId);
    const borderTargets = sourceIsBorder ? [] : adjacent.filter(({ city: target }) => target.factionId === factionId
      && neighbors(target).some(({ city }) => city.factionId && city.factionId !== factionId));
    for (const target of borderTargets) {
      const distanceEdge = state.edges.find((edge) => edge.from === source.id && edge.to === target.city.id
        || edge.to === source.id && edge.from === target.city.id);
      if (!distanceEdge || source.id === target.city.id) continue;
      const rearOfficer = commanders.find((officer) => officer.troops > 0);
      if (rearOfficer && target.city.stationedOfficers.length < 5) {
        add(
          { type: 'moveOfficer', factionId, officerId: rearOfficer.id, toCityId: target.city.id, withTroops: true },
          stalled ? 160 : 120,
        );
      }
    }
    if (alreadyExpanded || cooledCities.has(source.id) || shortFood || source.starving || (source.cooldownMonths ?? 0) > 0) continue;
    for (const { city: target, edge } of adjacent) {
      if (target.factionId === factionId || (target.factionId !== null && !threats.some(({ city }) => city.id === target.id))
        || (firstMonth && target.factionId !== null)
        || (state.year === SCENARIO_START_YEAR && state.month < 12 && target.rank === 'capital'
          && state.factions.some((faction) => faction.id === target.factionId && faction.player))) continue;
      const defense = evaluateCityDefensePower(state, target, edge.routeKind);
      const targetIsPlayer = state.factions.some((faction) => faction.id === target.factionId && faction.player);
      const vulnerable = target.factionId === null || !stationed(state, target).length
        || !neighbors(target).some(({ city }) => city.factionId === target.factionId);
      const group = commanders.filter((officer) => officer.troops > 0).slice()
        .sort((a, b) => officerPower(state, b, b.troops) - officerPower(state, a, a.troops))
        .slice(0, 5);
      const groupTroops = group.reduce((sum, officer) => sum + officer.troops, 0);
      const groupPower = group.reduce((sum, officer) => sum + officerPower(state, officer, officer.troops), 0);
      const groupRatio = groupPower / Math.max(1, defense);
      // Carry enough food for gate attacks and the advance to the enemy camp.
      const supplyFood = Math.max(1, Math.ceil(groupTroops / 15));
      let minimumRatio: number;
      if (stalled) minimumRatio = vulnerable ? 1 : 1.2;
      else if (targetIsPlayer) minimumRatio = 1.15;
      else minimumRatio = vulnerable ? 1.8 : 2.4;
      if (group.length > 0 && groupTroops >= 55 && source.food >= supplyFood && groupRatio >= minimumRatio) {
        const command: Command = {
          type: 'dispatchExpedition',
          factionId,
          sourceCityId: source.id,
          targetCityId: target.id,
          commanderId: group[0]!.id,
          officerIds: group.map(({ id }) => id),
          troops: groupTroops,
          supplyFood,
        };
        const commandBonus = advanced ? (group[0]!.baseAttributes.command - 50) / 10 : 0;
        add(
          command,
          bounded(76 + (groupRatio - minimumRatio) * 22 + (target.factionId === null ? 6 : 0)
            + (targetIsPlayer ? 50 : 0) + (stalled ? 60 : 0) + commandBonus, 76, stalled ? 180 : 150),
        );
      }
    }
  }
  const multiFront = rivals.size >= 2;
  const activeTruces = state.diplomacy.filter((relation) => relation.factionIds.includes(factionId) && relation.status === 'truce').length;
  for (const [targetFactionId, threatRatio] of rivals) {
    if (multiFront && activeTruces < 1 && !truceAttempted) {
      add({ type: 'proposeTruce', factionId, targetFactionId, durationMonths: advanced ? 4 : 3 }, bounded(88 + (threatRatio - 1) * 8, 84, 92));
    }
    // Absorbing a faction counts toward this month's expansion as well.
    if (!firstMonth && !alreadyExpanded && state.cities.filter(({ factionId }) => factionId === targetFactionId).length === 1) {
      const command: Command = { type: 'demandSurrender', factionId, targetFactionId };
      const terms = previewCommand(state, command);
      if (terms.valid) add(command, 100 + 10 * (terms.successProbability ?? 0));
    }
  }
  return candidates.sort((a, b) => b.score - a.score).find(({ command }) => previewCommand(state, command).valid)?.command
    ?? { type: 'endFactionTurn', factionId };
}
