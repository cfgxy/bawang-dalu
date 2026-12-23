import { calculateCityOutput } from './m1Formulas.js';
import type { City, DiplomaticRelation, Officer, SimEvent, State } from './types.js';

export function activeOfficer(officer: Officer) {
  return officer.status === 'stationed' || officer.status === 'on-expedition';
}

export function factionTurnOrder(state: State) {
  const first = Math.max(0, state.factions.findIndex((faction) => faction.player));
  return [...state.factions.slice(first), ...state.factions.slice(0, first)].filter((faction) => !faction.ended);
}

export function monthlyCityConsumption(state: State, city: City): number {
  return state.officers.reduce((sum, officer) => officer.status === 'stationed' && officer.cityId === city.id
    ? sum + Math.max(1, Math.floor(officer.troops / 50)) : sum, city.garrison);
}

export function rollOverMonth(state: State): SimEvent[] {
  for (const city of state.cities) {
    const consumption = monthlyCityConsumption(state, city);
    const shortFood = city.food < consumption;
    city.food -= Math.min(city.food, consumption);
    if (shortFood) city.garrison = Math.max(0, city.garrison - 20);
    city.food = calculateCityOutput(city.population, city.farm, city.commerce, city.food, 'food', 0, state.ruleMode);
    city.gold = calculateCityOutput(city.population, city.commerce, city.farm, city.gold, 'gold', 0, state.ruleMode);
  }
  state.month += 1;
  if (state.month >= 12) { state.month = 0; state.year += 1; }
  const living = factionTurnOrder(state);
  for (const faction of living) { faction.endedTurn = false; faction.commandsRemaining = 4; }
  state.activeFactionId = living[0]?.id ?? state.activeFactionId;
  const step = state.step + 1;
  state.lastRestorePoint = { kind: 'month-start', month: state.month, step };
  state.undoState = null;
  const events: SimEvent[] = [];
  for (const relation of state.diplomacy) if (relation.status === 'truce' && --relation.truceRemainingMonths === 0) {
    relation.status = 'war';
    events.push({ type: 'event-truce-expired', step, factionIds: [...relation.factionIds] });
  }
  events.push({ type: 'event-month-open', step, month: state.month });
  return events;
}

export function relationBetween(state: State, a: string, b: string): DiplomaticRelation | undefined {
  return a !== b ? state.diplomacy.find(({ factionIds }) => factionIds.includes(a) && factionIds.includes(b)) : undefined;
}

export function returnPrisoner(state: State, officer: Officer, exile = false) {
  const home = exile || state.factions.find(({ id }) => id === officer.factionId)?.ended ? undefined
    : state.cities.filter((city) => city.factionId !== null && city.factionId === officer.factionId)
      .sort((a, b) => a.stationedOfficers.length - b.stationedOfficers.length)[0];
  officer.captorFactionId = null;
  officer.status = home ? 'stationed' : 'inactive';
  officer.cityId = home?.id ?? null;
  officer.factionId = home?.factionId ?? null;
  home?.stationedOfficers.push(officer.id);
}

// Ownership and deployments must be settled before checking leaders and endings.
export function settleFactions(state: State): SimEvent[] {
  const events: SimEvent[] = [];
  const record = (type: string, extra: Record<string, unknown> = {}) => events.push({ type, step: state.step + 1, ...extra });
  const leadership = (officer: Officer) => officer.baseAttributes.command + (officer.baseAttributes.charisma ?? 50);
  for (const faction of state.factions) {
    if (faction.ended) continue;
    const cities = state.cities.filter((city) => city.factionId === faction.id);
    const roster = state.officers.filter((officer) => officer.factionId === faction.id && activeOfficer(officer))
      .sort((a, b) => leadership(b) - leadership(a) || a.id.localeCompare(b.id, 'en'));
    if (cities.length === 0 || roster.length === 0) {
      faction.ended = true;
      faction.endedTurn = true;
      faction.commandsRemaining = 0;
      for (const city of cities) { city.factionId = null; city.delegation = null; }
      record('event-faction-eliminated', { factionId: faction.id });
    } else {
      if (!roster.some(({ id }) => id === faction.rulerOfficerId)) {
        const heir = roster.find(({ id }) => id === faction.successorOfficerId) ?? roster[0]!;
        faction.rulerOfficerId = heir.id;
        record('event-ruler-succession', { factionId: faction.id, officerId: heir.id });
      }
      const candidates = roster.filter(({ id }) => id !== faction.rulerOfficerId);
      if (!candidates.some(({ id }) => id === faction.successorOfficerId)) faction.successorOfficerId = candidates[0]?.id ?? null;
    }
  }
  const eliminated = new Set(state.factions.filter((faction) => faction.ended).map(({ id }) => id));
  state.diplomacy = state.diplomacy.filter(({ factionIds }) => !factionIds.some((id) => eliminated.has(id)));
  for (const officer of state.officers) {
    if (officer.status === 'captured' && officer.captorFactionId && eliminated.has(officer.captorFactionId)) {
      returnPrisoner(state, officer);
      record('event-prisoner-released', { officerId: officer.id });
    } else if (activeOfficer(officer) && officer.factionId && eliminated.has(officer.factionId)) {
      officer.cityId = null; officer.expeditionUnitId = null;
      returnPrisoner(state, officer, true);
      for (const city of state.cities) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officer.id);
    }
  }
  const player = state.factions.find((faction) => faction.player);
  if (!player || state.ended) return events;
  const defeated = !state.cities.some((city) => city.factionId === player.id);
  const unified = state.scenarioId === 'national-campaign'
    ? state.cities.length === 24 && state.cities.every((city) => city.factionId === player.id)
    : state.cities.every((city) => city.factionId === null || city.factionId === player.id);
  if (defeated || unified) {
    state.ended = true; state.phase = 'ended';
    record(defeated ? 'event-defeat-ending' : 'event-unification-ending', { factionId: player.id });
  } else if (eliminated.has(state.activeFactionId)) {
    const nextFaction = factionTurnOrder(state).find((faction) => !faction.endedTurn);
    if (nextFaction) state.activeFactionId = nextFaction.id;
    else events.push(...rollOverMonth(state));
  }
  return events;
}
