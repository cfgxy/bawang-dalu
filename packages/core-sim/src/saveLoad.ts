import { restorePrng } from './prng.js';
import { officerCarryCap } from './nationalEconomy.js';
import { validateStateInvariants } from './invariants.js';
import { stateDigest } from './index.js';
import type { SaveEnvelope, State } from './types.js';
import { SaveRejectedError as Rejection } from './types.js';

function clean(state: State): Omit<State, 'undoState'> { const copy = JSON.parse(JSON.stringify(state)) as State; copy.undoState = null; delete (copy as Partial<State>).undoState; return copy as Omit<State, 'undoState'>; }
export function serializeSave(state: State): string {
  const v3 = state.ruleset === 'v3-p1' || state.ruleset === 'v3-p2' || state.battle?.ruleset === 'v3-p1' || state.battle?.ruleset === 'v3-p2';
  if (state.phase === 'battle' && !v3) throw new Rejection(`event-save-rejected restorePoint=${JSON.stringify(state.lastRestorePoint)}`, 'event-save-rejected');
  if (!validateStateInvariants(state).valid) throw new Rejection('invariant failure', 'event-save-rejected');
  let prng: State['prng'];
  try { prng = restorePrng(state.prng); } catch { throw new Rejection('PRNG mismatch', 'event-save-rejected'); }
  const version = v3 ? 3 : state.scenarioId === 'national-campaign' && state.economyModel === 'seasonal-v2' ? 2 : 1;
  const envelope: SaveEnvelope = { saveVersion: version, ruleMode: state.ruleMode, state: clean(state), prng, stateDigest: stateDigest(state), ...(version === 2 ? { economyModel: 'seasonal-v2' as const, contentRevision: 'v2.0-b' as const } : {}) };
  return JSON.stringify(envelope);
}
export function trySerializeSave(state: State) { try { return { ok: true as const, save: serializeSave(state) }; } catch (error) { if (error instanceof Rejection) return { ok: false as const, error }; throw error; } }

function normalizeLegacyV3Battle(state: State): void {
  if (!state.battle || state.scenarioId !== 'national-campaign'
    || state.battle.ruleset !== 'v3-p1' && state.battle.ruleset !== 'v3-p2') return;
  state.battle.attackerStarveRounds ??= 0;
  state.battle.defenderStarveRounds ??= 0;
  if (state.battle.defenderSupply !== undefined) {
    state.battle.defenderFoodConsumed ??= 0;
    state.battle.defenderSupplyInitial ??= state.battle.defenderSupply + state.battle.defenderFoodConsumed;
  }
  for (const unit of state.battle.units) {
    unit.eliminated ??= false;
    unit.maxTroops ??= unit.initialTroops ?? unit.troops;
    const officer = unit.officerId ? state.officers.find((item) => item.id === unit.officerId) : undefined;
    const troopType = officer?.troopType ?? 'guard';
    unit.maxDurability ??= (troopType === 'archer' ? 6 : 8)
      + (officer?.equipmentIds.some((id) => state.equipment.find((item) => item.id === id)?.category === 'weapon') ? 3 : 0);
    unit.weaponDurability ??= unit.maxDurability;
    unit.maxHealingItems ??= 2;
    unit.healingItems ??= unit.maxHealingItems;
  }
}

