import { drawUint32, seedPrng } from './prng.js';
import type { Command, RuleMode, State, Transition, CommandPreview, SimEvent } from './types.js';
import { cloneState, dispatchStrategicCommand, previewStrategicCommand } from './strategic.js';
import { dispatchBattleCommand, previewBattleCommand, computeReachableTiles, settleBattle } from './battle.js';
import { normalizeUnitCasualties } from './casualtyLedger.js';

export * from './prng.js';
export * from './types.js';
export * from './m1Formulas.js';
export * from './nationalEconomy.js';
export * from './scenario.js';
export { createNationalGame, SCENARIO_START_YEAR } from './nationalScenario.js';
export { officerBirthYears } from './historicalOfficers.js';
export * from './invariants.js';
export * from './strategic.js';
export * from './battle.js';
export * from './casualtyLedger.js';
export * from './battleMaps.js';
export * from './v3Fire.js';
export * from './v3TacticForecast.js';
export * from './v3Traits.js';
export * from './v3CustomFaction.js';
export * from './v3Codex.js';
export * from './v3Formations.js';
export * from './v3Rules.js';
export * from './v3Previews.js';
export * from './duel.js';
export * from './saveLoad.js';
export { chooseStrategicAiCommand, chooseBattleAiCommand, stepAiOnce, runAiGame } from './ai.js';
export { chooseNationalCommand, evaluateCityDefensePower } from './nationalAi.js';
export { monthlyCityConsumption, rollOverMonth } from './factions.js';
export type { AiGameReport } from './ai.js';
export { runGame } from './gameRunner.js';
export * from './soak.js';

export function createState(ruleMode: RuleMode, seed: number): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  return {
    version: 1,
    ruleMode,
    scenarioId: 'national-campaign',
    aiDifficulty: 'standard',
    diplomacy: [],
    undoAudit: [],
    step: 0,
    prng: seedPrng(seed),
    year: 1,
    month: 0,
    phase: 'strategic',
    prebattle: null,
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
    gameRules: { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' },
  };
}

export function transition(state: State, command: Command): Transition {
  if (command?.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command?.type === 'sample') {
    const draw = drawUint32(state.prng); const next = cloneState({ ...state, undoState: null });
    next.prng = draw.next; next.step += 1; next.undoState = null;
    const sampled: SimEvent = { type: 'sampled', step: next.step, value: draw.value };
    next.events.push(sampled); return { outcome: 'applied', state: next, eventLog: [sampled] };
  }
  return { outcome: 'invalid', state, eventLog: [] };
}

export function dispatchCommand(state: State, command: Command): Transition {
  if (command?.type === 'cancel') return { outcome: 'cancelled', state, eventLog: [] };
  if (command.type === 'undoLastCommand') return dispatchStrategicCommand(state, command);
  let dispatchState = state;
  if (state.battle && state.battle.units.some((unit) => Number.isNaN(unit.troops) || Number.isNaN(unit.maxTroops)
    || Number.isNaN(unit.woundedTroops) || Number.isNaN(unit.killedTroops))) {
    dispatchState = cloneState(state);
    for (const unit of dispatchState.battle?.units ?? []) {
      const normalized = normalizeUnitCasualties(unit);
      unit.troops = normalized.troops;
      unit.maxTroops = normalized.maxTroops;
      unit.woundedTroops = normalized.woundedTroops;
      unit.killedTroops = normalized.killedTroops;
    }
  }
  const result = dispatchState.phase === 'battle' || command.type.startsWith('battle') ? dispatchBattleCommand(dispatchState, command)
    : command.type === 'sample' ? transition(dispatchState, command) : dispatchStrategicCommand(dispatchState, command);
  return result;
}

export function previewCommand(state: State, command: Command): CommandPreview {
  if (command.type === 'undoLastCommand') return previewStrategicCommand(state, command);
  if (state.phase === 'battle' || command.type.startsWith('battle')) return previewBattleCommand(state, command);
  return previewStrategicCommand(state, command);
}

function stableStateProjection(state: State) {
  const { undoState: _undoState, events: _events, ...projection } = state;
  return projection;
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

export * from './v3Economy.js';

export * from './v3AiPersonality.js';
