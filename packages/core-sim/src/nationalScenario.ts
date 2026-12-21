import { seedPrng } from './prng.js';
import type { City, Edge, Equipment, Faction, GameOptions, Officer, RuleMode, State, Tactic, TroopType } from './types.js';

type NationalOptions = Omit<GameOptions, 'scenarioId'>;
const id = (kind: string, number: number) => `${kind}-${String(number).padStart(3, '0')}`;

export const SCENARIO_START_YEAR = 189;

const regions = ['中原·兖豫', '河北·冀青', '江东·扬州', '荆州·襄汉', '益州·巴蜀', '关中·司凉'];
const citySites = [
  ['许昌', .50, .45], ['陈留', .56, .32], ['谯城', .62, .44], ['濮阳', .67, .29],
  ['邺城', .57, .16], ['南皮', .73, .16], ['北平', .88, .12], ['北海', .86, .29],
  ['建业', .86, .54], ['吴郡', .90, .69], ['会稽', .84, .85], ['寿春', .72, .54],
  ['襄阳', .42, .65], ['新野', .52, .58], ['长沙', .63, .84], ['江陵', .46, .79],
  ['成都', .12, .74], ['梓潼', .17, .58], ['江州', .28, .85], ['汉中', .25, .45],
  ['长安', .26, .25], ['天水', .10, .29], ['洛阳', .40, .34], ['安定', .12, .14],
] as const;
const factionNames = ['曹操军', '袁绍军', '孙坚军', '刘备军', '刘璋军', '董卓军'];

