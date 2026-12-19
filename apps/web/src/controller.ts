import {
  createGame, dispatchCommand, loadSave, previewCommand, SaveRejectedError,
  stateDigest, stepAiOnce, trySerializeSave,
} from '@bawang-dalu/core-sim';
import type { Command, CommandPreview, RestorePoint, RuleMode, SimEvent, State, Transition } from '@bawang-dalu/core-sim';

export const SAVE_SLOT = 'bawang-dalu:five-city:save';
export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type Ending = 'unification' | 'defeat';
export interface Session {
  readonly state: State;
  readonly commands: readonly Command[];
  readonly eventLog: readonly SimEvent[];
  readonly ending: Ending | null;
}

type SaveIssue = 'not-started' | 'locked' | 'restore-point' | 'storage-write';
type LoadIssue = 'locked' | 'empty' | 'storage-read' | 'malformed' | 'unsupported' | 'prng' | 'digest' | 'invariant';
export type SaveResult =
  | { ok: true; session: Session; payload: string }
  | { ok: false; session: Session | null; issue: SaveIssue; lastRestorePoint?: RestorePoint };
export type LoadResult =
  | { ok: true; session: Session }
  | { ok: false; session: Session | null; issue: LoadIssue };

export function activeFactionId(state: State): string {
  return state.battle?.activeFactionId ?? state.activeFactionId;
}

function endingFrom(state: State): Ending | null {
  if (!state.ended) return null;
  const ending = state.events.find((entry) => entry.type === 'event-unification-ending' || entry.type === 'event-defeat-ending');
  if (ending) return ending.type === 'event-defeat-ending' ? 'defeat' : 'unification';
  // An imported ended state can lack history. Read the engine's elimination flag.
  return state.factions.find((faction) => faction.player)?.ended ? 'defeat' : 'unification';
}

function fromState(state: State): Session {
  return { state, commands: [], eventLog: state.events.slice(), ending: endingFrom(state) };
}

export function startSession(ruleMode: RuleMode, seed: number): Session {
  return fromState(createGame(ruleMode, seed));
}

function commandLock(session: Session, command: Command): string | undefined {
  if (session.ending) return 'game ended';
  if (session.state.battle?.pendingDuel && command.type !== 'battleRespondDuel') return 'pending duel';
  return undefined;
}

export function previewSessionCommand(session: Session, command: Command): CommandPreview {
  const reason = commandLock(session, command);
  return reason ? { valid: false, reason } : previewCommand(session.state, command);
}

function appendTransition(session: Session, command: Command, result: Pick<Transition, 'state' | 'eventLog'>): Session {
  return {
    state: result.state,
    commands: [...session.commands, command],
    eventLog: [...session.eventLog, ...result.eventLog],
    ending: session.ending ?? endingFrom(result.state),
  };
}

export function runCommand(session: Session, command: Command): Session {
  if (commandLock(session, command)) return session;
  return appendTransition(session, command, dispatchCommand(session.state, command));
}

export function replayCommandLog(ruleMode: RuleMode, seed: number, commands: readonly Command[]) {
  const session = commands.reduce(runCommand, startSession(ruleMode, seed));
  return { state: session.state, digest: stateDigest(session.state), eventLog: session.eventLog };
}

export function canRunAi(session: Session): boolean {
  return !session.ending && !session.state.battle?.pendingDuel &&
    session.state.factions.some((faction) => faction.id === activeFactionId(session.state) && !faction.player);
}

export function runAi(session: Session, scope: 'step' | 'turn'): Session {
  if (!canRunAi(session)) return session;
  let next = session;
  do {
    const result = stepAiOnce(next.state);
    next = appendTransition(next, result.command, result);
    if (scope === 'step' || result.outcome !== 'applied' || result.command.type === 'endFactionTurn' ||
        result.command.type === 'battleEndTurn' || next.state.phase !== session.state.phase) break;
  } while (canRunAi(next));
  return next;
}

function storageLocked(session: Session | null): boolean {
  return Boolean(session?.ending || session?.state.battle?.pendingDuel);
}

function saveFailure(session: Session | null, issue: SaveIssue, lastRestorePoint?: RestorePoint): SaveResult {
  const entry = { type: 'event-save-rejected', step: session?.state.step ?? 0, issue, lastRestorePoint };
  return {
    ok: false, session: session ? { ...session, eventLog: [...session.eventLog, entry] } : null, issue,
    ...(lastRestorePoint ? { lastRestorePoint } : {}),
  };
}

export function saveSession(session: Session | null, storage?: StorageAdapter): SaveResult {
  if (!session) return saveFailure(null, 'not-started');
  if (storageLocked(session)) return saveFailure(session, 'locked');
  const result = trySerializeSave(session.state);
  if (!result.ok) return saveFailure(session, 'restore-point', session.state.lastRestorePoint);
  try { storage?.setItem(SAVE_SLOT, result.save); }
  catch { return saveFailure(session, 'storage-write'); }
  const entry = { type: 'event-save-accepted', step: session.state.step, exported: !storage };
  return { ok: true, session: { ...session, eventLog: [...session.eventLog, entry] }, payload: result.save };
}

function loadFailure(session: Session | null, issue: LoadIssue): LoadResult {
  const entry = { type: 'event-load-rejected', step: session?.state.step ?? 0, issue };
  return { ok: false, session: session ? { ...session, eventLog: [...session.eventLog, entry] } : null, issue };
}

function classifyLoadError(error: unknown): LoadIssue {
  // The engine handles version, digest, PRNG and invariants. A malformed shape
  // can also throw before engine validation returns a typed rejection.
  if (!(error instanceof SaveRejectedError)) return 'malformed';
  if (error.message.startsWith('unsupported')) return 'unsupported';
  if (error.message.startsWith('PRNG')) return 'prng';
  if (error.message.startsWith('digest')) return 'digest';
  if (error.message.startsWith('invariant')) return 'invariant';
  return 'malformed';
}

export function importSession(session: Session | null, payload: string): LoadResult {
  if (storageLocked(session)) return loadFailure(session, 'locked');
  if (!payload.trim()) return loadFailure(session, 'empty');
  try {
    const state = loadSave(payload);
    // History is a presentation input excluded from the engine's state digest.
    if (!Array.isArray(state.events) || state.events.some((entry) =>
      !entry || typeof entry.type !== 'string' || !Number.isSafeInteger(entry.step))) return loadFailure(session, 'malformed');
    return { ok: true, session: fromState(state) };
  } catch (error) { return loadFailure(session, classifyLoadError(error)); }
}

export function loadSession(session: Session | null, storage: StorageAdapter): LoadResult {
  if (storageLocked(session)) return loadFailure(session, 'locked');
  let payload: string | null;
  try { payload = storage.getItem(SAVE_SLOT); }
  catch { return loadFailure(session, 'storage-read'); }
  return payload === null ? loadFailure(session, 'empty') : importSession(session, payload);
}
