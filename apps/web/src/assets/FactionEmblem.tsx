type Banner = { field: string; trim: string; ink: string; flagPath: string; sealPath: string; motifPath: string; small: string };
const frame = 'M12 5H25Q26 5 26 6V16Q26 17 25 17H12Q11 17 11 16V6Q11 5 12 5Z';
const liu = 'M15 7h4m-2-1v2m-3 2h6m-5 0v3h4v-3m-3 3v2m2-2v2m4-7v5m2-6v8h-2';
const banners: Record<string, Banner> = {
  cao: { field: '#24384A', trim: '#C6A15B', ink: '#B3473C', flagPath: 'M5 3H34L31 12L34 21H5Z', sealPath: 'M15 8h7m-5-1v4m3-4v4m-5-2h7v3h-7zm1 5h5v2h-5z', small: 'M8 19H25', motifPath: 'M8 19V14H10V19H28V14H30V19' },
  yuan: { field: '#B68A3A', trim: '#332A22', ink: '#332A22', flagPath: 'M5 3H35L28 12L35 21H5Z', sealPath: 'M15 8h7m-4-1v3m-3 0h7m-6 1h5v2h-5zm2 2v3l4-2m-4 0l-4 2', small: 'M8 19l3-3 3 3', motifPath: 'M7 20l4-4 3 3h9l4-4 4 5m-18 0v-2m11 2v-2' },
  sun: { field: '#1D766C', trim: '#82C8C0', ink: '#82C8C0', flagPath: 'M5 3H32L35 7V10Q29 12 35 15V18L32 21H5Z', sealPath: 'M14 8h4l-3 3v4m-2-3l5-2m3-3l-2 3 4 1-4 2h5m-3-1v3m-2 0h5', small: 'M8 19q3-3 6 0t6 0', motifPath: 'M8 18q3-3 6 0t6 0t6 0m-16 2q3-2 6 0t6 0t6 0m2-11a2 2 0 1 0 0-4' },
  jing: { field: '#9B453D', trim: '#698A72', ink: '#F4E6C5', flagPath: 'M5 3H32V8L27 12L32 16V21H5Z', sealPath: liu, small: 'M8 19h5l3-2 4 2h5', motifPath: 'M8 19h5l3-2 4 2h7m-19 0v-6h2m15 6v-6h2' },
  shu: { field: '#56734D', trim: '#C9A86A', ink: '#F4E6C5', flagPath: 'M5 3H30L35 9L31 13L35 21H5Z', sealPath: liu, small: 'M8 20l4-4 4 4', motifPath: 'M7 20l5-5 4 5 4-3 3 3 5-5 5 5' },
  pei: { field: '#A55345', trim: '#7E8780', ink: '#F4E6C5', flagPath: 'M5 3H26L34 7L31 9L37 12L31 15L34 17L26 21H5Z', sealPath: liu, small: 'M8 18q7 5 14 0', motifPath: 'M8 18q7 5 14 0m3 1l5-2-2-2m2-6 4 3-4 2' },
  neutral: { field: '#D7CDB8', trim: '#5B625F', ink: '#5B625F', flagPath: 'M5 3H31V18L27 21H5Z', sealPath: 'M15 9h7v4h-7zm3.5-2v8', small: 'M9 19h5', motifPath: 'M9 19h5m9-1h4v2h-4z' },
};
const factionKeys = ['cao', 'yuan', 'sun', 'jing', 'shu', 'pei'];
const namedBanners = {
  '曹操军': 'cao', '袁绍军': 'yuan', '孙权军': 'sun',
  '刘表军': 'jing', '刘璋军': 'shu', '刘备军': 'pei', 中立: 'neutral',
};
export const factionColors: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(namedBanners).map(([name, key]) => [name, banners[key]!.field]));

export function FactionEmblem({ factionId, name, size = 24, customMeta }: { factionId: string | null; name: string; size?: number; customMeta?: { factionId: string; flagColor: number; flagPattern: number } }) {
  // The teaching campaign reuses the second ID for the Xu–Huai faction.
  const key = !factionId ? 'neutral' : factionId === 'faction-002' && name === '刘备军' ? 'pei' : factionKeys[Number(factionId.slice(-3)) - 1] ?? 'neutral';
  const isCustom = factionId === 'custom-faction-007' && customMeta?.factionId === factionId;
  const customColor = isCustom ? `#${[0xD32F2F, 0x1976D2, 0x388E3C, 0xF57C00, 0x7B1FA2, 0x00838F, 0x5D4037, 0x455A64][customMeta!.flagColor]!.toString(16).padStart(6, '0')}` : undefined;
  const banner = isCustom ? { ...banners.neutral, field: customColor!, flagPath: 'M5 3H32L35 7V18L30 21H5Z' } : banners[key]!;
  return <svg className="faction-emblem" viewBox="0 0 38 25" width={size} height={size} role="img" aria-label={`${name}徽记`} data-faction={factionId ?? 'neutral'} data-banner={key}>
    {size >= 36 && <path data-layer="pole" d="M3 2V24M1 3H6" stroke={banner.trim} strokeWidth="1.6" />}
    <path data-layer="flag" d={banner.flagPath} fill={banner.field} stroke={banner.trim} strokeWidth={size <= 20 ? '2.1' : '1.2'} />
    {size >= 36 && <path data-layer="trim" d={banner.flagPath} transform="translate(2.2 1.2) scale(.88 .89)" fill="none" stroke={banner.trim} opacity=".65" />}
    <path data-layer="frame" d={frame} fill={key === 'cao' ? banner.ink : 'none'} stroke={key === 'pei' || key === 'jing' ? banner.ink : banner.trim} strokeWidth={size <= 20 ? '2.2' : '1'} />
    {size > 20 && <path data-layer="seal" d={banner.sealPath} fill="none" stroke={key === 'cao' ? '#F4E6C5' : banner.ink} strokeWidth="1.2" strokeLinejoin="round" />}
    <path data-layer="motif" d={size <= 20 ? banner.small : banner.motifPath} fill="none" stroke={key === 'jing' || key === 'pei' ? '#E3D5B7' : banner.trim} strokeWidth={size <= 20 ? '2.2' : '1.1'} strokeLinecap="round" strokeLinejoin="round" />
    {isCustom && <path data-layer="custom-pattern" d={customMeta!.flagPattern % 2 ? 'M7 12H32M7 17H32' : 'M18 6V19M24 6V19'} fill="none" stroke="#F4E6C5" strokeWidth="1.5" />}
  </svg>;
}