// Original scenario balance, inspired by each figure's recorded roles or traditional portrayal.
// Martial, intellect, command, defense, politics, charisma (not an age-accurate 189 roster).
const officerRoster: ReadonlyArray<readonly [string, TroopType, readonly [number, number, number, number, number, number]]> = [
  // 001–010: 许昌、陈留、谯城
  ['曹操', 'mobile', [78, 91, 95, 61, 94, 95]],
  ['夏侯惇', 'mobile', [90, 75, 91, 60, 72, 88]],
  ['荀彧', 'guard', [31, 94, 73, 53, 98, 90]],
  ['郭嘉', 'guard', [27, 97, 70, 42, 82, 83]],
  ['夏侯渊', 'guard', [71, 73, 88, 57, 59, 78]],
  ['典韦', 'guard', [96, 45, 69, 63, 34, 75]],
  ['程昱', 'guard', [43, 91, 78, 61, 86, 72]],
  ['许褚', 'guard', [95, 46, 73, 64, 39, 77]],
  ['乐进', 'mobile', [86, 63, 84, 54, 48, 72]],
  ['荀攸', 'guard', [34, 96, 76, 55, 88, 76]],
  // 011–020: 邺城、南皮、北平
  ['袁绍', 'mobile', [71, 65, 87, 52, 82, 93]],
  ['颜良', 'mobile', [94, 51, 83, 52, 42, 70]],
  ['田丰', 'guard', [38, 95, 75, 57, 89, 79]],
  ['沮授', 'guard', [42, 93, 84, 62, 90, 82]],
  ['文丑', 'mobile', [93, 49, 80, 53, 41, 71]],
  ['张郃', 'mobile', [87, 84, 90, 58, 67, 77]],
  ['审配', 'guard', [51, 82, 82, 67, 76, 73]],
  ['高览', 'mobile', [84, 58, 78, 51, 53, 66]],
  ['鞠义', 'guard', [89, 72, 88, 65, 47, 66]],
  ['许攸', 'guard', [36, 87, 66, 45, 72, 61]],
  // 021–030: 建业、吴郡、会稽
  ['孙坚', 'naval', [92, 76, 94, 59, 72, 88]],
  ['孙策', 'naval', [95, 75, 94, 55, 71, 92]],
  ['周瑜', 'naval', [75, 97, 96, 58, 90, 92]],
  ['张昭', 'guard', [35, 89, 61, 54, 97, 86]],
  ['黄盖', 'naval', [86, 82, 86, 57, 66, 81]],
  ['程普', 'naval', [84, 79, 89, 64, 71, 85]],
  ['韩当', 'naval', [86, 68, 84, 57, 58, 76]],
  ['孙权', 'naval', [68, 86, 87, 58, 93, 91]],
  ['周泰', 'naval', [91, 58, 83, 66, 51, 78]],
  ['蒋钦', 'naval', [82, 72, 82, 51, 63, 73]],
  // 031–040: 襄阳、新野、长沙
  ['刘备', 'guard', [75, 78, 88, 57, 85, 98]],
  ['关羽', 'naval', [97, 77, 94, 63, 65, 92]],
  ['张飞', 'mobile', [96, 67, 89, 56, 44, 77]],
  ['赵云', 'mobile', [95, 80, 91, 63, 69, 87]],
  ['糜竺', 'guard', [42, 77, 59, 48, 87, 83]],
  ['简雍', 'guard', [39, 76, 52, 44, 81, 78]],
  ['孙乾', 'guard', [36, 78, 55, 46, 85, 82]],
  ['黄忠', 'guard', [94, 69, 88, 60, 60, 83]],
  ['魏延', 'guard', [92, 74, 91, 64, 56, 72]],
  ['关平', 'naval', [83, 65, 77, 55, 54, 73]],
  // 041–050: 成都、梓潼、江州
  ['刘璋', 'guard', [48, 62, 63, 54, 77, 70]],
  ['张任', 'guard', [89, 81, 89, 67, 62, 78]],
  ['黄权', 'guard', [64, 89, 82, 59, 86, 81]],
  ['董和', 'guard', [40, 85, 63, 51, 92, 84]],
  ['严颜', 'guard', [89, 69, 84, 68, 59, 82]],
  ['吴懿', 'guard', [78, 70, 81, 57, 69, 73]],
  ['雷铜', 'guard', [80, 58, 73, 55, 49, 65]],
  ['李严', 'naval', [79, 85, 90, 63, 83, 72]],
  ['冷苞', 'guard', [78, 62, 75, 59, 52, 64]],
  ['刘璝', 'guard', [76, 64, 76, 57, 55, 67]],
  // 051–060: 长安、天水、洛阳
  ['董卓', 'mobile', [87, 66, 88, 55, 64, 49]],
  ['吕布', 'mobile', [99, 53, 88, 53, 40, 73]],
  ['贾诩', 'guard', [36, 98, 83, 50, 89, 77]],
  ['华雄', 'mobile', [91, 51, 81, 53, 44, 66]],
  ['张辽', 'mobile', [93, 84, 95, 62, 71, 85]],
  ['高顺', 'guard', [90, 72, 91, 66, 57, 80]],
  ['李儒', 'guard', [40, 88, 69, 47, 81, 55]],
  ['曹仁', 'guard', [88, 84, 93, 69, 70, 83]],
  ['于禁', 'guard', [83, 73, 89, 64, 64, 70]],
  ['徐晃', 'mobile', [89, 77, 92, 61, 65, 79]],
  // 061–096: 在野名贤
  ['诸葛亮', 'guard', [39, 99, 94, 66, 99, 96]],
  ['司马懿', 'guard', [59, 98, 94, 69, 97, 85]],
  ['庞统', 'guard', [34, 96, 81, 51, 89, 80]],
  ['鲁肃', 'naval', [58, 92, 85, 55, 94, 89]],
  ['吕蒙', 'naval', [85, 91, 94, 61, 76, 82]],
  ['陆逊', 'naval', [65, 96, 96, 64, 92, 87]],
  ['太史慈', 'naval', [93, 69, 87, 57, 59, 85]],
  ['甘宁', 'naval', [93, 75, 89, 54, 48, 79]],
  ['马超', 'mobile', [97, 64, 92, 53, 53, 86]],
  ['马腾', 'mobile', [86, 68, 87, 54, 72, 85]],
  ['姜维', 'guard', [89, 91, 92, 58, 81, 83]],
  ['邓艾', 'guard', [84, 94, 95, 60, 84, 75]],
  ['钟会', 'guard', [57, 93, 89, 54, 91, 73]],
  ['徐庶', 'guard', [59, 92, 75, 54, 84, 82]],
  ['法正', 'guard', [40, 95, 80, 49, 88, 73]],
  ['陈宫', 'guard', [46, 92, 78, 58, 83, 80]],
  ['曹洪', 'mobile', [85, 61, 83, 54, 57, 71]],
  ['李典', 'guard', [79, 79, 84, 62, 72, 81]],
  ['曹彰', 'mobile', [94, 57, 85, 53, 50, 77]],
  ['曹丕', 'guard', [64, 84, 73, 48, 92, 82]],
  ['凌统', 'naval', [87, 70, 83, 55, 60, 80]],
  ['徐盛', 'naval', [87, 82, 90, 65, 66, 80]],
  ['丁奉', 'naval', [88, 80, 89, 56, 63, 77]],
  ['诸葛瑾', 'guard', [46, 86, 75, 54, 91, 89]],
  ['公孙瓒', 'mobile', [90, 70, 90, 57, 64, 78]],
  ['庞德', 'mobile', [92, 67, 87, 59, 56, 81]],
  ['张绣', 'mobile', [86, 71, 85, 54, 62, 75]],
  ['刘表', 'guard', [46, 83, 74, 61, 91, 88]],
  ['蔡瑁', 'naval', [71, 71, 79, 55, 75, 62]],
  ['文聘', 'guard', [84, 79, 90, 68, 68, 81]],
  ['袁术', 'guard', [64, 62, 70, 48, 70, 57]],
  ['纪灵', 'guard', [88, 55, 78, 56, 46, 67]],
  ['孟获', 'guard', [82, 64, 77, 58, 59, 83]],
  ['廖化', 'guard', [81, 76, 84, 61, 65, 78]],
  ['周仓', 'guard', [85, 44, 68, 58, 37, 71]],
  ['郭图', 'guard', [33, 82, 63, 44, 79, 58]],
];

