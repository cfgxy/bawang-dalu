import { historicalMetadata, historicalRoster } from './historicalOfficers.js';
import { seedPrng } from './prng.js';
import { EQUIPMENT_CATALOG, officerCarryCap, commandQuotaForCityCount } from './nationalEconomy.js';
import type { City, CityRank, Edge, Equipment, Faction, GameOptions, Officer, RouteKind, RuleMode, State, Tactic } from './types.js';

type NationalOptions = Omit<GameOptions, 'scenarioId'>;
const id = (kind: string, number: number) => `${kind}-${String(number).padStart(3, '0')}`;

export const SCENARIO_START_YEAR = 200;

const regions = ['中原·司兖', '河北·冀并', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '徐淮·沛豫'];
const citySites = [
  ['许昌', .51, .46, 'capital'], ['洛阳', .38, .37, 'capital'], ['长安', .21, .32, 'capital'], ['濮阳', .60, .29, 'pass'],
  ['邺城', .56, .16, 'capital'], ['南皮', .73, .18, 'commandery'], ['北平', .87, .12, 'commandery'], ['晋阳', .42, .19, 'pass'],
  ['建业', .86, .58, 'capital'], ['吴郡', .91, .71, 'commandery'], ['会稽', .85, .86, 'commandery'], ['柴桑', .69, .69, 'neutral'],
  ['襄阳', .44, .62, 'capital'], ['江陵', .43, .77, 'commandery'], ['长沙', .60, .85, 'commandery'], ['新野', .52, .57, 'pass'],
  ['成都', .12, .74, 'capital'], ['梓潼', .17, .58, 'pass'], ['江州', .29, .85, 'commandery'], ['汉中', .24, .45, 'pass'],
  ['小沛', .69, .35, 'commandery'], ['汝南', .62, .49, 'commandery'], ['下邳', .79, .39, 'commandery'], ['寿春', .74, .53, 'neutral'],
] as const satisfies readonly (readonly [name: string, x: number, y: number, rank: CityRank])[];
const factionNames = ['曹操军', '袁绍军', '孙权军', '刘表军', '刘璋军', '刘备军'];
const namedTactics: Record<string, string[]> = { '诸葛亮': ['tactic-fire', 'tactic-flood', 'tactic-ambush', 'tactic-rally', 'tactic-repair'], '周瑜': ['tactic-fire', 'tactic-flood', 'tactic-rally'], '陆逊': ['tactic-fire', 'tactic-feint', 'tactic-rally'], '郭嘉': ['tactic-feint', 'tactic-disrupt', 'tactic-ambush'], '贾诩': ['tactic-feint', 'tactic-disrupt', 'tactic-ambush'], '司马懿': ['tactic-fire', 'tactic-feint', 'tactic-repair'], '荀彧': ['tactic-rally', 'tactic-repair'], '华佗': ['tactic-heal', 'tactic-rally'], '张飞': ['tactic-disrupt', 'tactic-rockfall'], '黄忠': ['tactic-ambush', 'tactic-rally'], '太史慈': ['tactic-ambush', 'tactic-rally'], '夏侯渊': ['tactic-ambush', 'tactic-rally'] };

