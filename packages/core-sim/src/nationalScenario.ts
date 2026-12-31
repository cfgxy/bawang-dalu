import { historicalRosterV2 } from './historicalOfficers.js';
import { drawUint32, seedPrng } from './prng.js';
import { EQUIPMENT_CATALOG, officerCarryCap, commandQuotaForCityCount } from './nationalEconomy.js';
import type { City, CityRank, Edge, Equipment, Faction, GameOptions, Officer, RouteKind, RuleMode, State, Tactic } from './types.js';
import { CUSTOM_SITE_CITY_IDS, CUSTOM_RETAINERS, customOfficerFromConfig, validateCustomFactionConfig } from './v3CustomFaction.js';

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
    ['tactic-fire', '火计', 'control', 3, 15, 'burning'], ['tactic-flood', '水计', 'control', 2, 18, 'slowed'],
    ['tactic-ambush', '伏兵', 'control', 2, 16, 'disrupted'], ['tactic-rockfall', '落石', 'control', 2, 18, 'disrupted'],
    ['tactic-disrupt', '扰乱', 'control', 3, 12, 'disrupted'], ['tactic-feint', '伪报', 'control', 4, 12, 'disrupted'],
    ['tactic-rally', '鼓舞', 'support', 3, 10, 'rallied'], ['tactic-heal', '急救', 'support', 2, 16, 'rallied'],
    ['tactic-repair', '固守', 'support', 2, 14, 'fortified'],
  ].map(([id, name, category, range, staminaCost, effect]) => ({ id, name, category, range, staminaCost, effect })) as Tactic[];
}

function makeEquipment(cities: City[], officers: Officer[]): Equipment[] {
  const owner = (cityId: string) => cities.find((city) => city.id === cityId);
  const rows: Array<[string, Equipment['category'], Partial<Equipment>, string | null, string | null]> = [
    ['青龙偃月刀','weapon',{ martialModifier: 8 },'officer-052',null], ['丈八蛇矛','weapon',{ martialModifier: 8 },'officer-053',null], ['青釭剑','weapon',{ martialModifier: 6 },null,'city-001'], ['倚天剑','weapon',{ martialModifier: 6 },'officer-001',null], ['方天画戟','weapon',{ martialModifier: 10 },null,null], ['古锭刀','weapon',{ martialModifier: 6 },null,'city-009'], ['雌雄双股剑','weapon',{ martialModifier: 5, commandModifier: 3 },'officer-051',null], ['绝影','mount',{ movementModifier: 1 },'officer-001',null], ['的卢','mount',{ movementModifier: 1 },null,null], ['赤兔','mount',{ martialModifier: 5, movementModifier: 1 },null,null], ['孙子兵法','book',{ commandModifier: 5 },null,null], ['太平要术','book',{ intellectModifier: 5 },null,null], ['遁甲天书','book',{ intellectModifier: 5 },null,null], ['孟德新书','book',{ politicsModifier: 5 },null,'city-001'], ['蚩尤甲','armor',{ defenseModifier: 8 },null,null], ['明光铠','armor',{ defenseModifier: 10 },null,'city-002'], ['连环甲','armor',{ defenseModifier: 6 },null,null], ['医药箱','aid',{ defenseModifier: 3 },null,null],
  ];
  const lostDiscovery: Record<string, string> = { '方天画戟': 'city-023', '的卢': 'city-013', '赤兔': 'city-023', '孙子兵法': 'city-010', '太平要术': 'city-005', '遁甲天书': 'city-013', '蚩尤甲': 'city-003', '连环甲': 'city-017', '医药箱': 'city-001' };
  return rows.map(([name, category, modifiers, holderOfficerId, vaultCityId], index) => {
    const discoveryCityId = vaultCityId ?? (holderOfficerId ? null : lostDiscovery[name] ?? 'city-001');
    const holder = holderOfficerId ? officers.find((officer) => officer.id === holderOfficerId) : undefined;
    const cityId = holder?.cityId ?? vaultCityId;
    const city = cityId ? owner(cityId) : undefined;
    const ownerType = holder ? 'officer' : vaultCityId ? 'cityVault' : 'lost';
    return { id: id('equipment', index + 1), name, category, defenseModifier: 0, ...modifiers, holderOfficerId, ownerType, ownerCityId: cityId ?? null, ownerFactionId: city?.factionId ?? null, discoveryCityId };
  });
}

