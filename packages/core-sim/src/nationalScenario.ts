import { seedPrng } from './prng.js';
import type { City, Edge, Equipment, Faction, GameOptions, Officer, RuleMode, State, Tactic, TroopType } from './types.js';

type NationalOptions = Omit<GameOptions, 'scenarioId'>;
const id = (kind: string, number: number) => `${kind}-${String(number).padStart(3, '0')}`;

const regions = ['霁砾原', '栖潮湾', '镜苔岭', '赭絮谷', '绀蒲岸', '砚雪台'];
const cityNames = [
  '霁榭垣', '折芒堡', '芦璧仓', '星屿驿', '岫珠港', '绡帆坞', '眠鸥津', '弦汐渡',
  '镜杉寨', '黛獭关', '槲灯城', '钩烟口', '赤梭垒', '霞窑城', '云柘镇', '雀绒隘',
  '靛芦浦', '浮蒲港', '月鲛湾', '轻鲤滩', '碎霜垣', '乌砚营', '鹭墨驿', '砂棠屯',
];
const factionNames = ['琥隼庭', '澜帔盟', '柯镜卫', '暄陶旗', '湛绫舫', '朔砚营'];
const officersByname = ['栖砾', '桐砚', '绛弦', '蓝翮', '朔棠', '斑汀', '黛杉', '雾楠', '朴珀', '赭梭', '垂蒲', '霁柘'];
const givenNames = ['知槲', '听砧', '闻芒', '裁汐', '映璋', '问藜', '绣陵', '拾葵'];
const troopTypes: TroopType[] = ['mobile', 'guard', 'naval'];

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
    { id: 'tactic-disrupt', name: '错旌诀', category: 'control', range: 2, staminaCost: 12, effect: 'disrupted' },
    { id: 'tactic-rally', name: '叩云鼓', category: 'support', range: 2, staminaCost: 10, effect: 'rallied' },
    { id: 'tactic-fire', name: '飞烬索', category: 'control', range: 2, staminaCost: 18, effect: 'burning' },
    { id: 'tactic-flood', name: '返潮令', category: 'control', range: 3, staminaCost: 15, effect: 'slowed' },
    { id: 'tactic-ambush', name: '折影伏', category: 'control', range: 1, staminaCost: 16, effect: 'disrupted' },
    { id: 'tactic-repair', name: '合榫术', category: 'support', range: 2, staminaCost: 14, effect: 'fortified' },
  ];
}

function makeEquipment(): Equipment[] {
  const names = ['雾鳞衣', '密榆袍', '纹砾盔', '棕牙胄', '钩霞刃', '银芒钺', '折苇枪', '鸣霁棍', '流绒骢', '铜羽驹', '缎蹄骥', '青柘骡'];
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
  const cities: City[] = cityNames.map((name, index) => {
    const group = Math.floor(index / 4);
    const slot = index % 4;
    const cityId = id('city', index + 1);
    const factionId = slot === 3 ? null : index === 22 ? 'faction-001' : id('faction', group + 1);
    const defense = factionId ? 48 - group * 3 - slot * 9 : 0;
    return {
      id: cityId, name, factionId, defense, fortified: defense > 0, stationedOfficers: [],
      x: [0.08, 0.19, 0.21, 0.29][slot]! + (group % 3) * 0.31,
      y: [0.22, 0.12, 0.38, 0.35][slot]! + Math.floor(group / 3) * 0.49,
      region: regions[group]!, population: 670 + 43 * ((index * 7) % 11),
      farm: 40 + (index * 7) % 36, commerce: 38 + (index * 11) % 38,
      food: factionId ? 920 - group * 30 : 410, gold: factionId ? 430 - group * 22 : 180,
      garrison: factionId ? 225 - group * 12 - slot * 13 : 28 + group * 7,
      edges: edges.filter((edge) => edge.from === cityId || edge.to === cityId).map((edge) => edge.id),
    };
  });
  // One home city per region has four officers; other owned cities have three.
  const stations = cities.flatMap((city, index) => city.factionId ? Array<City>(index % 4 === 0 ? 4 : 3).fill(city) : []);
  const officers: Officer[] = Array.from({ length: 96 }, (_, index) => {
    const officerId = id('officer', index + 1);
    const city = stations[index];
    city?.stationedOfficers.push(officerId);
    return {
      id: officerId, name: officersByname[Math.floor(index / 8)]! + givenNames[index % 8]!,
      factionId: city?.factionId ?? null, cityId: city?.id ?? null, expeditionUnitId: null, captorFactionId: null,
      status: city ? 'stationed' : 'inactive', loyalty: city ? 52 + (index * 19) % 47 : 12 + (index * 19) % 35,
      baseAttributes: {
        martial: 42 + (index * 17) % 49, intellect: 39 + (index * 23) % 55, command: 38 + (index * 11) % 59,
        defense: 22 + (index * 13) % 47, politics: 35 + (index * 29) % 61, charisma: 40 + (index * 31) % 57,
      },
      appearance: { silhouette: index % 8, palette: Math.floor(index / 8), accessory: (index * 7) % 5 },
      portraitSeed: 104729 + index * 7919,
      troopType: troopTypes[index % troopTypes.length]!, troops: city ? 110 + (index * 13) % 55 : 0,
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
    version: 1, ruleMode, year: 1, month: 0, step: 0, phase: 'strategic', ended: false,
    scenarioId: 'national-campaign', aiDifficulty: options.aiDifficulty ?? 'standard', activeFactionId: playerFactionId,
    cities, factions, officers, equipment: makeEquipment(), tactics, edges,
    diplomacy: factions.flatMap((left, index) => factions.slice(index + 1).map((right) => ({
      factionIds: [left.id, right.id], status: 'war', truceRemainingMonths: 0,
    }))),
    battle: null, prng: seedPrng(seed), events: [], lastRestorePoint: { kind: 'month-start', month: 0, step: 0 },
    undoState: null, undoAudit: [], awards: [],
  };
}
