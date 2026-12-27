import { dispatchCommand } from './index.js';
import { validateStateInvariants } from './invariants.js';
import { createGame } from './scenario.js';
import { calculateCityOutput, creditCityInventory } from './m1Formulas.js';
import { monthlyCityConsumption } from './factions.js';
import { monthlyFoodUse, seasonalFoodIncome, seasonalGoldIncome, tradeFood as calculateTradeFood } from './nationalEconomy.js';
import type { Command, GameOptions, RuleMode, State, Transition } from './types.js';

type Range = { min: number; max: number };
export interface AiGameReport {
  ruleMode: RuleMode;
  seed: number;
  months: number;
  ended: boolean;
  ending: 'unification' | 'defeat' | null;
  commands: number;
  maxCommandsPerMonth: number;
  commandCounts: Partial<Record<Command['type'], number>>;
  resourceBounds: Record<'food' | 'gold' | 'garrison', Range>;
  cityCountBounds: { byFaction: Record<string, Range>; activeFactions: Range };
  longestNoCaptureMonths: number;
  illegalResourceGains: 0;
  invariantErrors: 0;
}

const calendarMonth = (state: State) => (state.year - 1) * 12 + state.month;
const persistentCollections = ['cities', 'factions', 'officers', 'equipment', 'tactics', 'edges'] as const;
const resourceCaps = { food: 9999, gold: 9999, garrison: 10000 } as const;
const nationalResourceCaps = { food: 999999, gold: 999999, garrison: 10000 } as const;
const resources = ['food', 'gold', 'garrison'] as const;
const capsFor = (state: State) => state.scenarioId === 'national-campaign' ? nationalResourceCaps : resourceCaps;
const range = () => ({ min: Infinity, max: -Infinity });
function include(bounds: Range, value: number) {
  if (value < bounds.min) bounds.min = value;
  if (value > bounds.max) bounds.max = value;
}

