import { drawUint32 } from './prng.js';
import { calculateCityOutput } from './m1Formulas.js';
import { seasonalFoodIncome, seasonalGoldIncome, monthlyFoodUse, commandQuotaForCityCount } from './nationalEconomy.js';
import type { City, DiplomaticRelation, Officer, SimEvent, State } from './types.js';
import { officerBirthYears } from './historicalOfficers.js';
import { isV3State, V3_SEASONAL_OVERFLOW_TRIM, v3FoodSoftCap, v3GoldSoftCap } from './v3Rules.js';

export function activeOfficer(officer: Officer) {
  return officer.status === 'stationed' || officer.status === 'on-expedition';
}

export function factionTurnOrder(state: State) {
  const first = Math.max(0, state.factions.findIndex((faction) => faction.player));
  return [...state.factions.slice(first), ...state.factions.slice(0, first)].filter((faction) => !faction.ended);
}

export function monthlyCityConsumption(state: State, city: City): number {
  const stationed = state.officers.reduce((sum, officer) => officer.status === 'stationed' && officer.cityId === city.id ? sum + officer.troops : sum, 0);
  if (state.scenarioId === 'national-campaign' && state.economyModel === 'seasonal-v2') return monthlyFoodUse(city, stationed);
  return state.officers.reduce((sum, officer) => officer.status === 'stationed' && officer.cityId === city.id
    ? sum + Math.max(1, Math.floor(officer.troops / 50)) : sum, city.garrison);
}

