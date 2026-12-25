import { historicalRosterV2 } from './historicalOfficers.js';
import type { TroopType } from './types.js';

export type TraitId = 'order' | 'statecraft' | 'foresight' | 'tiger-guard' | 'stratagem' | 'hold-city' | 'popular-will' | 'river-lord' | 'red-flame' | 'strong-bow' | 'pacify' | 'awe' | 'rear-guard' | 'protect-army' | 'observe-sky' | 'rejuvenate' | 'breakthrough' | 'steadfast' | 'precision' | 'tidewise';

const dedicated: Record<string, TraitId> = {
  'officer-001': 'order', 'officer-003': 'statecraft', 'officer-004': 'foresight',
  'officer-006': 'tiger-guard', 'officer-009': 'stratagem', 'officer-010': 'hold-city',
  'officer-011': 'popular-will', 'officer-021': 'river-lord', 'officer-022': 'red-flame',
  'officer-035': 'strong-bow', 'officer-051': 'pacify', 'officer-052': 'awe',
  'officer-053': 'rear-guard', 'officer-054': 'protect-army', 'officer-061': 'observe-sky',
  'officer-096': 'rejuvenate',
};
const common: Record<TroopType, TraitId> = { mobile: 'breakthrough', guard: 'steadfast', archer: 'precision', naval: 'tidewise' };
export const officerTraitIds: Readonly<Record<string, TraitId>> = Object.freeze(Object.fromEntries(
  historicalRosterV2.map((officer) => [officer.id, dedicated[officer.id] ?? common[officer.troopType]]),
) as Record<string, TraitId>);

export function traitIdForOfficer(officerId: string, baseTroopType?: TroopType): TraitId | undefined {
  if (officerTraitIds[officerId]) return officerTraitIds[officerId];
  if (!officerId.startsWith('custom-')) return undefined;
  return baseTroopType ? common[baseTroopType] : common.guard;
}

export function hasTriggeredTrait(triggers: Record<string, string[]> | undefined, officerId: string, traitId: TraitId): boolean {
  return Boolean(triggers?.[officerId]?.includes(traitId));
}

export function markTraitTriggered(triggers: Record<string, string[]> | undefined, officerId: string, traitId: TraitId): Record<string, string[]> {
  const next = { ...(triggers ?? {}) };
  next[officerId] = [...new Set([...(next[officerId] ?? []), traitId])];
  return next;
}
