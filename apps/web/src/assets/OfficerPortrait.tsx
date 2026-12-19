import type { Officer } from '@bawang-dalu/core-sim';
import { buildOfficerPortraitSpec, officerPortraitSignature, portraitPalettes } from './portraitModel.js';

const crowns = [
  'M13 25Q12 8 32 9Q50 9 51 25L43 21L35 16L24 24Z',
  'M12 24L16 11L24 13L32 4L40 13L48 11L52 24Z',
  'M12 23Q14 11 23 10L24 5L42 5L45 15L52 23L37 20Z',
  'M12 24L18 13L23 15L28 9H43L43 13L52 24L40 20L25 19Z',
  'M12 25Q11 10 26 10Q23 3 31 3Q39 3 37 10Q48 12 52 25L36 17L22 22Z',
  'M12 25L18 15L11 12L24 12L32 8L40 12L53 12L46 15L52 25L31 20Z',
  'M13 25L13 17L23 17L23 11L32 5L41 11L41 17L51 17L51 25Z',
  'M12 23Q12 8 26 12Q31 1 45 9L42 13Q53 13 52 25L36 21L24 17Z',
] as const;
const collars = ['M15 52L32 62L49 52', 'M12 55L23 49L41 61L51 53', 'M12 57H52M25 49L32 57L39 49', 'M17 50L17 60M47 50L47 60M21 52L32 58L43 52', 'M12 54Q24 67 32 54Q40 67 52 54'] as const;
const crests = { mobile: 'M-5 4V-5L5 -5L2 -2L-5 -2', guard: 'M-4 -4H4V1L0 5L-4 1Z', naval: 'M-5 2Q-2 -2 0 1T5 -1M-4 5H4' } as const;

export function OfficerPortrait({ officer, size = 48 }: { officer: Officer; size?: number }) {
  const s = buildOfficerPortraitSpec(officer);
  const [field, rim, skin, cloth, hair] = portraitPalettes[s.palette] ?? portraitPalettes[0];
  const chin = 32 + s.expression;
  return <svg className="officer-portrait" width={size} height={size} viewBox="0 0 64 64" data-portrait-sig={officerPortraitSignature(officer)} role="img" aria-label={`${officer.name}肖像`}>
    <rect x="1" y="1" width="62" height="62" rx="11" fill={field} stroke={rim} strokeWidth="1.5" />
    <circle cx="32" cy="31" r="25" fill="none" stroke={rim} opacity=".3" strokeDasharray="2 3" />
    <path d="M5 61Q8 49 26 47L38 47Q56 49 59 61Z" fill={cloth} />
    <path d={collars[s.accessory]} fill="none" stroke={rim} strokeWidth="2" />
    <path d={`M17 23Q19 13 32 13Q45 13 47 23L${32 + s.cheeks} 36Q${32 + s.jaw} 48 ${chin} 51Q${32 - s.jaw} 48 ${32 - s.cheeks} 36Z`} fill={skin} stroke={hair} strokeWidth="1" />
    <path d={crowns[s.silhouette]} fill={hair} stroke={rim} strokeWidth=".8" />
    <path d={`M20 ${28 + s.brow / 2}L28 27M36 27L44 ${28 + s.brow / 2}`} stroke={hair} strokeWidth="1.6" strokeLinecap="round" />
    <g fill={hair}><ellipse cx={24 + s.gaze} cy="32" rx="2.1" ry={s.eye} /><ellipse cx={40 + s.gaze} cy="32" rx="2.1" ry={s.eye} /></g>
    <path d={`M32 31L${32 - s.nose / 2} 38L${32 + s.nose / 2} 39M${32 - s.lips} 43Q32 ${43 + s.expression * 2} ${32 + s.lips} 43`} fill="none" stroke="#663e36" strokeWidth="1.15" strokeLinecap="round" />
    {s.accent === 0 && <path d="M29 46H35L32 52Z" fill={hair} />}
    {s.accent === 1 && <path d="M18 25L21 36L16 34L15 24M49 25L46 36L51 34L51 24" fill={hair} />}
    {s.accent === 2 && <path d="M24 42Q26 39 31 40L30 42ZM33 40Q38 39 40 42H34Z" fill={hair} />}
    {s.accent === 3 && <path d="M41 36L39 40M43 37L41 41" stroke="#9c584c" />}
    <circle cx="52" cy="51" r="8" fill={field} stroke={rim} />
    <path transform="translate(52 51)" d={crests[s.crest]} fill="none" stroke={rim} strokeWidth="1.3" strokeLinecap="round" />
  </svg>;
}