// Bound each city's positive deltas by independently accounting for legitimate credits.
// Battle damage can only reduce the pre-step unit strength; in that case this is an upper bound.
export function checkResourceGains(before: State, result: Transition, command: Command, openedMonth: boolean): void {
  const { state: after, eventLog } = result;
  const battle = before.battle;
  const settlement = battle && !after.battle ? eventLog.find(({ type }) => type === 'event-battle-settlement') : undefined;
  const withdrawal = settlement && command.type === 'battleRetreat';
  const retreatCity = withdrawal && settlement.attackerWon && battle ? before.cities.find((city) => city.id !== battle.targetCityId
    && city.factionId === battle.defenderFactionId && before.edges.some((edge) =>
      edge.from === city.id && edge.to === battle.targetCityId || edge.to === city.id && edge.from === battle.targetCityId)) : undefined;
  const batch = command.type === 'batchDomestic' ? command.commands : undefined;
  const transportEdge = command.type === 'transportSupply' ? before.edges.find(({ from, to }) =>
    from === command.fromCityId && to === command.toCityId || to === command.fromCityId && from === command.toCityId) : undefined;
  const expeditionTroops = settlement && battle ? battle.units.reduce((sum, unit) => sum + (unit.factionId === battle.attackerFactionId
    ? Math.max(0, unit.troops - (withdrawal && !settlement.attackerWon ? 15 : 0)) : 0), 0) : 0;
  for (let index = 0; index < before.cities.length; index += 1) {
    const city = before.cities[index]!;
    const next = after.cities[index]!;
    const caps = capsFor(before);
    if (before.scenarioId === 'national-campaign') {
      let food = city.food;
      let gold = city.gold;
      let garrison = city.garrison;
      if (command.type === 'levyTroops' && command.cityId === city.id) garrison += command.amount;
      if (command.type === 'tradeFood' && command.cityId === city.id) {
        try {
          const detail = calculateTradeFood(city, before.month, command.amount, command.direction, monthlyCityConsumption(before, city));
          if (detail.foodDelta > 0) food += detail.foodDelta;
          if (detail.goldDelta > 0) gold += detail.goldDelta;
        } catch {
          // 非法交易会在 dispatchCommand 前被拦截。
        }
      }
      if (command.type === 'searchCity' && command.cityId === city.id) {
        const search = eventLog.find((entry) => entry.type === 'event-search-empty');
        gold += Number(search?.gain ?? 0);
      }
      if (command.type === 'assignTroops' && command.cityId === city.id && command.delta < 0) garrison += -command.delta;
      if (command.type === 'moveOfficer' && command.toCityId !== city.id && command.withTroops === false) {
        const officer = before.officers.find(({ id }) => id === command.officerId);
        if (officer?.cityId === city.id) garrison += officer.troops;
      }
      if (command.type === 'dispatchExpedition' && command.sourceCityId === city.id && command.troops !== undefined) {
        const ids = command.officerIds ?? [command.commanderId];
        const total = ids.reduce((sum, id) => sum + (before.officers.find((officer) => officer.id === id)?.troops ?? 0), 0);
        garrison += Math.max(0, total - command.troops);
      }
      if (command.type === 'transportSupply' && command.toCityId === city.id) {
        const transport = eventLog.find((entry) => entry.type === 'event-command-commit' && entry.command === command.type);
        food += command.resource === 'gold' ? 0 : Math.max(0, command.amount - Number(transport?.loss ?? 0));
        gold += command.resource === 'gold' ? Math.max(0, command.amount - Number(transport?.loss ?? 0)) : 0;
      }
      if (settlement && battle) {
        if (settlement.attackerWon && city.id === battle.targetCityId) garrison = expeditionTroops;
        if (!settlement.attackerWon && city.id === battle.sourceCityId) garrison += expeditionTroops;
        if (!settlement.attackerWon && city.id === battle.targetCityId) {
          const garrisonUnit = battle.units.find((unit) => unit.factionId === battle.defenderFactionId && unit.officerId === null);
          if (garrisonUnit) garrison = garrisonUnit.troops;
        }
        if (retreatCity?.id === city.id) {
          const abandoned = before.cities.find(({ id }) => id === battle.targetCityId)!;
          const garrisonUnit = battle.units.find((unit) => unit.factionId === battle.defenderFactionId && unit.officerId === null);
          garrison = Math.min(caps.garrison, garrison + Math.max(0, (garrisonUnit?.troops ?? abandoned.garrison) - 15));
        }
      }
      if (openedMonth) {
        const nextMonth = (before.month + 1) % 12;
        const stationedTroops = after.officers.reduce((sum, officer) => officer.status === 'stationed' && officer.cityId === next.id ? sum + officer.troops : sum, 0);
        food = Math.max(0, food - monthlyFoodUse(next, stationedTroops));
        if (nextMonth === 3) gold += seasonalGoldIncome(next.population, next.commerce, next.order ?? 50, next.cityMultiplier ?? 1);
        if (nextMonth === 9) food += seasonalFoodIncome(next.population, next.farm, next.order ?? 50, next.cityMultiplier ?? 1);
      }
      if (next.food > Math.max(city.food, food) || next.gold > Math.max(city.gold, gold) || next.garrison > Math.max(city.garrison, garrison)) {
        throw new Error(`AI illegal resource gain at step ${after.step}: ${command.type}, ${city.id}`);
      }
      continue;
    }
    let { food, gold, garrison } = city;
    if (command.type === 'levyTroops' && command.cityId === city.id) garrison += command.amount;
    if (batch) for (const child of batch) if (child.type === 'levyTroops' && child.cityId === city.id) garrison += child.amount;
    if (command.type === 'transportSupply' && transportEdge && command.toCityId === city.id) {
      food = creditCityInventory(food, Math.max(0, command.amount - transportEdge.transitLoss));
    }
    if (command.type === 'undoLastCommand') {
      const prior = before.undoState?.cities[index];
      if (prior) ({ food, gold, garrison } = prior);
    }
    if (settlement && battle) {
      if (settlement.attackerWon && city.id === battle.targetCityId) garrison = expeditionTroops;
      if (!settlement.attackerWon && city.id === battle.sourceCityId) garrison += expeditionTroops;
      if (!settlement.attackerWon && city.id === battle.targetCityId) {
        const garrisonUnit = battle.units.find((unit) => unit.factionId === battle.defenderFactionId && unit.officerId === null);
        if (garrisonUnit) garrison = garrisonUnit.troops;
      }
      if (retreatCity?.id === city.id) {
        const abandoned = before.cities.find(({ id }) => id === battle.targetCityId)!;
        const garrisonUnit = battle.units.find((unit) => unit.factionId === battle.defenderFactionId && unit.officerId === null);
        garrison = Math.min(resourceCaps.garrison, garrison + Math.max(0, (garrisonUnit?.troops ?? abandoned.garrison) - 15));
      }
    }
    if (openedMonth) {
      // On rollover, stationed officers are unchanged by settlement itself; end-turn
      // delegation can have spent gold, so use the pre-step treasury as an upper bound.
      const consumption = next.stationedOfficers.reduce((sum, officerId) => {
        const officer = after.officers.find(({ id }) => id === officerId)!;
        return sum + Math.max(1, Math.floor(officer.troops / 50));
      }, next.garrison);
      food = calculateCityOutput(next.population, next.farm, next.commerce, Math.max(0, food - consumption), 'food', 0, before.ruleMode);
      gold = calculateCityOutput(next.population, next.commerce, next.farm, gold, 'gold', 0, before.ruleMode);
    }
    if (next.food > Math.max(city.food, food) || next.gold > Math.max(city.gold, gold) || next.garrison > Math.max(city.garrison, garrison)) {
      throw new Error(`AI illegal resource gain at step ${after.step}: ${command.type}, ${city.id}`);
    }
  }
}

