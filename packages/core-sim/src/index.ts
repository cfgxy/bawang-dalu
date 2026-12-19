import { drawUint32, seedPrng } from './prng.js';
import type { Command, RuleMode, State, Transition, CommandPreview, SimEvent } from './types.js';
import { createSliceScenario } from './scenario.js';
import { dispatchStrategicCommand, illegal } from './strategic.js';
import { dispatchBattleCommand, previewBattleCommand, computeReachableTiles, settleBattle } from './battle.js';
import { previewStrategicCommand } from './strategic.js';

export * from './prng.js';
export * from './types.js';
export * from './m1Formulas.js';
export * from './scenario.js';
export * from './invariants.js';
export * from './strategic.js';
export * from './battle.js';
export * from './saveLoad.js';

export function createState(ruleMode: RuleMode, seed: number): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  return {
    version: 1,
    ruleMode,
    step: 0,
    prng: seedPrng(seed),
    year: 1,
    month: 0,
    phase: 'strategic',
    ended: false,
    activeFactionId: '',
    cities: [],
    factions: [],
    officers: [],
    equipment: [],
    tactics: [],
    edges: [],
    battle: null,
    events: [],
    lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null,
    awards: [],
  };
}

export function transition(state: State, command: Command): Transition {
  if (command?.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command?.type === 'sample') {
    const draw = drawUint32(state.prng); const next = JSON.parse(JSON.stringify(state)) as State;
    next.prng = draw.next; next.step += 1;
    const sampled: SimEvent = { type: 'sampled', step: next.step, value: draw.value };
    next.events.push(sampled); return { outcome: 'applied', state: next, eventLog: [sampled] };
  }
  return { outcome: 'invalid', state, eventLog: [] };
}

export function dispatchCommand(state: State, command: Command): Transition {
  if (command?.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (state.phase === 'battle' || command.type.startsWith('battle')) return dispatchBattleCommand(state, command);
  if (command.type === 'sample') return transition(state, command);
  return dispatchStrategicCommand(state, command);
}

export function previewCommand(state: State, command: Command): CommandPreview {
  if (state.phase === 'battle' || command.type.startsWith('battle')) {
    const result = previewBattleCommand(state, command);
    if (state.ruleMode === 'modernized' && command.type === 'battleAttack') return { ...result, damageBounds: { min: 1, max: 100 }, successProbability: 1 };
    return result;
  }
  const result = previewStrategicCommand(state, command);
  return state.ruleMode === 'modernized' ? { ...result, damageBounds: undefined, successProbability: undefined } : result;
}

function stableStateProjection(state: State) {
  const copy = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  delete copy.undoState;
  delete copy.events;
  return copy;
}
export function stateDigest(state: State): string {
  const core = [state.version, state.ruleMode, state.step, state.prng.algorithm, state.prng.seed, state.prng.state, state.prng.cursor];
  const gameplay = typeof (state as State).phase === 'string' && Array.isArray((state as State).cities) && (state as State).cities.length > 0 ? stableStateProjection(state) : null;
  const canonical = JSON.stringify([core, gameplay]);
  let digest = 0xcbf29ce484222325n;
  for (let index = 0; index < canonical.length; index += 1) digest = BigInt.asUintN(64, (digest ^ BigInt(canonical.charCodeAt(index))) * 0x100000001b3n);
  return digest.toString(16).padStart(16, '0');
}

export { computeReachableTiles, settleBattle };
