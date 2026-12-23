import type { Officer, OfficerArchetype } from '@bawang-dalu/core-sim';

// Ground, dye, and embroidery; facial tones are independently varied.
export const portraitPalettes = {
  ink: ['#1E2931', '#24384A', '#C6A15B'], bamboo: ['#26352E', '#56734D', '#D3AC78'],
  jade: ['#163938', '#1D766C', '#82C8C0'], cinnabar: ['#422B2B', '#813D36', '#C3A771'],
  iron: ['#28292C', '#414348', '#AF7661'], silver: ['#314449', '#788E92', '#D9E4DA'],
  indigo: ['#1E2B3E', '#35486A', '#D1A960'], violet: ['#302738', '#64516E', '#C3A9B6'],
  ash: ['#36303A', '#6C6471', '#CEB68F'], linen: ['#3B4236', '#C7B89B', '#87B0A3'],
  bronze: ['#392D27', '#685244', '#CCA877'], sand: ['#413627', '#B68A3A', '#EAD398'],
  reed: ['#20332E', '#698A72', '#E2CAA0'], plum: ['#292338', '#4B365D', '#BF9DA6'],
} as const;

type Costume = readonly [headdress: string, collar: string, shoulder: string, prop: string];
const costumes: Record<OfficerArchetype, Costume> = {
  ruler: ['high-crown', 'double', 'layered', 'seal'], strategist: ['cloth-cap', 'crossed', 'slender', 'slips'],
  warrior: ['helmet', 'armored', 'lamellar', 'blade'], commander: ['military-cap', 'armored', 'upright', 'spear'],
  admiral: ['topknot', 'water', 'cloak', 'waves'], civil: ['court-crown', 'square', 'sleeved', 'seal'],
};
type Feature = readonly [archetype: OfficerArchetype, palette: keyof typeof portraitPalettes, beard: string, expression: string, prop: string, headdress?: string, shoulder?: string];
export const corePortraits: Readonly<Record<string, Feature>> = {
  曹操: ['ruler', 'ink', 'moustache', 'narrow', 'towers', 'court-crown'],
  刘备: ['ruler', 'bamboo', 'neat', 'gentle', 'cuffs'],
  孙权: ['ruler', 'jade', 'neat', 'raised', 'sun', 'banded-crown'],
  关羽: ['warrior', 'cinnabar', 'forked', 'narrow', 'crescent', 'helmet', 'green-armor'],
  张飞: ['warrior', 'iron', 'full', 'fierce', 'plates'],
  赵云: ['commander', 'silver', 'none', 'steady', 'spear'],
  '诸葛亮': ['strategist', 'bamboo', 'fine', 'gentle', 'fan-slips'],
  周瑜: ['admiral', 'indigo', 'neat', 'steady', 'gold-wave'],
  '司马懿': ['strategist', 'violet', 'fine', 'asymmetric', 'map', 'cloth-cap', 'half-cloak'],
  郭嘉: ['strategist', 'ash', 'none', 'narrow', 'diagonal-slips', 'cloth-cap', 'cloak'],
  荀彧: ['civil', 'linen', 'moustache', 'gentle', 'bamboo-seal'],
  张辽: ['commander', 'iron', 'neat', 'steady', 'pass'],
  许褚: ['warrior', 'bronze', 'full', 'fierce', 'roundel', 'heavy-helmet'],
  甘宁: ['admiral', 'jade', 'neat', 'raised', 'bell-blade'],
  '太史慈': ['admiral', 'indigo', 'moustache', 'steady', 'three-waves', 'cloth-cap'],
  马超: ['commander', 'silver', 'moustache', 'raised', 'ribbons', 'topknot', 'cheek-cloak'],
  黄忠: ['commander', 'bronze', 'silver-long', 'raised', 'bow'],
  袁绍: ['ruler', 'sand', 'long', 'steady', 'peaks'],
  刘表: ['civil', 'reed', 'neat', 'gentle', 'river-seal'],
  庞统: ['strategist', 'plum', 'fine', 'asymmetric', 'folded-fan'],
};

function hashId(id: string) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export function buildOfficerPortraitSpec(officer: Officer) {
  const feature = Object.hasOwn(corePortraits, officer.name) ? corePortraits[officer.name] : undefined;
  const archetype = feature?.[0] ?? officer.archetype ?? (officer.troopType === 'naval' ? 'admiral' : officer.troopType === 'mobile' ? 'commander' : 'warrior');
  const seed = hashId(`${officer.id}:${officer.portraitSeed ?? 0}:${archetype}:${officer.courtesyName?.[0] ?? ''}:${officer.troopType}`);
  const bits = (offset: number, mask: number) => (seed >>> offset) & mask;
  const [head, collar, shoulders, item] = costumes[archetype];
  const palettes = Object.keys(portraitPalettes) as (keyof typeof portraitPalettes)[];
  return {
    archetype, silhouette: bits(0, 7), palette: feature?.[1] ?? palettes[seed % palettes.length]!,
    headdress: feature?.[5] ?? head, beard: feature?.[2] ?? ['none', 'moustache', 'neat', 'fine', 'long', 'full'][seed % 6]!,
    collar, shoulder: feature?.[6] ?? shoulders, prop: feature?.[4] ?? item,
    accent: feature ? 0 : bits(5, 3), expression: feature?.[3] ?? ['steady', 'gentle', 'raised', 'narrow'][bits(9, 3)]!,
    ageBand: feature?.[2] === 'silver-long' ? 3 : bits(13, 3), cheeks: 11 + bits(16, 3), brow: bits(20, 7),
  };
}

export function officerPortraitSignature(officer: Officer): string {
  const spec = buildOfficerPortraitSpec(officer);
  // Stable injective suffix: even identical costume/face parameters never depend on roster order.
  return `${Object.values(spec).join(':')}:${officer.id}`;
}