export function createNationalGame(ruleMode: RuleMode, seed: number, options: NationalOptions = {}): State {
  if (ruleMode !== 'classic' && ruleMode !== 'modernized') throw new TypeError('Invalid rule mode');
  const edges = makeEdges();
  const tactics = makeTactics();
  const customEnabled = Boolean(options.customFaction);
  if (customEnabled) {
    const names = [...factionNames, ...historicalRosterV2.map((entry) => entry.name)];
    const result = validateCustomFactionConfig(options.customFaction!, names);
    if (!result.valid) throw new RangeError(result.errors.join('; '));
  }
  const playerFactionId = customEnabled ? 'custom-faction-007' : (options.playerFactionId ?? 'faction-001');
  if (!customEnabled && !factionNames.some((_, index) => id('faction', index + 1) === playerFactionId)) throw new RangeError('Unknown player faction');
  const cities: City[] = citySites.map(([name, x, y, rank], index) => {
    const group = Math.floor(index / 4);
    const slot = index % 4;
    const cityId = id('city', index + 1);
    const factionId = slot === 3 ? null : index === 22 ? 'faction-001' : id('faction', group + 1);
    const base = rank === 'capital' ? { population: 60000, order: 70, farm: 65, commerce: 60, defense: 35, garrison: 1200, gold: 650, food: 1700, cityMultiplier: 1.15 }
      : rank === 'commandery' ? { population: 40000, order: 60, farm: 55, commerce: 45, defense: 25, garrison: 800, gold: 420, food: 1300, cityMultiplier: 1 }
        : rank === 'pass' && factionId ? { population: 28000, order: 55, farm: 45, commerce: 30, defense: 45, garrison: 650, gold: 280, food: 1050, cityMultiplier: .9 }
          : { population: 30000, order: 50, farm: 48, commerce: 40, defense: 15, garrison: 600, gold: 250, food: 1000, cityMultiplier: .9 };
    const resourceFactor = 1;
    return {
      id: cityId, name, factionId, ...base, fortified: base.defense > 0, stationedOfficers: [],
      x, y, rank,
      region: regions[group]!, population: base.population,
      farm: base.farm, commerce: base.commerce, food: Math.floor(base.food * resourceFactor), gold: Math.floor(base.gold * resourceFactor), garrison: base.garrison,
      edges: edges.filter((edge) => edge.from === cityId || edge.to === cityId).map((edge) => edge.id),
    };
  });
  // One home city per region has four officers; other owned cities have three.
  const stations = cities.flatMap((city, index) => city.factionId ? Array<City>(index % 4 === 0 ? 4 : 3).fill(city) : []);
  const officers: Officer[] = historicalRosterV2.map((entry, index) => {
    const [martial, intellect, command, defense, politics, charisma] = entry.attributes;
    const officerId = entry.id;
    const city = stations[index];
    const troops = city ? Math.min(officerCarryCap({ baseAttributes: { command }, level: 0 }), 250 + (index * 17) % 151) : 0;
    city?.stationedOfficers.push(officerId);
    const discoveryCityId = city?.id ?? entry.discoveryCityId;
    return {
      id: officerId, name: entry.name, ...(entry.courtesyName ? { courtesyName: entry.courtesyName } : {}), archetype: entry.archetype, bio: entry.bio,
      nativePlace: entry.nativePlace, sourceRef: entry.sourceRef,
      factionId: city?.factionId ?? null, cityId: city?.id ?? null, expeditionUnitId: null, captorFactionId: null,
      status: city ? 'stationed' : 'inactive', loyalty: city ? 72 + (index * 13) % 25 : 12 + (index * 19) % 35,
      baseAttributes: { martial, intellect, command, defense, politics, charisma },
      appearance: { silhouette: index % 8, palette: Math.floor(index / 8), accessory: (index * 7) % 5 },
      portraitSeed: 104729 + index * 7919,
      troopType: entry.troopType, troops, experience: 0, level: 0, troopLimit: officerCarryCap({ baseAttributes: { command }, level: 0 }), stamina: 100, morale: 80,
      compatibility: entry.compatibility, discovered: city ? true : false,
      discoveryCityId, availableFromYear: entry.availableFromYear, shakenMonths: 0,
      tacticIds: entry.tacticIds.slice(), equipmentIds: [], statusEffects: [],
    };
  });
  let customSiteId: string | undefined;
  let customMeta: State['customFactionMeta'];
  if (customEnabled) {
    const config = options.customFaction!;
    if (config.siteCityId === 'random') {
      const draw = drawUint32(seedPrng((seed ^ 0x51a7c21) >>> 0));
      customSiteId = CUSTOM_SITE_CITY_IDS[draw.value % CUSTOM_SITE_CITY_IDS.length];
    } else customSiteId = config.siteCityId;
    const site = cities.find((city) => city.id === customSiteId)!;
    const candidate = cities.filter((city) => (CUSTOM_SITE_CITY_IDS as readonly string[]).includes(city.id));
    const median = (values: number[]) => { const sorted = values.slice().sort((a, b) => a - b); return Math.floor(sorted[Math.floor((sorted.length - 1) / 2)]!); };
    const poolTroops = Math.min(...candidate.map((city) => city.garrison));
    const perOfficer = Math.floor(poolTroops / 4);
    const ruler = customOfficerFromConfig('custom-officer-001', config.name.trim(), 'custom-faction-007', site.id, [config.attributes.martial, config.attributes.intellect, config.attributes.command, config.attributes.defense, config.attributes.politics, config.attributes.charisma], 'guard', ['tactic-rally'], true);
    const retainers = config.retainers.map((key, index) => {
      const template = CUSTOM_RETAINERS[key];
      return customOfficerFromConfig(`custom-officer-00${index + 2}`, `${config.name.trim()}·${key}`, 'custom-faction-007', site.id, template.attributes, template.troopType, template.tacticIds);
    });
    for (const officer of [ruler, ...retainers]) officer.troops = Math.min(officer.troopLimit, perOfficer);
    site.factionId = 'custom-faction-007'; site.stationedOfficers = [ruler.id, ...retainers.map((officer) => officer.id)];
    site.gold = median(candidate.map((city) => city.gold)); site.food = median(candidate.map((city) => city.food));
    site.garrison = Math.max(0, poolTroops - [ruler, ...retainers].reduce((sum, officer) => sum + officer.troops, 0));
    officers.push(ruler, ...retainers);
    const neighbors = edges.filter((edge) => edge.from === site.id || edge.to === site.id).map((edge) => edge.from === site.id ? edge.to : edge.from)
      .map((cityId) => cities.find((city) => city.id === cityId)).filter((city): city is City => Boolean(city));
    let pattern = config.flagPattern;
    if (neighbors.some((city) => city.factionId?.startsWith('faction-') && Number(city.factionId.slice(-3)) - 1 === config.flagColor) && pattern === 0) pattern = 1;
    customMeta = { factionId: 'custom-faction-007', flagColor: config.flagColor, flagPattern: pattern, siteCityId: site.id, challengeMode: true };
  }
  const factions: Faction[] = factionNames.map((name, index) => {
    const factionId = id('faction', index + 1);
    const roster = officers.filter((officer) => officer.factionId === factionId);
    return { id: factionId, name, rulerOfficerId: roster[0]!.id, successorOfficerId: roster[1]!.id,
      player: playerFactionId === factionId, endedTurn: false, ordersUsedThisTurn: 0, orderCap: cities.filter((city) => city.factionId === factionId).length * 5, commandsRemaining: Math.min(cities.filter((city) => city.factionId === factionId).length * 5, roster.filter((officer) => officer.status === 'stationed').length) };
  });
  if (customEnabled) {
    const roster = officers.filter((officer) => officer.factionId === 'custom-faction-007');
    factions.push({ id: 'custom-faction-007', name: options.customFaction!.name.trim(), rulerOfficerId: 'custom-officer-001', successorOfficerId: roster.find((officer) => officer.id === 'custom-officer-002')?.id ?? null,
      player: true, endedTurn: false, ordersUsedThisTurn: 0, orderCap: cities.filter((city) => city.factionId === 'custom-faction-007').length * 5, commandsRemaining: Math.min(cities.filter((city) => city.factionId === 'custom-faction-007').length * 5, roster.filter((officer) => officer.status === 'stationed').length) });
  }
  for (const faction of factions) {
    const ruler = officers.find((officer) => officer.id === faction.rulerOfficerId);
    if (ruler) ruler.loyalty = 100;
  }
  const resourceFactor = ({ tight: .9, standard: 1, abundant: 1.1 } as const)[options.gameRules?.resourceTier ?? 'standard'];
  if (resourceFactor !== 1) for (const city of cities) { city.gold = Math.floor(city.gold * resourceFactor); city.food = Math.floor(city.food * resourceFactor); }
  for (const officer of officers) officer.actedStrategicThisTurn = false;
  const equipment = makeEquipment(cities, officers);
  for (const item of equipment) if (item.holderOfficerId) officers.find((officer) => officer.id === item.holderOfficerId)?.equipmentIds.push(item.id);
  return {
    version: 1, ruleMode, year: SCENARIO_START_YEAR, month: 0, step: 0, phase: 'strategic', prebattle: null, ended: false,
    scenarioId: 'national-campaign', aiDifficulty: options.aiDifficulty ?? 'standard', activeFactionId: playerFactionId,
    cities, factions, officers, equipment, tactics, edges,
    diplomacy: factions.flatMap((left, index) => factions.slice(index + 1).map((right) => ({
      factionIds: [left.id, right.id], status: 'war', truceRemainingMonths: 0,
    }))),
    battle: null, prng: seedPrng(seed), events: [], lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, undoAudit: [], awards: [], gameRules: { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard', ...(options.gameRules ?? {}) }, ...(customMeta ? { customFactionMeta: customMeta } : {}),
  };
}