function makeEdges(): Edge[] {
  // Route classifications describe the map, not battle terrain or transport rules.
  const links = [
    [1, 2, 4, 'road', '豫洛官道'],
    [2, 3, 6, 'mountain', '函谷潼关'],
    [1, 4, 5, 'road', '许兖官道'],
    [2, 4, 6, 'road', '河洛东道'],
    [1, 16, 5, 'road', '颍叶官道'],
    [1, 22, 4, 'road', '颍汝官道'],
    [3, 20, 10, 'mountain', '秦岭栈道'],
    [4, 5, 6, 'road', '官渡要道'],
    [5, 6, 5, 'road', '冀州官道'],
    [6, 7, 8, 'road', '幽州官道'],
    [5, 8, 7, 'mountain', '太行井陉'],
    [2, 8, 8, 'mountain', '河东山道'],
    [6, 21, 9, 'road', '冀鲁官道'],
    [4, 21, 6, 'road', '兖徐官道'],
    [21, 22, 5, 'road', '汝沛官道'],
    [21, 23, 4, 'road', '泗水驿道'],
    [22, 23, 6, 'road', '汝泗官道'],
    [21, 24, 6, 'road', '淮沛官道'],
    [22, 24, 5, 'road', '颍淮官道'],
    [23, 24, 6, 'road', '淮泗官道'],
    [24, 9, 7, 'water', '江淮渡口'],
    [23, 9, 8, 'water', '广陵渡江'],
    [9, 10, 4, 'road', '江东官道'],
    [10, 11, 6, 'mountain', '浙东山道'],
    [9, 12, 7, 'water', '大江下游'],
    [24, 12, 8, 'water', '巢湖水道'],
    [16, 13, 4, 'road', '襄新官道'],
    [22, 16, 5, 'road', '汝宛官道'],
    [13, 14, 5, 'water', '汉江水道'],
    [14, 15, 6, 'water', '湘江水道'],
    [15, 12, 7, 'water', '洞庭鄱阳'],
    [14, 12, 7, 'water', '赤壁水道'],
    [20, 18, 9, 'mountain', '剑阁蜀道'],
    [18, 17, 5, 'road', '金牛南道'],
    [17, 19, 6, 'road', '巴蜀官道'],
    [19, 14, 10, 'water', '三峡水道'],
  ] as const satisfies readonly (readonly [from: number, to: number, transitLoss: number, routeKind: RouteKind, corridor: string])[];
  return links.map(([from, to, transitLoss, routeKind, corridor], index) => ({
    id: id('edge', index + 1), from: id('city', from), to: id('city', to), transitLoss, routeKind, corridor,
  }));
}

function makeTactics(): Tactic[] {
  return [
    ['tactic-fire', '火计', 'control', 2, 18, 'burning'], ['tactic-flood', '水计', 'control', 3, 15, 'slowed'],
    ['tactic-ambush', '伏兵', 'control', 1, 16, 'disrupted'], ['tactic-rockfall', '落石', 'control', 2, 17, 'disrupted'],
    ['tactic-disrupt', '扰乱', 'control', 2, 12, 'disrupted'], ['tactic-feint', '伪报', 'control', 3, 13, 'disrupted'],
    ['tactic-rally', '鼓舞', 'support', 2, 10, 'rallied'], ['tactic-heal', '急救', 'support', 2, 14, 'rallied'],
    ['tactic-repair', '固守', 'support', 2, 14, 'fortified'],
  ].map(([id, name, category, range, staminaCost, effect]) => ({ id, name, category, range, staminaCost, effect })) as Tactic[];
}

function makeEquipment(): Equipment[] {
  return EQUIPMENT_CATALOG.map(([name, category], index) => ({
    id: id('equipment', index + 1), name, holderOfficerId: null, category,
    defenseModifier: category === 'armor' ? 8 + index % 5 : 0,
    ...(category === 'weapon' ? { martialModifier: 5 + index % 5 } : {}),
    ...(category === 'mount' ? { movementModifier: 1 } : {}),
    ownerType: 'lost' as const, ownerCityId: null, ownerFactionId: null, discoveryCityId: id('city', (index % 24) + 1),
  }));
}