export function rollOverMonth(state: State): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.scenarioId === 'national-campaign' && state.economyModel === 'seasonal-v2') {
    const nextMonth = (state.month + 1) % 12;
    const harvestCities: string[] = []; let harvestTotal = 0; const harvestKind = nextMonth === 3 ? 'gold' : nextMonth === 9 ? 'food' : undefined;
    for (const city of state.cities) {
      if (city.cooldownMonths !== undefined) city.cooldownMonths = Math.max(0, city.cooldownMonths - 1);
      const stationed = state.officers.filter((officer) => officer.status === 'stationed' && officer.cityId === city.id);
      const use = monthlyFoodUse(city, stationed.reduce((sum, officer) => sum + officer.troops, 0));
      const available = city.food;
      city.food = Math.max(0, city.food - use);
      city.starving = available === 0 && use > 0;
      const shortage = Math.max(0, use - available);
      if (shortage > 0) {
        const multiplier = available === 0 ? 2 : 1;
        city.garrison = Math.max(0, city.garrison - Math.min(Math.ceil(shortage * 5 * multiplier), Math.floor(city.garrison * (available === 0 ? .4 : .2))));
        city.order = Math.max(0, (city.order ?? 50) - Math.min(5, Math.ceil(shortage / 100)) * multiplier);
        for (const officer of stationed) officer.stamina = Math.max(0, officer.stamina - 5 * multiplier);
        events.push({ type: 'event-food-shortage', step: state.step + 1, cityId: city.id, shortage });
      }
      city.population = Math.min(9999999, city.population + Math.floor(city.population * (.001 + .0015 * (city.order ?? 50) / 100)));
      for (const officer of stationed) officer.stamina = Math.min(100, officer.stamina + (shortage ? 10 : 22));
      if (city.order !== undefined && nextMonth === 3) { const gain = seasonalGoldIncome(city.population, city.commerce, city.order, city.cityMultiplier ?? 1); city.gold = Math.min(999999, city.gold + gain); harvestCities.push(city.id); harvestTotal += gain; }
      if (city.order !== undefined && nextMonth === 9) { const gain = seasonalFoodIncome(city.population, city.farm, city.order, city.cityMultiplier ?? 1); city.food = Math.min(999999, city.food + gain); harvestCities.push(city.id); harvestTotal += gain; }
      if (isV3State(state) && nextMonth === 3) {
        const excess = Math.max(0, city.gold - v3GoldSoftCap(city, state.gameRules?.resourceTier));
        const trimmed = Math.floor(excess * V3_SEASONAL_OVERFLOW_TRIM);
        if (trimmed) { city.gold -= trimmed; events.push({ type: 'event-storage-maintenance', step: state.step + 1, cityId: city.id, resource: 'gold', amount: trimmed }); }
      }
      if (isV3State(state) && nextMonth === 9) {
        const excess = Math.max(0, city.food - v3FoodSoftCap(city, state.gameRules?.resourceTier));
        const trimmed = Math.floor(excess * V3_SEASONAL_OVERFLOW_TRIM);
        if (trimmed) { city.food -= trimmed; events.push({ type: 'event-storage-maintenance', step: state.step + 1, cityId: city.id, resource: 'food', amount: trimmed }); }
      }
    }
    if (harvestKind) events.push({ type: 'event-seasonal-harvest', step: state.step + 1, kind: harvestKind, month: nextMonth, totalGain: harvestTotal, cities: harvestCities });
  } else {
    for (const city of state.cities) {
      const consumption = monthlyCityConsumption(state, city);
      const shortFood = city.food < consumption;
      city.food -= Math.min(city.food, consumption);
      if (shortFood) city.garrison = Math.max(0, city.garrison - 20);
      // The five-city slice retains its original rolling output model.
      city.food = calculateCityOutput(city.population, city.farm, city.commerce, city.food, 'food', 0, state.ruleMode);
      city.gold = calculateCityOutput(city.population, city.commerce, city.farm, city.gold, 'gold', 0, state.ruleMode);
    }
  }
  if (state.scenarioId === 'national-campaign' && state.economyModel === 'seasonal-v2') for (const officer of state.officers.filter((item) => item.loyalty < 25)) {
    const draw = drawUint32(state.prng); state.prng = draw.next;
    if (draw.value % 100 < 5) { officer.shakenMonths = Math.max(1, officer.shakenMonths ?? 0); events.push({ type: 'event-loyalty-unrest', step: state.step + 1, officerId: officer.id, factionId: officer.factionId }); }
  }
  state.month += 1;
  if (state.month >= 12) { state.month = 0; state.year += 1; }
  if (state.ruleset === 'v3-p2' && state.gameRules?.noAgingDeath === false && state.month === 0) {
    let died = false;
    for (const officer of state.officers) {
      const birth = officerBirthYears[officer.id]; if (birth === undefined || officer.status === 'dead' || officer.status === 'captured') continue;
      const age = state.year - birth; if (age < 70) continue;
      const draw = drawUint32(state.prng); state.prng = draw.next;
      if (draw.value % 100 >= Math.min(20, age - 69)) continue;
      died = true;
      const city = officer.cityId ? state.cities.find((item) => item.id === officer.cityId) : undefined;
      if (city) city.stationedOfficers = city.stationedOfficers.filter((id) => id !== officer.id);
      if (city) city.garrison = Math.min(10000, city.garrison + officer.troops);
      for (const equipmentId of officer.equipmentIds) {
        const item = state.equipment.find((gear) => gear.id === equipmentId); if (!item) continue;
        item.holderOfficerId = null; item.ownerType = city ? 'cityVault' : 'lost'; item.ownerCityId = city?.id ?? null; item.ownerFactionId = city?.factionId ?? null;
      }
      officer.equipmentIds = []; officer.status = 'dead'; officer.cityId = null; officer.factionId = null; officer.expeditionUnitId = null; officer.captorFactionId = null; officer.troops = 0;
      events.push({ type: 'event-officer-died', step: state.step + 1, officerId: officer.id, cause: 'aging', age });
    }
    if (died) events.push(...settleFactions(state));
  }
  const living = factionTurnOrder(state);
  for (const faction of living) { faction.endedTurn = false; faction.commandsRemaining = state.scenarioId === 'national-campaign' ? commandQuotaForCityCount(state.cities.filter((city) => city.factionId === faction.id).length) : 4; }
  state.activeFactionId = living[0]?.id ?? state.activeFactionId;
  const step = state.step + 1;
  state.lastRestorePoint = { kind: 'month-start', month: state.month, step };
  state.undoState = null;
  for (const relation of state.diplomacy) if (relation.status === 'truce' && --relation.truceRemainingMonths === 0) {
    relation.status = 'war'; events.push({ type: 'event-truce-expired', step, factionIds: [...relation.factionIds] });
  }
  events.push({ type: 'event-month-open', step, month: state.month });
  return events;
}

export function relationBetween(state: State, a: string, b: string): DiplomaticRelation | undefined {
  return a !== b ? state.diplomacy.find(({ factionIds }) => factionIds.includes(a) && factionIds.includes(b)) : undefined;
}

export function syncEquipmentOwnership(state: State): void {
  for (const item of state.equipment) {
    if (item.holderOfficerId !== null) {
      const holder = state.officers.find(({ id }) => id === item.holderOfficerId);
      if (holder) {
        item.ownerType = 'officer';
        item.ownerFactionId = holder.factionId;
        item.ownerCityId = holder.cityId;
      }
    } else if (item.ownerType === 'cityVault' && item.ownerCityId !== null) {
      const city = state.cities.find(({ id }) => id === item.ownerCityId);
      if (city) item.ownerFactionId = city.factionId;
    }
  }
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
  syncEquipmentOwnership(state);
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
  syncEquipmentOwnership(state);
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
