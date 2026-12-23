const heraldry = {
  '曹操军': ['#79c8ff', 'M4 17L8 7L12 11L16 7L20 17ZM8 17L12 11L16 17'], // 双阙
  '袁绍军': ['#e7c274', 'M4 8H20M7 11H17M10 8V18M14 8V18M6 18H18'], // 金门
  '孙权军': ['#61dec2', 'M12 4V14M11 6L6 13H11M13 8L18 13H13M4 15H20L16 19H8Z'], // 江帆
  '刘备军': ['#ff9384', 'M4 16L9 13L12 5L15 13L20 16L15 17L12 20L9 17Z'], // 飞羽
  '刘璋军': ['#c8adff', 'M3 17L9 9L12 13L16 6L21 17ZM7 17L10 14M15 17L17 12'], // 蜀山
  '刘表军': ['#e29a6e', 'M5 6L19 17M19 6L5 17M5 6V11M19 6V11M9 19H15'], // 交戟
  '中立': ['#ddd7ce', 'M12 5L19 12L12 19L5 12ZM10 12H14'],
} as const;

// Faction IDs are scenario-local; the same historical faction shares its colors across scenarios.
export const factionColors: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(heraldry).map(([name, [color]]) => [name, color]),
);

export function FactionEmblem({ factionId, name, size = 24 }: { factionId: string | null; name: string; size?: number }) {
  const [color, symbol] = factionId && Object.hasOwn(heraldry, name) ? heraldry[name as keyof typeof heraldry] : heraldry.中立;
  return <svg className="faction-emblem" viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={`${name}徽记`}>
    <path d="M2 2H22V14L17 19L12 23L7 19L2 14Z" fill="#19263a" stroke={color} />
    <path d={symbol} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
