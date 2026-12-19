import { restorePrng } from './prng.js';
import { validateStateInvariants } from './invariants.js';
import { stateDigest } from './index.js';
import type { SaveEnvelope, State, SaveRejectedError } from './types.js';
import { SaveRejectedError as Rejection } from './types.js';

function clean(state: State): Omit<State, 'undoState'> { const copy = JSON.parse(JSON.stringify(state)) as State; copy.undoState = null; delete (copy as Partial<State>).undoState; return copy as Omit<State, 'undoState'>; }
export function serializeSave(state: State): string {
  if (state.phase === 'battle') throw new Rejection(`event-save-rejected restorePoint=${JSON.stringify(state.lastRestorePoint)}`, 'event-save-rejected');
  const envelope: SaveEnvelope = { saveVersion: 1, ruleMode: state.ruleMode, state: clean(state), prng: restorePrng(state.prng), stateDigest: stateDigest(state) };
  return JSON.stringify(envelope);
}
export function trySerializeSave(state: State) { try { return { ok: true as const, save: serializeSave(state) }; } catch (error) { if (error instanceof Rejection) return { ok: false as const, error }; throw error; } }
export function deserializeSave(payload: string): SaveEnvelope {
  let value: unknown; try { value = JSON.parse(payload); } catch { throw new Rejection('malformed JSON', 'event-load-rejected'); }
  if (!value || typeof value !== 'object') throw new Rejection('malformed save', 'event-load-rejected');
  const envelope = value as Partial<SaveEnvelope>;
  if (envelope.saveVersion !== 1 || (envelope.ruleMode !== 'classic' && envelope.ruleMode !== 'modernized') || !envelope.state || !envelope.prng || typeof envelope.stateDigest !== 'string') throw new Rejection('unsupported or malformed save', 'event-load-rejected');
  try { restorePrng(envelope.prng); } catch { throw new Rejection('PRNG mismatch', 'event-load-rejected'); }
  const state = envelope.state as State; const digest = stateDigest({ ...state, undoState: null, prng: envelope.prng });
  if (digest !== envelope.stateDigest) throw new Rejection('digest mismatch', 'event-load-rejected');
  const result = validateStateInvariants({ ...state, undoState: null, prng: envelope.prng }); if (!result.valid) throw new Rejection(`invariant failure: ${result.errors.join(',')}`, 'event-load-rejected');
  return envelope as SaveEnvelope;
}
export function loadSave(payload: string): State { const envelope = deserializeSave(payload); return { ...(envelope.state as State), prng: restorePrng(envelope.prng), undoState: null }; }
export { SaveRejectedError } from './types.js';
