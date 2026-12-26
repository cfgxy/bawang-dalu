import { historicalRosterV2 } from './historicalOfficers.js';
import { traitIdForOfficer } from './v3Traits.js';
import type { State, TroopType, Officer } from './types.js';

type AttributeKey = 'martial' | 'intellect' | 'command' | 'defense' | 'politics' | 'charisma';
export interface OfficerCodexOptions {
  mode: 'archive' | 'ingame'; state?: State; viewerFactionId?: string; query?: string; initialFactionId?: string;
  status?: 'all' | 'stationed' | 'inactive'; availableFromYear?: number | { min?: number; max?: number };
  attributeRange?: { key: AttributeKey; min?: number; max?: number }; troopType?: TroopType; tacticId?: string; traitId?: string;
  sortBy?: 'id' | 'name' | 'availableFromYear' | AttributeKey; sortDir?: 'asc' | 'desc';
}
export interface OfficerCodexEntry {
  id: string; name: string; courtesyName?: string; bio?: string; initialFactionId: string | null; status: Officer['status'];
  availableFromYear: number; attributes: Officer['baseAttributes']; troopType: TroopType; tacticIds: string[]; traitId?: string;
  cityId: string | null; discoveryCityId?: string | null; loyalty: number | null; recruitable: boolean;
  visibility: 'visible' | 'unseen' | 'unappeared'; locationLabel: string;
}
function inRange(value: number, range?: number | { min?: number; max?: number }) { return typeof range === 'number' ? value === range : (!range || (range.min === undefined || value >= range.min) && (range.max === undefined || value <= range.max)); }
function entryFromOfficer(officer: Officer, initialFactionId: string | null, hidden: boolean, unappeared: boolean): OfficerCodexEntry {
  const concealed = hidden || unappeared;
  const visibility = unappeared ? 'unappeared' : hidden ? 'unseen' : 'visible';
  const locationLabel = unappeared ? '未登场' : hidden ? '未见' : (officer.cityId ?? '在外');
  if (concealed) return {
    id: officer.id, name: unappeared ? '未登场' : '未见', initialFactionId: null, status: officer.status,
    availableFromYear: officer.availableFromYear ?? 200,
    attributes: { martial: 0, intellect: 0, command: 0, defense: 0, politics: 0, charisma: 0 },
    troopType: officer.troopType, tacticIds: [], cityId: null, loyalty: null, recruitable: false,
    visibility, locationLabel,
  };
  return {
    id: officer.id, name: officer.name, ...(officer.courtesyName ? { courtesyName: officer.courtesyName } : {}), ...(officer.bio ? { bio: officer.bio } : {}),
    initialFactionId, status: officer.status, availableFromYear: officer.availableFromYear ?? 200, attributes: { ...officer.baseAttributes }, troopType: officer.troopType,
    tacticIds: officer.tacticIds.slice(), ...(traitIdForOfficer(officer.id, officer.troopType) ? { traitId: traitIdForOfficer(officer.id, officer.troopType)! } : {}), cityId: officer.cityId,
    ...(hidden || unappeared ? {} : { discoveryCityId: officer.discoveryCityId }), loyalty: officer.loyalty,
    recruitable: officer.status === 'inactive', visibility, locationLabel,
  };
}
export function queryOfficerCodex(options: OfficerCodexOptions): { entries: OfficerCodexEntry[]; knownClueCities: string[] } {
  const state = options.mode === 'ingame' ? options.state : undefined;
  if (options.mode === 'ingame' && (!state || !options.viewerFactionId)) throw new RangeError('ingame query requires state and viewerFactionId');
  const archivePlacement: Array<{ factionId: string; cityId: string }> = [];
  for (let cityIndex = 0; cityIndex < 24; cityIndex += 1) {
    const slot = cityIndex % 4; if (slot === 3) continue;
    const count = slot === 0 ? 4 : 3; const factionId = cityIndex === 22 ? 'faction-001' : `faction-${String(Math.floor(cityIndex / 4) + 1).padStart(3, '0')}`;
    for (let i = 0; i < count; i += 1) archivePlacement.push({ factionId, cityId: `city-${String(cityIndex + 1).padStart(3, '0')}` });
  }
  const source = state ? state.officers.filter((officer) => officer.id.startsWith('officer-') || officer.id.startsWith('custom-')) : historicalRosterV2.map((entry, index) => ({
    id: entry.id, name: entry.name, courtesyName: entry.courtesyName ?? undefined, bio: entry.bio, factionId: archivePlacement[index]?.factionId ?? null,
    cityId: archivePlacement[index]?.cityId ?? null, expeditionUnitId: null, captorFactionId: null, status: index < archivePlacement.length ? 'stationed' as const : 'inactive' as const,
    baseAttributes: { martial: entry.attributes[0], intellect: entry.attributes[1], command: entry.attributes[2], defense: entry.attributes[3], politics: entry.attributes[4], charisma: entry.attributes[5] }, loyalty: 50,
    experience: 0, level: 0, troopLimit: 0, troops: 0, stamina: 100, troopType: entry.troopType, tacticIds: entry.tacticIds.slice(), equipmentIds: [], statusEffects: [], discovered: index < 60,
    discoveryCityId: entry.discoveryCityId, availableFromYear: entry.availableFromYear,
  } as Officer));
  const initialFaction = new Map<string, string | null>();
  if (state) for (const officer of state.officers) initialFaction.set(officer.id, officer.factionId);
  let entries = source.map((officer) => {
    const available = officer.availableFromYear ?? 200; const unappeared = Boolean(state && state.year < available); const hidden = Boolean(state && officer.status === 'inactive' && !officer.discovered);
    return entryFromOfficer(officer, initialFaction.get(officer.id) ?? officer.factionId, hidden, unappeared);
  });
  if (options.query) { const q = options.query.toLocaleLowerCase(); entries = entries.filter((entry) => [entry.name, entry.courtesyName, entry.bio].some((value) => value?.toLocaleLowerCase().includes(q))); }
  if (options.initialFactionId !== undefined) entries = entries.filter((entry) => entry.initialFactionId === options.initialFactionId);
  if (options.status && options.status !== 'all') entries = entries.filter((entry) => entry.status === options.status);
  entries = entries.filter((entry) => inRange(entry.availableFromYear, options.availableFromYear));
  if (options.attributeRange) { const { key, min, max } = options.attributeRange; entries = entries.filter((entry) => (min === undefined || entry.attributes[key]! >= min) && (max === undefined || entry.attributes[key]! <= max)); }
  if (options.troopType) entries = entries.filter((entry) => entry.troopType === options.troopType);
  if (options.tacticId) entries = entries.filter((entry) => entry.tacticIds.includes(options.tacticId!));
  if (options.traitId) entries = entries.filter((entry) => entry.traitId === options.traitId);
  const sortBy = options.sortBy ?? 'id'; const direction = options.sortDir === 'desc' ? -1 : 1;
  entries.sort((a, b) => { const av = sortBy === 'name' ? a.name : sortBy === 'id' ? a.id : sortBy === 'availableFromYear' ? a.availableFromYear : a.attributes[sortBy]; const bv = sortBy === 'name' ? b.name : sortBy === 'id' ? b.id : sortBy === 'availableFromYear' ? b.availableFromYear : b.attributes[sortBy]; const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv)); return cmp === 0 ? a.id.localeCompare(b.id) : cmp * direction; });
  return { entries, knownClueCities: state ? [...(state.searchClues?.[options.viewerFactionId!] ?? [])] : [] };
}