export function runGame(
  ruleMode: RuleMode, seed: number, maxMonths: number, commandLimit: number, choose: (state: State) => Command,
  observeOrOptions?: ((result: Transition, command: Command) => void) | GameOptions, options?: GameOptions,
): AiGameReport {
  if (!Number.isSafeInteger(maxMonths) || maxMonths < 0) throw new RangeError('Invalid month limit');
  if (!Number.isSafeInteger(commandLimit) || commandLimit < 0) throw new RangeError('Invalid command limit');
  const observe = typeof observeOrOptions === 'function' ? observeOrOptions : undefined;
  let state = createGame(ruleMode, seed, typeof observeOrOptions === 'function' ? options : observeOrOptions ?? options);
  const entities = persistentCollections.map((key) => state[key].map(({ id }) => id));
  const settlements = new Set<number>();
  const byFaction = Object.fromEntries(state.factions.map(({ id }) => [id, range()]));
  const report: AiGameReport = {
    ruleMode, seed, months: 0, ended: false, ending: null, commands: 0, maxCommandsPerMonth: 0,
    commandCounts: {}, resourceBounds: { food: range(), gold: range(), garrison: range() },
    cityCountBounds: { byFaction, activeFactions: range() }, longestNoCaptureMonths: 0, illegalResourceGains: 0, invariantErrors: 0,
  };
  const checkState = (current: State, lastCommand?: Command) => {
    const invariants = validateStateInvariants(current);
    if (!invariants.valid) throw new Error(`AI invariant failure at step ${current.step}: ${invariants.errors.join(', ')}`);
    for (const [index, key] of persistentCollections.entries()) {
      const ids = entities[index]!;
      if (current[key].length !== ids.length || current[key].some(({ id }, position) => id !== ids[position])) {
        throw new Error(`AI entity loss or duplication in ${key} at step ${current.step}`);
      }
    }
    const cityCounts: Record<string, number> = {};
    for (const city of current.cities) {
      if (city.factionId) cityCounts[city.factionId] = (cityCounts[city.factionId] ?? 0) + 1;
      for (const key of resources) {
        const amount = city[key];
        if (amount > capsFor(current)[key]) throw new Error(`AI resource out of bounds: ${key}`);
        include(report.resourceBounds[key], amount);
      }
      if (city.farm > 100 || city.commerce > 100) throw new Error('AI development out of bounds');
    }
    let active = 0;
    for (const faction of current.factions) {
      include(byFaction[faction.id]!, cityCounts[faction.id] ?? 0);
      if (!faction.ended) active += 1;
    }
    include(report.cityCountBounds.activeFactions, active);
    if (current.battle) {
      const { tiles, units } = current.battle;
      const living = units.filter((unit) => unit.troops > 0 && !unit.eliminated);
      const positions = new Set(living.map(({ x, y }) => `${x},${y}`));
      if (positions.size !== living.length || units.some((unit) => !tiles.some((tile) => tile.x === unit.x && tile.y === unit.y))) {
        const collisions = [...positions].filter((position) => living.filter((unit) => `${unit.x},${unit.y}` === position).length > 1);
        throw new Error(`AI battle unit out of bounds or colliding at step ${current.step} after ${lastCommand?.type ?? 'initialization'}: ${units.filter((unit) => !tiles.some((tile) => tile.x === unit.x && tile.y === unit.y)).map((unit) => `${unit.id}@${unit.x},${unit.y}`).join(';')} ${collisions.map((position) => `${position}=${units.filter((unit) => `${unit.x},${unit.y}` === position).map((unit) => unit.id).join(',')}`).join(';')}`);
      }
    }
  };
  checkState(state);
  let commandsThisMonth = 0;
  let changedOwnership = false;
  let noCaptureMonths = 0;
  while (!state.ended && report.months < maxMonths) {
    if (++commandsThisMonth > commandLimit) throw new Error(`AI exceeded maxCommandsPerMonth (${commandLimit}) in month ${calendarMonth(state)}`);
    const command = choose(state);
    const result = dispatchCommand(state, command);
    if (result.outcome !== 'applied') throw new Error(`AI selected an illegal command at step ${state.step}: ${command.type}`);
    const next = result.state;
    const beforeMonth = calendarMonth(state);
    const afterMonth = calendarMonth(next);
    if (next.step === state.step && next.phase === state.phase && afterMonth === beforeMonth) {
      throw new Error(`AI made no progress at step ${state.step}: ${command.type}`);
    }
    report.commands += 1;
    report.maxCommandsPerMonth = Math.max(report.maxCommandsPerMonth, commandsThisMonth);
    report.commandCounts[command.type] = (report.commandCounts[command.type] ?? 0) + 1;
    const openings = result.eventLog.filter((item) => item.type === 'event-month-open');
    if (openings.length > 1 || openings.length && settlements.has(afterMonth)) throw new Error('AI duplicate monthly settlement');
    if (afterMonth !== beforeMonth + openings.length || openings.some((item) => item.month !== next.month)) {
      throw new Error('AI invalid monthly progression');
    }
    checkResourceGains(state, result, command, openings.length !== 0);
    changedOwnership ||= state.cities.some((city, index) => city.factionId !== next.cities[index]?.factionId);
    if (openings.length) {
      noCaptureMonths = changedOwnership ? 0 : noCaptureMonths + 1;
      report.longestNoCaptureMonths = Math.max(report.longestNoCaptureMonths, noCaptureMonths);
      changedOwnership = false;
      settlements.add(afterMonth);
      report.months += 1;
      commandsThisMonth = 0;
    }
    for (const item of result.eventLog) {
      if (item.type === 'event-unification-ending') report.ending = 'unification';
      if (item.type === 'event-defeat-ending') report.ending = 'defeat';
    }
    checkState(next, command);
    observe?.(result, command);
    state = next;
  }
  report.ended = state.ended;
  if (report.ended !== (report.ending !== null)) throw new Error('AI ending event does not match state');
  return report;
}