function makeEdges(): Edge[] {
  const links: [number, number, number][] = [];
  for (let first = 1; first <= 24; first += 4) {
    links.push([first, first + 1, 4], [first + 1, first + 2, 5], [first + 2, first + 3, 4],
      [first, first + 3, 8], [first, first + 2, 6]);
  }
  // A small hinterland mesh meets single-route regional crossings.
  links.push([4, 5, 9], [8, 12, 12], [12, 13, 8], [16, 20, 12], [20, 21, 8], [2, 4, 7]);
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
  const names = ['铁甲', '犀皮甲', '锁子甲', '明光铠', '百炼刀', '青釭剑', '青龙偃月刀', '方天画戟', '大宛马', '的卢', '绝影', '赤兔'];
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
    return {
      id: cityId, name, factionId, defense, fortified: defense > 0, stationedOfficers: [],
      x, y,
      region: regions[group]!, population: 670 + 43 * ((index * 7) % 11),
      farm: 40 + (index * 7) % 36, commerce: 38 + (index * 11) % 38,
      food: factionId ? 920 - group * 30 : 410, gold: factionId ? 430 - group * 22 : 180,
      garrison: factionId ? 225 - group * 12 - slot * 13 : 28 + group * 7,
      edges: edges.filter((edge) => edge.from === cityId || edge.to === cityId).map((edge) => edge.id),
    };
  });
  // One home city per region has four officers; other owned cities have three.
  const stations = cities.flatMap((city, index) => city.factionId ? Array<City>(index % 4 === 0 ? 4 : 3).fill(city) : []);
  const officers: Officer[] = officerRoster.map(([name, troopType, [martial, intellect, command, defense, politics, charisma]], index) => {
    const officerId = id('officer', index + 1);
    const city = stations[index];
    city?.stationedOfficers.push(officerId);
    return {
      id: officerId, name,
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