export function deserializeSave(payload: string): SaveEnvelope {
  let value: unknown; try { value = JSON.parse(payload); } catch { throw new Rejection('malformed JSON', 'event-load-rejected'); }
  if (!value || typeof value !== 'object') throw new Rejection('malformed save', 'event-load-rejected');
  const envelope = value as Partial<SaveEnvelope>;
  if ((envelope.saveVersion !== 1 && envelope.saveVersion !== 2 && envelope.saveVersion !== 3) || (envelope.ruleMode !== 'classic' && envelope.ruleMode !== 'modernized') || !envelope.state || !envelope.prng || typeof envelope.stateDigest !== 'string') throw new Rejection('unsupported or malformed save', 'event-load-rejected');
  const state = envelope.state as State;
  if (envelope.saveVersion === 2 && (state.scenarioId !== 'national-campaign' || state.economyModel !== 'seasonal-v2')) throw new Rejection('unsupported save version for scenario', 'event-load-rejected');
  if (envelope.saveVersion === 3 && state.ruleset !== 'v3-p1' && state.ruleset !== 'v3-p2') throw new Rejection('unsupported save version for ruleset', 'event-load-rejected');
  if (state.version !== 1 || state.ruleMode !== envelope.ruleMode || state.phase === 'battle' && envelope.saveVersion !== 3 || Object.hasOwn(state, 'undoState')) throw new Rejection('unsupported or malformed save', 'event-load-rejected');
  if (!Array.isArray(state.events) || state.events.some((entry) => !entry || typeof entry.type !== 'string' || !Number.isSafeInteger(entry.step))
    || !Array.isArray(state.awards) || !state.lastRestorePoint) throw new Rejection('malformed state', 'event-load-rejected');
  try {
    const outer = restorePrng(envelope.prng), inner = restorePrng(state.prng);
    if (outer.seed !== inner.seed || outer.cursor !== inner.cursor) throw new TypeError();
  } catch { throw new Rejection('PRNG mismatch', 'event-load-rejected'); }
  if (stateDigest(state) !== envelope.stateDigest) throw new Rejection('digest mismatch', 'event-load-rejected');
  // Apply defaults only after checking the serialized digest, before strict invariants inspect old v3 battles.
  normalizeLegacyV3Battle(state);
  if (envelope.saveVersion === 1 && state.scenarioId === 'national-campaign') {
    const warnings: string[] = ['v1 national save migrated to seasonal-v2'];
    state.economyModel = 'seasonal-v2'; state.contentRevision = 'v2.0-b';
    for (const city of state.cities) { city.order ??= 50; city.cityMultiplier ??= city.rank === 'capital' ? 1.15 : city.rank === 'commandery' ? 1 : .9; city.starving ??= false; city.cooldownMonths ??= 0; }
    for (const officer of state.officers) { officer.morale ??= 80; officer.compatibility ??= 50; officer.nativePlace ??= '中原'; officer.sourceRef ??= '《三国志·本传》'; officer.discovered ??= officer.status !== 'inactive'; officer.discoveryCityId ??= officer.cityId; officer.availableFromYear ??= 200; officer.shakenMonths ??= 0; officer.troopLimit = Math.max(officer.troopLimit, officerCarryCap(officer)); }
    for (const item of state.equipment) { const holder = item.holderOfficerId ? state.officers.find((officer) => officer.id === item.holderOfficerId) : undefined; item.ownerType = holder ? 'officer' : 'lost'; item.ownerFactionId = holder?.factionId ?? null; item.ownerCityId = holder?.cityId ?? null; item.discoveryCityId ??= state.cities[0]?.id ?? 'city-001'; }
    state.events = [...state.events, { type: 'event-save-migrated', step: state.step + 1, fromVersion: 1, toVersion: 2, warnings }];
    stateDigest(state);
  }
  let result;
  try { result = validateStateInvariants(state); } catch { throw new Rejection('malformed state', 'event-load-rejected'); }
  if (!result.valid) throw new Rejection(`invariant failure: ${result.errors.join(',')}`, 'event-load-rejected');
  return envelope as SaveEnvelope;
}
export function loadSave(payload: string): State {
  const envelope = deserializeSave(payload); const state = { ...(envelope.state as State), prng: restorePrng(envelope.prng), undoState: null };
  if (envelope.saveVersion < 3 && !state.ruleset) Object.defineProperty(state, 'ruleset', { value: 'v2', writable: true, configurable: true, enumerable: false });
  if (state.battle && envelope.saveVersion < 3 && !state.battle.ruleset) Object.defineProperty(state.battle, 'ruleset', { value: 'v2', writable: true, configurable: true, enumerable: false });
  return state;
}
export function upgradeV2SaveToV3(rawOrEnvelope: string | SaveEnvelope): string {
  let raw: string;
  try { raw = typeof rawOrEnvelope === 'string' ? rawOrEnvelope : JSON.stringify(rawOrEnvelope); }
  catch { throw new Rejection('malformed save', 'event-load-rejected'); }
  const envelope = deserializeSave(raw);
  const state = envelope.state as State;
  if (envelope.saveVersion !== 2 || state.phase !== 'strategic' || state.battle !== null || state.lastRestorePoint.kind !== 'month-start') {
    throw new Rejection('v2 upgrade requires a month-start strategic save without battle or pending commands', 'event-load-rejected');
  }
  const upgraded: State = { ...state, ruleset: 'v3-p1', battle: null, undoState: null };
  const result: SaveEnvelope = { saveVersion: 3, ruleMode: upgraded.ruleMode, state: clean(upgraded), prng: restorePrng(envelope.prng), stateDigest: stateDigest(upgraded), economyModel: 'seasonal-v2', contentRevision: 'v2.0-b' };
  return JSON.stringify(result);
}
export { serializeSave as saveGame, loadSave as loadGame };
export { SaveRejectedError } from './types.js';
