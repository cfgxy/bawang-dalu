import {
  createGame, dispatchCommand, loadSave, previewCommand, SaveRejectedError,
  stateDigest, stepAiOnce, trySerializeSave,
} from '@bawang-dalu/core-sim';
import type { Command, CommandPreview, GameOptions, RestorePoint, RuleMode, SimEvent, State, Transition } from '@bawang-dalu/core-sim';

export const SAVE_SLOT = 'bawang-dalu:save';
export const AUTO_SAVE_SLOTS = ['bawang-dalu:autosave:slot-1', 'bawang-dalu:autosave:slot-2', 'bawang-dalu:autosave:slot-3'] as const;
export const AUTO_SAVE_CURSOR_KEY = 'bawang-dalu:autosave:cursor';
export const MANUAL_AI_KEY = 'bawang-dalu:manual-ai';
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
  readonly autosaveWarning?: boolean;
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
  if (state.phase === 'prebattle' && state.prebattle) return state.prebattle.controllingFactionId;
  return state.battle?.activeFactionId ?? state.activeFactionId;
}

export function battleIdentity(state: State | undefined): string | null {
  const battle = state?.phase === 'battle' ? state.battle : null;
  if (!battle) return null;
  return JSON.stringify({
    id: battle.id,
    targetCityId: battle.targetCityId,
    attackerFactionId: battle.attackerFactionId,
    defenderFactionId: battle.defenderFactionId,
    units: battle.units.map(({ id, initialTroops, factionId, officerId }) => [id, initialTroops, factionId, officerId]),
  });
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

export function startSession(ruleMode: RuleMode, seed: number, options?: GameOptions, storage?: StorageAdapter): Session {
  const session = fromState(createGame(ruleMode, seed, options));
  return storage ? withAutoSave(session, storage) : session;
}

function commandLock(session: Session, command: Command): string | undefined {
  if (session.ending) return 'game ended';
  if (session.state.battle?.pendingDuel && command.type !== 'battleRespondDuel') return 'pending duel';
  if (session.state.battle?.activeDuel?.status === 'active' && command.type !== 'duelAction') return 'active duel';
  return undefined;
}

export function previewSessionCommand(session: Session, command: Command): CommandPreview {
  const reason = commandLock(session, command);
  return reason ? { valid: false, reason } : previewCommand(session.state, command);
}

function appendTransition(session: Session, command: Command, result: Pick<Transition, 'state' | 'eventLog'>, storage?: StorageAdapter): Session {
  const next: Session = {
    ...session,
    state: result.state,
    commands: [...session.commands, command],
    eventLog: [...session.eventLog, ...result.eventLog],
    ending: session.ending ?? endingFrom(result.state),
  };
  return storage && result.eventLog.some(({ type }) => type === 'event-month-open') ? withAutoSave(next, storage) : next;
}

export function runCommand(session: Session, command: Command, storage?: StorageAdapter): Session {
  if (commandLock(session, command)) return session;
  return appendTransition(session, command, dispatchCommand(session.state, command), storage);
}

export function replayCommandLog(ruleMode: RuleMode, seed: number, commands: readonly Command[], options?: GameOptions) {
  const session = commands.reduce((current, command) => runCommand(current, command), startSession(ruleMode, seed, options));
  return { state: session.state, digest: stateDigest(session.state), eventLog: session.eventLog };
}

export function isPlayerBattle(state: State): boolean {
  const player = state.factions.find(({ player }) => player);
  return Boolean(player && state.battle && (state.battle.attackerFactionId === player.id || state.battle.defenderFactionId === player.id));
}

function backgroundBattle(state: State): boolean {
  if (state.phase === 'prebattle') return state.prebattle?.controllingFactionId !== state.factions.find(({ player }) => player)?.id;
  return state.battle !== null && !isPlayerBattle(state);
}

export function canRunAi(session: Session): boolean {
  const playerId = session.state.factions.find(({ player }) => player)?.id;
  if (session.state.phase === 'prebattle' && session.state.prebattle?.controllingFactionId === playerId) return false;
  const playerBattle = isPlayerBattle(session.state);
  const playerDuelLocked = playerBattle && (Boolean(session.state.battle?.pendingDuel) || session.state.battle?.activeDuel?.status === 'active');
  return !session.ending && !playerDuelLocked && (backgroundBattle(session.state) || (!session.state.battle?.pendingDuel &&
    session.state.factions.some((faction) => faction.id === activeFactionId(session.state) && !faction.player)));
}

function runAiScope(session: Session, scope: 'step' | 'turn' | 'all', storage?: StorageAdapter): Session {
  let next = session;
  while (canRunAi(next)) {
    const hiddenBefore = backgroundBattle(next.state);
    const result = stepAiOnce(next.state);
    next = appendTransition(next, result.command, result, storage);
    if (result.outcome !== 'applied') break;
    if (backgroundBattle(next.state)) continue;
    if (scope === 'step' || (scope === 'turn' && (hiddenBefore || result.command.type === 'endFactionTurn' ||
      result.command.type === 'battleEndTurn' || next.state.phase !== session.state.phase))) break;
  }
  return next;
}

export function runAi(session: Session, scope: 'step' | 'turn', storage?: StorageAdapter): Session {
  return runAiScope(session, scope, storage);
}

export function runAiUntilPlayer(session: Session, storage?: StorageAdapter): Session {
  return runAiScope(session, 'all', storage);
}

export type AiHealSummary = { officerName: string; recovered: number; healingItems: number; maxHealingItems: number; tactic: boolean };

function extractAiHealEntries(events: readonly SimEvent[], state: State): AiHealSummary[] {
  const playerId = state.factions.find(({ player }) => player)?.id;
  const result: AiHealSummary[] = [];
  for (const entry of events) {
    const recovered = typeof entry.recovered === 'number' && Number.isFinite(entry.recovered) ? entry.recovered : 0;
    const item = entry.type === 'event-item-use' && recovered > 0;
    const tactic = entry.type === 'event-tactic-resolve' && entry.tacticId === 'tactic-heal' && recovered > 0;
    if (!item && !tactic) continue;
    const unitId = typeof entry.unitId === 'string' ? entry.unitId : typeof entry.targetUnitId === 'string' ? entry.targetUnitId : undefined;
    const unit = unitId ? state.battle?.units.find((candidate) => candidate.id === unitId) : undefined;
    if (!unit || unit.factionId === playerId) continue;
    const officer = unit.officerId ? state.officers.find((candidate) => candidate.id === unit.officerId) : undefined;
    result.push({
      officerName: officer?.name ?? '敌军将领', recovered,
      healingItems: typeof entry.healingItems === 'number' ? entry.healingItems : unit.healingItems ?? 0,
      maxHealingItems: typeof entry.maxHealingItems === 'number' ? entry.maxHealingItems : unit.maxHealingItems ?? 2,
      tactic,
    });
  }
  return result;
}

export function resolveNextAiHealSummary(
  current: readonly AiHealSummary[], previousState: State | undefined, nextState: State,
  events: readonly SimEvent[], options?: { enemyTurnResolved?: boolean },
): AiHealSummary[] {
  if (!nextState.battle || nextState.phase !== 'battle') return [];
  const heals = extractAiHealEntries(events, nextState);
  if (battleIdentity(previousState) !== battleIdentity(nextState)) return heals;
  if (heals.length > 0) return heals;
  if (options?.enemyTurnResolved || previousState?.battle?.round !== nextState.battle.round
    || (previousState?.battle?.activeFactionId !== nextState.battle.activeFactionId
      && nextState.battle.activeFactionId === nextState.factions.find(({ player }) => player)?.id)) return [];
  return [...current];
}

export function runAiUntilPlayerWithSummary(session: Session, storage?: StorageAdapter): { session: Session; heals: AiHealSummary[] } {
  let next = session;
  const heals: AiHealSummary[] = [];
  while (canRunAi(next)) {
    const result = stepAiOnce(next.state);
    next = appendTransition(next, result.command, result, storage);
    const command = result.command;
    for (const entry of result.eventLog) {
      const recovered = typeof entry.recovered === 'number' ? entry.recovered : 0;
      const item = entry.type === 'event-item-use' && recovered > 0;
      const tactic = entry.type === 'event-tactic-resolve' && command.type === 'battleUseTactic' && command.tacticId === 'tactic-heal' && recovered > 0;
      if (!item && !tactic) continue;
      const unitId = command.type === 'battleUseItem' ? command.unitId : command.type === 'battleUseTactic' ? command.targetUnitId : undefined;
      const unit = unitId ? next.state.battle?.units.find((candidate) => candidate.id === unitId) : undefined;
      const officer = unit?.officerId ? next.state.officers.find((candidate) => candidate.id === unit.officerId) : undefined;
      heals.push({ officerName: officer?.name ?? '敌军将领', recovered, healingItems: typeof entry.healingItems === 'number' ? entry.healingItems : unit?.healingItems ?? 0, maxHealingItems: typeof entry.maxHealingItems === 'number' ? entry.maxHealingItems : unit?.maxHealingItems ?? 2, tactic });
    }
    if (result.outcome !== 'applied') break;
    if (backgroundBattle(next.state)) continue;
  }
  return { session: next, heals };
}

export const runAiAll = runAiUntilPlayer;

function storageLocked(session: Session | null): boolean {
  return Boolean(session?.ending || session?.state.battle?.pendingDuel || session?.state.battle?.activeDuel?.status === 'active');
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

function readSlot(session: Session | null, storage: StorageAdapter, key: string): LoadResult {
  if (storageLocked(session)) return loadFailure(session, 'locked');
  let payload: string | null;
  try { payload = storage.getItem(key); }
  catch { return loadFailure(session, 'storage-read'); }
  return payload === null ? loadFailure(session, 'empty') : importSession(session, payload);
}

export function loadSession(session: Session | null, storage: StorageAdapter): LoadResult {
  return readSlot(session, storage, SAVE_SLOT);
}

export function recordAutoSave(session: Session, storage: StorageAdapter):
  { ok: true; index: number } | { ok: false; issue: 'locked' | 'restore-point' | 'storage-write' } {
  if (storageLocked(session)) return { ok: false, issue: 'locked' };
  const result = trySerializeSave(session.state);
  if (!result.ok) return { ok: false, issue: 'restore-point' };
  try {
    const cursor = storage.getItem(AUTO_SAVE_CURSOR_KEY);
    const index = cursor === '1' ? 1 : cursor === '2' ? 2 : 0;
    storage.setItem(AUTO_SAVE_SLOTS[index], result.save);
    storage.setItem(AUTO_SAVE_CURSOR_KEY, String((index + 1) % AUTO_SAVE_SLOTS.length));
    return { ok: true, index };
  } catch { return { ok: false, issue: 'storage-write' }; }
}

function withAutoSave(session: Session, storage: StorageAdapter): Session {
  return { ...session, autosaveWarning: !recordAutoSave(session, storage).ok };
}

export function loadAutoSave(session: Session | null, index: number, storage: StorageAdapter): LoadResult {
  const key = AUTO_SAVE_SLOTS[index];
  return key ? readSlot(session, storage, key) : loadFailure(session, storageLocked(session) ? 'locked' : 'empty');
}

export function listAutoSaves(storage: StorageAdapter) {
  return AUTO_SAVE_SLOTS.map((_, index) => {
    const slot = loadAutoSave(null, index, storage);
    if (!slot.ok) return { index, available: false as const, issue: slot.issue };
    const { state } = slot.session;
    return { index, available: true as const, scenarioId: state.scenarioId, mode: state.ruleMode,
      factionName: state.factions.find(({ player }) => player)?.name ?? '玩家',
      year: state.year, month: state.month, step: state.step, digest: stateDigest(state) };
  });
}
