import { drawUint32, seedPrng } from './prng.js';
import type { PrngSnapshot } from './prng.js';

export { drawUint32, exportPrng, restorePrng, seedPrng } from './prng.js';
export type { PrngSnapshot } from './prng.js';

export type RuleMode = 'classic' | 'modernized';

export interface State {
  readonly version: 1;
  readonly ruleMode: RuleMode;
  readonly step: number;
  readonly prng: PrngSnapshot;
}

// Synthetic plumbing commands only; they do not represent game rules.
export type Command = { readonly type: 'sample' | 'cancel' };
export type EventLog = readonly Readonly<{ type: 'sampled'; step: number; value: number }>[];

export interface Transition {
  readonly outcome: 'applied' | 'invalid' | 'cancelled';
  readonly state: State;
  readonly eventLog: EventLog;
}

export function createState(ruleMode: RuleMode, seed: number): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  return Object.freeze({ version: 1, ruleMode, step: 0, prng: seedPrng(seed) });
}

export function transition(state: State, command: Command): Transition {
  switch (command?.type) {
    case 'cancel':
      return { outcome: 'cancelled', state, eventLog: [] };
    case 'sample': {
      const { value, next } = drawUint32(state.prng);
      const step = state.step + 1;
      const updated = Object.freeze({ version: state.version, ruleMode: state.ruleMode, step, prng: next });
      return { outcome: 'applied', state: updated, eventLog: [{ type: 'sampled', step, value }] };
    }
    default:
      return { outcome: 'invalid', state, eventLog: [] };
  }
}

export function stateDigest(state: State): string {
  const { version, ruleMode, step, prng: { algorithm, seed, state: word, cursor } } = state;
  // Fixed projection: no time, presentation data, or runtime object key order.
  const canonical = JSON.stringify([version, ruleMode, step, algorithm, seed, word, cursor]);
  // FNV-1a 64 over ASCII: a replay fingerprint, not a cryptographic integrity check.
  let digest = 0xcbf29ce484222325n;
  for (let i = 0; i < canonical.length; i += 1) {
    digest = BigInt.asUintN(64, (digest ^ BigInt(canonical.charCodeAt(i))) * 0x100000001b3n);
  }
  return digest.toString(16).padStart(16, '0');
}
