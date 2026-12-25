import { useEffect, useState } from 'react';
import type { Officer } from '@bawang-dalu/core-sim';
import { buildOfficerPortraitSpec, officerPortraitSignature, portraitPalettes } from './portraitModel.js';
import { portraitManifest, portraitManifestById, type PortraitManifestEntry } from './portraitManifest.js';

const portraitManifestByName = new Map<string, PortraitManifestEntry[]>();
for (const entry of portraitManifest) {
  const matches = portraitManifestByName.get(entry.name) ?? [];
  matches.push(entry);
  portraitManifestByName.set(entry.name, matches);
}

export function resolvePortraitEntry(officer: Pick<Officer, 'id' | 'name'>): PortraitManifestEntry | null {
  const byId = portraitManifestById.get(officer.id);
  if (byId?.name === officer.name) return byId;
  const byName = portraitManifestByName.get(officer.name);
  return byName?.length === 1 ? byName[0] ?? null : null;
}

const heads: Record<string, string> = {
  'court-crown': 'M14 26l3-10 8-2 2-8 14 1 3 11 6 8-14-5z',
  'high-crown': 'M14 26l4-10 7-4 3-8h13l4 14 5 8-15-6z',
  'banded-crown': 'M14 26l4-10 7-3 2-7 13 1 6 10 4 9-15-6z',
  'cloth-cap': 'M14 26q-1-12 11-16l11-4 9 6 5 14-11-6-18 4z',
  'helmet': 'M12 25v-5Q13 9 30 8l2-4 4 4q17 2 16 15l-3 13-6-3 1-10-23 1 1 9-6 4z',
  'heavy-helmet': 'M10 26l2-9 5-6 11-3 4-5 5 5 11 3 5 9 1 5-6 14-8-4 2-11-20 1 1 10-8 4z',
  'military-cap': 'M14 25l2-10 9-3 1-7h10l2 7 8 2 4 11-18-5z',
  topknot: 'M14 25q0-12 14-15-3-5 3-7 9-2 10 4l-3 3q13 4 12 15l-17-6z',
};
const shoulders: Record<string, string> = {
  layered: 'M3 62V55l8-6 14-3h14l14 3 8 6v7z', slender: 'M9 62q4-12 15-14l8-3 8 3q11 2 15 14z',
  lamellar: 'M2 62v-9l10-6h11l9 4 9-4h11l10 6v9z', upright: 'M5 62v-12l13-4 14 4 14-4 13 4v12z',
  cloak: 'M3 62l7-11 14-4 8-2 11 4 10 2 8 11z', sleeved: 'M3 62l4-11 15-5h20l15 5 4 11z',
  'green-armor': 'M2 62v-9l10-6h11l9 4 9-4h11l10 6v9z', 'half-cloak': 'M5 62l3-11 18-4 18 1 11 3 6 11z',
  'cheek-cloak': 'M2 62l9-11 12-4 16 2 15-4 8 6-4 11z',
};
const collars: Record<string, string> = {
  double: 'M14 51l18 9 18-9M18 49l14 7 14-7', crossed: 'M21 48l18 13m2-12l-8 7', armored: 'M20 48l12 8 12-8M12 49v11m40-11v11',
  water: 'M16 51q8 7 16 0 8 7 16 0m-32 4q8 7 16 0 8 7 16 0', square: 'M21 48v9h22v-9',
};
const beards: Record<string, string> = {
  moustache: 'M24 41q3-4 8-1 5-3 8 1l-5 1-3-1-3 1z', neat: 'M25 41q4-4 7-1 3-3 7 1l-7 1zM28 46h8l-4 7z',
  fine: 'M29 43h6l-3 13z', long: 'M25 43h14l-3 13-5 4z', 'silver-long': 'M24 43h16l-4 13-5 4z',
  forked: 'M22 42q10 5 20 0l-3 14-3 4-4-5-4 5-4-6z', full: 'M19 36l6 5 7-2 7 2 6-5-4 15-9 5-9-5z',
};
const props: Record<string, string> = {
  seal: 'M-4-4h8v8h-8zm2 3h4m-2-2v4', towers: 'M-7 4V-2h4v6m6 0v-6h4v6M-8 4H8', cuffs: 'M-6-4l3 8m1-8l3 8m1-8l3 8',
  sun: 'M4-4A5 5 0 1 0 5 1M4-1l2-1', crescent: 'M-6 4Q2 2 5-5Q7 5-6 4', plates: 'M-7-4h14m-12 4H5m-7 4h4',
  spear: 'M-1 6V-5l3-4 2 4-3 2', 'fan-slips': 'M-7 5l5-12 5 4-5 6m4-4v6m3-5v6',
  'gold-wave': 'M-7 4q4-9 8-4t7 1M-5 6q4-4 8-2', map: 'M-7-5l5 2 5-2 4 2v8l-4-2-5 2-5-2zM-2-3v8m5-9v7',
  'diagonal-slips': 'M-6 5l5-10m-1 11l5-10m-1 11l5-10', 'bamboo-seal': 'M-5-5h10v10h-10zm3 8 4-6m-4 1h4m-4 3h4',
  pass: 'M-7 5l4-8 3 3 3-3 4 8M0 4V1', roundel: 'M5 0A5 5 0 1 0-5 0A5 5 0 1 0 5 0zm-7 0h4m-2-2v4',
  'bell-blade': 'M-4-5q-5 0-4 5h7q1-5-3-5zm0 6v1m3 3 7-9-1 5zm3 2q2-3 5-1',
  'three-waves': 'M-7-4q4-4 8 0t6 0M-7 0q4-4 8 0t6 0M-7 4q4-4 8 0t6 0', ribbons: 'M-8 4q3-7 13-7m-11 9q6-6 13-6',
  bow: 'M-7 3Q0-9 7 3ZM-5 1l8 1', peaks: 'M-7 4l4-6 3 4 3-7 5 9z', 'river-seal': 'M-6-4h12v8H-6zm1 4h3l2-2 3 3h2',
  'folded-fan': 'M-7-4L0 5l7-9-7 2zM0 5V-2', slips: 'M-5-4V4m4-8v8m4-8v8', blade: 'M-5 5L5-5 4 1l-5 4', waves: 'M-7 2q4-5 8-1t6 0',
};

