import { historicalMetadata, historicalRoster } from './historicalOfficers.js';
import { seedPrng } from './prng.js';
import type { City, Edge, Equipment, Faction, GameOptions, Officer, RuleMode, State, Tactic } from './types.js';

type NationalOptions = Omit<GameOptions, 'scenarioId'>;
const id = (kind: string, number: number) => `${kind}-${String(number).padStart(3, '0')}`;

export const SCENARIO_START_YEAR = 200;

const regions = ['中原·司兖', '河北·冀并', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '徐淮·沛豫'];
const citySites = [
  ['许昌', .51, .46], ['洛阳', .38, .37], ['长安', .21, .32], ['濮阳', .60, .29],
  ['邺城', .56, .16], ['南皮', .73, .18], ['北平', .87, .12], ['晋阳', .42, .19],
  ['建业', .86, .58], ['吴郡', .91, .71], ['会稽', .85, .86], ['柴桑', .69, .69],
  ['襄阳', .44, .62], ['江陵', .43, .77], ['长沙', .60, .85], ['新野', .52, .57],
  ['成都', .12, .74], ['梓潼', .17, .58], ['江州', .29, .85], ['汉中', .24, .45],
  ['小沛', .69, .35], ['汝南', .62, .49], ['下邳', .79, .39], ['寿春', .74, .53],
] as const;
const factionNames = ['曹操军', '袁绍军', '孙权军', '刘表军', '刘璋军', '刘备军'];

function makeEdges(): Edge[] {
  // Undirected land corridors and river routes; the third value is game transit loss.
  const links = [
    [1, 2, 4], [2, 3, 6], [1, 4, 5], [2, 4, 6], [1, 16, 5], [1, 22, 4], [3, 20, 10], // 秦岭栈道
    [4, 5, 6], [5, 6, 5], [6, 7, 8], [5, 8, 7], [2, 8, 8], [6, 21, 9],
    [4, 21, 6], [21, 22, 5], [21, 23, 4], [22, 23, 6], [21, 24, 6], [22, 24, 5], [23, 24, 6],
    [24, 9, 7], [23, 9, 8], [9, 10, 4], [10, 11, 6], [9, 12, 7], [24, 12, 8],
    [16, 13, 4], [22, 16, 5], [13, 14, 5], [14, 15, 6], [15, 12, 7], [14, 12, 7], // 长江水道
    [20, 18, 9], [18, 17, 5], [17, 19, 6], [19, 14, 10], // 剑阁、三峡水道
  ] as const;
  return links.map(([from, to, transitLoss], index) => ({ id: id('edge', index + 1), from: id('city', from), to: id('city', to), transitLoss }));
}

function makeTactics(): Tactic[] {
  return [
    { id: 'tactic-disrupt', name: '扰乱', category: 'control', range: 2, staminaCost: 12, effect: 'disrupted' },
    { id: 'tactic-rally', name: '鼓舞', category: 'support', range: 2, staminaCost: 10, effect: 'rallied' },
    { id: 'tactic-fire', name: '火计', category: 'control', range: 2, staminaCost: 18, effect: 'burning' },
    { id: 'tactic-flood', name: '水计', category: 'control', range: 3, staminaCost: 15, effect: 'slowed' },
    { id: 'tactic-ambush', name: '伏兵', category: 'control', range: 1, staminaCost: 16, effect: 'disrupted' },
    { id: 'tactic-repair', name: '固守', category: 'support', range: 2, staminaCost: 14, effect: 'fortified' },
  ];
}

function makeEquipment(): Equipment[] {
  const names = ['铁甲', '犀皮甲', '札甲', '玄铠', '百炼刀', '环首刀', '汉剑', '长戟', '大宛马', '的卢', '绝影', '赤兔'];
  return names.map((name, index) => ({
    id: id('equipment', index + 1), name, holderOfficerId: null,
    category: index < 4 ? 'armor' : index < 8 ? 'weapon' : 'mount',
    defenseModifier: index < 4 ? 6 + index * 2 : 0,
    ...(index >= 4 && index < 8 ? { martialModifier: 4 + (index - 4) * 2 } : {}),
    ...(index >= 8 ? { movementModifier: 1 } : {}),
  }));
}

