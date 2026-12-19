import type { Officer } from '@bawang-dalu/core-sim';

// Field, rim, skin, cloth, and hair; one original palette per national rank band.
export const portraitPalettes = [
  ['#442c26','#f4ca7a','#e6ae7e','#ae5f3d','#281a1d'], ['#244752','#96e0d6','#e8bd91','#337d82','#18272a'],
  ['#464558','#d4c3ff','#eccfb4','#8268a4','#2c2240'], ['#333d2b','#c5e096','#ddb98c','#688458','#2b271b'],
  ['#52353d','#ffa9ad','#eac2ad','#a74768','#35212e'], ['#2d3f5b','#a9d7ff','#dca988','#486fa7','#152547'],
  ['#4b402f','#ffe49b','#dfa878','#99682b','#3a2520'], ['#26443d','#b2f5b7','#e9ba88','#347964','#232d22'],
  ['#503446','#ffc6df','#e9b195','#98688e','#422435'], ['#30344e','#e0d8ff','#e2aa86','#575c9c','#23223c'],
  ['#573529','#ffbd9e','#f3c9a5','#b75f48','#3b201d'], ['#34474a','#c6e5e8','#dfb998','#648b93','#262b35'],
] as const;

function hashId(id: string) {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export function buildOfficerPortraitSpec(officer: Officer) {
  const seed = officer.portraitSeed ?? hashId(officer.id);
  const bits = (offset: number, mask: number) => (seed >>> offset) & mask;
  return {
    silhouette: officer.appearance?.silhouette ?? bits(0, 7),
    palette: officer.appearance?.palette ?? (seed >>> 4) % portraitPalettes.length,
    accessory: officer.appearance?.accessory ?? (seed >>> 8) % 5,
    jaw: 8 + bits(0, 7), cheeks: 11 + bits(6, 3),
    brow: bits(2, 7) - 3, eye: 1 + bits(5, 3) * .45, gaze: bits(7, 3) - 1.5,
    nose: 3 + bits(9, 7) * .55, lips: 3 + bits(12, 7) * .5, expression: bits(15, 3) - 1,
    accent: bits(17, 3), crest: officer.troopType,
  };
}

export function officerPortraitSignature(officer: Officer): string {
  return Object.values(buildOfficerPortraitSpec(officer)).join(':');
}