export function OfficerPortrait({ officer, size = 48, eager = true }: { officer: Officer; size?: number; eager?: boolean; /** Legacy flag; manifest matches are always preferred. */ historical?: boolean }) {
  const entry = resolvePortraitEntry(officer);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [officer.id, entry?.id]);
  if (!failed && entry) {
    const src = `./portraits/${entry.id}.webp`;
    return <img className="officer-portrait" src={src} width={size} height={size} decoding="async" loading={eager ? 'eager' : 'lazy'} alt={entry.alt}
      data-officer-id={officer.id} data-portrait-sig={officerPortraitSignature(officer)} data-portrait-src={src} data-portrait-mode="webp" onError={() => setFailed(true)} />;
  }
  const s = buildOfficerPortraitSpec(officer);
  const [field, cloth, rim] = portraitPalettes[s.palette];
  const skin = ['#E1B78F', '#CF9A73', '#EAC6A1', '#BD8B68'][s.ageBand];
  const hair = '#211C20';
  const brow = s.expression === 'fierce' ? 25 : s.expression === 'raised' || s.expression === 'asymmetric' ? 26 : 28;
  const eye = s.expression === 'narrow' ? .75 : 1.35;
  return <svg className="officer-portrait" width={size} height={size} viewBox="0 0 64 64" data-officer-id={officer.id} data-portrait-sig={officerPortraitSignature(officer)} data-portrait-mode="svg" data-portrait-costume={s.archetype} role="img" aria-label={`${officer.name}肖像`}>
    <rect x="1" y="1" width="62" height="62" rx="7" fill={field} stroke={rim} />
    <path d="M7 43a26 26 0 1 1 50 0M7 15V7h8m42 8V7h-8" fill="none" stroke={rim} opacity=".35" />
    <path d={shoulders[s.shoulder]} fill={s.shoulder === 'green-armor' ? '#3E604B' : cloth} stroke={rim} strokeWidth="1.3" />
    <path d={collars[s.collar]} fill="none" stroke={rim} strokeWidth="1.35" />
    <path d={`M16 23Q20 14 32 14Q44 14 48 23L${32 + s.cheeks} 37Q43 48 32 50Q21 48 ${32 - s.cheeks} 37Z`} fill={skin} stroke={hair} />
    <path d={heads[s.headdress]} fill={s.headdress.endsWith('knot') ? hair : cloth} stroke={rim} strokeWidth="1.1" />
    <path d="M17 22q14-6 30 0" fill="none" stroke={rim} strokeWidth={s.headdress === 'banded-crown' ? 2.4 : .9} />
    {s.shoulder === 'cheek-cloak' && <path d="M15 23l4 11 2-8m28-3l-4 11-2-8" stroke="#D3B991" fill="none" strokeWidth="2.2" />}
    <path d={`M19 ${brow}L28 ${s.expression === 'fierce' ? 29 : 27}M35 27L45 ${s.expression === 'asymmetric' ? 24 : brow + (s.brow % 2)}`} stroke={hair} strokeWidth={s.expression === 'fierce' ? 2.6 : 1.7} strokeLinecap="round" />
    <g fill={hair}><ellipse cx={23.5 + s.silhouette % 3} cy={s.expression === 'gentle' ? 32 : 31} rx="2.5" ry={eye} /><ellipse cx={39.5 + s.silhouette % 3} cy="31" rx="2.5" ry={eye} /></g>
    <path d={`M32 31l-${2 + s.silhouette % 3} 7 5 1m-7 4q4 ${s.expression === 'gentle' ? 3 : 0} 8 0`} fill="none" stroke="#70483C" strokeWidth="1.15" strokeLinecap="round" />
    {s.accent > 0 && <path d={['', 'M21 36l3 3', 'M42 34l-2 5', 'M22 36h3m14 0h3'][s.accent]} stroke="#865342" fill="none" />}
    {beards[s.beard] && <path d={beards[s.beard]} fill={s.beard === 'silver-long' ? '#E3DFD5' : hair} />}
    {size >= 48 && <path data-portrait-motif={s.prop} transform={`translate(${s.prop === 'towers' || s.prop === 'cuffs' ? 14 : 50} 54)`} d={props[s.prop]} fill="none" stroke={s.prop === 'cuffs' ? '#DC806F' : rim} strokeWidth="1.35" strokeLinejoin="round" strokeLinecap="round" />}
  </svg>;
}