export function createNationalGame(ruleMode: RuleMode, seed: number, options: NationalOptions = {}): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  const edges = makeEdges();
  const tactics = makeTactics();
  const playerFactionId = options.playerFactionId ?? 'faction-001';
  const cities: City[] = citySites.map(([name, x, y], index) => {
    const group = Math.floor(index / 4);
    const slot = index % 4;
    const cityId = id('city', index + 1);
    const factionId = slot === 3 ? null : index === 22 ? 'faction-001' : id('faction', group + 1);
    const defense = factionId ? 48 - group * 3 - slot * 9 : 0;
    // Shouchun is a lightly held neutral crossing with five approaches.
    const garrison = factionId ? 225 - group * 12 - slot * 13 : cityId === 'city-024' ? 42 : 28 + group * 7;
    return {
      id: cityId, name, factionId, defense, fortified: defense > 0, stationedOfficers: [],
      x, y,
      region: regions[group]!, population: 670 + 43 * ((index * 7) % 11),
      farm: 40 + (index * 7) % 36, commerce: 38 + (index * 11) % 38,
      food: factionId ? 920 - group * 30 : 410, gold: factionId ? 430 - group * 22 : 180,
      garrison,
      edges: edges.filter((edge) => edge.from === cityId || edge.to === cityId).map((edge) => edge.id),
    };
  });
  // One home city per region has four officers; other owned cities have three.
  const stations = cities.flatMap((city, index) => city.factionId ? Array<City>(index % 4 === 0 ? 4 : 3).fill(city) : []);
  const officers: Officer[] = historicalRoster.map((entry, index) => {
    const [name, , , , troopType, [martial, intellect, command, defense, politics, charisma]] = entry;
    const officerId = id('officer', index + 1);
    const city = stations[index];
    city?.stationedOfficers.push(officerId);
    return {
      id: officerId, name, ...historicalMetadata(entry),
      factionId: city?.factionId ?? null, cityId: city?.id ?? null, expeditionUnitId: null, captorFactionId: null,
      status: city ? 'stationed' : 'inactive', loyalty: city ? 52 + (index * 19) % 47 : 12 + (index * 19) % 35,
      baseAttributes: { martial, intellect, command, defense, politics, charisma },
      appearance: { silhouette: index % 8, palette: Math.floor(index / 8), accessory: (index * 7) % 5 },
      portraitSeed: 104729 + index * 7919,
      troopType, troops: city ? 110 + (index * 13) % 55 : 0,
      experience: 0, level: 0, troopLimit: 240, stamina: 100,
      tacticIds: [tactics[index % tactics.length]!.id, tactics[(index + 1 + Math.floor(index / 6) % 4) % tactics.length]!.id],
      equipmentIds: [], statusEffects: [],
    };
  });
  const factions: Faction[] = factionNames.map((name, index) => {
    const factionId = id('faction', index + 1);
    const roster = officers.filter((officer) => officer.factionId === factionId);
    return { id: factionId, name, rulerOfficerId: roster[0]!.id, successorOfficerId: roster[1]!.id,
      player: playerFactionId === factionId, endedTurn: false, commandsRemaining: 4 };
  });
  if (!factions.some((faction) => faction.player)) throw new RangeError('Unknown player faction');
  return {
    version: 1, ruleMode, year: SCENARIO_START_YEAR, month: 0, step: 0, phase: 'strategic', ended: false,
    scenarioId: 'national-campaign', aiDifficulty: options.aiDifficulty ?? 'standard', activeFactionId: playerFactionId,
    cities, factions, officers, equipment: makeEquipment(), tactics, edges,
    diplomacy: factions.flatMap((left, index) => factions.slice(index + 1).map((right) => ({
      factionIds: [left.id, right.id], status: 'war', truceRemainingMonths: 0,
    }))),
    battle: null, prng: seedPrng(seed), events: [], lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, undoAudit: [], awards: [],
  };
}