export function createNationalGame(ruleMode: RuleMode, seed: number, options: NationalOptions = {}): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  const edges = makeEdges();
  const tactics = makeTactics();
  const playerFactionId = options.playerFactionId ?? 'faction-001';
  const cities: City[] = citySites.map(([name, x, y, rank], index) => {
    const group = Math.floor(index / 4);
    const slot = index % 4;
    const cityId = id('city', index + 1);
    const factionId = slot === 3 ? null : index === 22 ? 'faction-001' : id('faction', group + 1);
    const base = rank === 'capital' ? { population: 60000, order: 70, farm: 65, commerce: 60, defense: 35, garrison: 1200, gold: 650, food: 1700, cityMultiplier: 1.15 }
      : rank === 'commandery' ? { population: 40000, order: 60, farm: 55, commerce: 45, defense: 25, garrison: 800, gold: 420, food: 1300, cityMultiplier: 1 }
        : rank === 'pass' && factionId ? { population: 28000, order: 55, farm: 45, commerce: 30, defense: 45, garrison: 650, gold: 280, food: 1050, cityMultiplier: .9 }
          : { population: 30000, order: 50, farm: 48, commerce: 40, defense: 15, garrison: 600, gold: 250, food: 1000, cityMultiplier: .9 };
    return {
      id: cityId, name, factionId, ...base, fortified: base.defense > 0, stationedOfficers: [],
      x, y, rank,
      region: regions[group]!, population: base.population,
      farm: base.farm, commerce: base.commerce, food: base.food, gold: base.gold, garrison: base.garrison,
      edges: edges.filter((edge) => edge.from === cityId || edge.to === cityId).map((edge) => edge.id),
    };
  });
  // One home city per region has four officers; other owned cities have three.
  const stations = cities.flatMap((city, index) => city.factionId ? Array<City>(index % 4 === 0 ? 4 : 3).fill(city) : []);
  const officers: Officer[] = historicalRoster.map((entry, index) => {
    const [name, , , , troopType, [martial, intellect, command, defense, politics, charisma]] = entry;
    const officerId = id('officer', index + 1);
    const city = stations[index];
    const troops = city ? Math.min(officerCarryCap({ baseAttributes: { command }, level: 0 }), 250 + (index * 17) % 151) : 0;
    city?.stationedOfficers.push(officerId);
    return {
      id: officerId, name, ...historicalMetadata(entry),
      factionId: city?.factionId ?? null, cityId: city?.id ?? null, expeditionUnitId: null, captorFactionId: null,
      status: city ? 'stationed' : 'inactive', loyalty: city ? 52 + (index * 19) % 47 : 12 + (index * 19) % 35,
      baseAttributes: { martial, intellect, command, defense, politics, charisma },
      appearance: { silhouette: index % 8, palette: Math.floor(index / 8), accessory: (index * 7) % 5 },
      portraitSeed: 104729 + index * 7919,
      troopType, troops, experience: 0, level: 0, troopLimit: officerCarryCap({ baseAttributes: { command }, level: 0 }), stamina: 100, morale: 80,
      compatibility: 25 + ((index * 37) % 76), nativePlace: `${name}籍贯`,sourceRef: '《三国志》本传', discovered: city ? true : false,
      discoveryCityId: city?.id ?? id('city', (index % 24) + 1), availableFromYear: 200, shakenMonths: 0,
      tacticIds: namedTactics[name] ?? (troopType === 'naval' ? ['tactic-flood', 'tactic-rally'] : troopType === 'mobile' ? ['tactic-ambush', 'tactic-disrupt'] : ['tactic-rally', 'tactic-repair']),
      equipmentIds: [], statusEffects: [],
    };
  });
  const factions: Faction[] = factionNames.map((name, index) => {
    const factionId = id('faction', index + 1);
    const roster = officers.filter((officer) => officer.factionId === factionId);
    return { id: factionId, name, rulerOfficerId: roster[0]!.id, successorOfficerId: roster[1]!.id,
      player: playerFactionId === factionId, endedTurn: false, commandsRemaining: commandQuotaForCityCount(cities.filter((city) => city.factionId === factionId).length) };
  });
  if (!factions.some((faction) => faction.player)) throw new RangeError('Unknown player faction');
  return {
    version: 1, ruleMode, year: SCENARIO_START_YEAR, month: 0, step: 0, phase: 'strategic', ended: false,
    scenarioId: 'national-campaign', aiDifficulty: options.aiDifficulty ?? 'standard', activeFactionId: playerFactionId,
    cities, factions, officers, equipment: makeEquipment(), tactics, edges,
    diplomacy: factions.flatMap((left, index) => factions.slice(index + 1).map((right) => ({
      factionIds: [left.id, right.id], status: 'war', truceRemainingMonths: 0,
    }))),
    battle: null, prng: seedPrng(seed), events: [], economyModel: 'seasonal-v2', contentRevision: 'v2.0-a', lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, undoAudit: [], awards: [],
  };
}
