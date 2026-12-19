import { dispatchCommand } from './index.js';
import { validateStateInvariants } from './invariants.js';
import { createGame } from './scenario.js';
import type { Command, RuleMode, State, Transition } from './types.js';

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
  invariantErrors: 0;
}

const calendarMonth = (state: State) => (state.year - 1) * 12 + state.month;
const persistentCollections = ['cities', 'factions', 'officers', 'equipment', 'tactics', 'edges'] as const;
const resourceCaps = { food: 9999, gold: 9999, garrison: 10000 } as const;

export function runGame(
  ruleMode: RuleMode, seed: number, maxMonths: number, commandLimit: number,
  choose: (state: State) => Command, observe?: (result: Transition, command: Command) => void,
): AiGameReport {
  if (!Number.isSafeInteger(maxMonths) || maxMonths < 0) throw new RangeError('Invalid month limit');
  if (!Number.isSafeInteger(commandLimit) || commandLimit < 0) throw new RangeError('Invalid command limit');
  let state = createGame(ruleMode, seed);
  const entities = persistentCollections.map((key) => new Set(state[key].map(({ id }) => id)));
  const settlements = new Set<number>();
  const range = () => ({ min: Infinity, max: -Infinity });
  const report: AiGameReport = {
    ruleMode, seed, months: 0, ended: false, ending: null, commands: 0, maxCommandsPerMonth: 0,
    commandCounts: {}, resourceBounds: { food: range(), gold: range(), garrison: range() }, invariantErrors: 0,
  };
  const checkState = (current: State) => {
    const invariants = validateStateInvariants(current);
    if (!invariants.valid) throw new Error(`AI invariant failure at step ${current.step}: ${invariants.errors.join(', ')}`);
    for (const [index, key] of persistentCollections.entries()) {
      const ids = new Set(current[key].map(({ id }) => id));
      if (ids.size !== current[key].length || ids.size !== entities[index]!.size || [...ids].some((id) => !entities[index]!.has(id))) {
        throw new Error(`AI entity loss or duplication in ${key} at step ${current.step}`);
      }
    }
    for (const city of current.cities) {
      for (const key of ['food', 'gold', 'garrison'] as const) {
        const amount = city[key];
        if (!Number.isInteger(amount) || amount < 0 || amount > resourceCaps[key]) throw new Error(`AI resource out of bounds: ${key}`);
        const bounds = report.resourceBounds[key];
        bounds.min = Math.min(bounds.min, amount);
        bounds.max = Math.max(bounds.max, amount);
      }
      if (![city.farm, city.commerce].every((value) => Number.isInteger(value) && value >= 0 && value <= 100)) throw new Error('AI development out of bounds');
    }
    if (current.battle) {
      const { tiles, units } = current.battle;
      const positions = new Set(units.map(({ x, y }) => `${x},${y}`));
      if (positions.size !== units.length || units.some((unit) => !tiles.some((tile) => tile.x === unit.x && tile.y === unit.y))) {
        throw new Error('AI battle unit out of bounds or colliding');
      }
    }
  };
  checkState(state);
  let commandsThisMonth = 0;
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
    if (openings.length) {
      settlements.add(afterMonth);
      report.months += 1;
      commandsThisMonth = 0;
    }
    for (const item of result.eventLog) {
      if (item.type === 'event-unification-ending') report.ending = 'unification';
      if (item.type === 'event-defeat-ending') report.ending = 'defeat';
    }
    checkState(next);
    observe?.(result, command);
    state = next;
  }
  report.ended = state.ended;
  if (report.ended !== (report.ending !== null)) throw new Error('AI ending event does not match state');
  return report;
}
