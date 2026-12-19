const heraldry = {
  '琥隼庭': ['#f1b969', 'M3 8L9 10L12 5L15 10L21 8L17 14L12 18L7 14Z'],
  '澜帔盟': ['#76d8e9', 'M3 10Q7 4 12 10T21 10M4 15Q8 9 12 15T20 15'],
  '柯镜卫': ['#a8db8e', 'M12 4L19 12L12 20L5 12ZM8 12H16M12 8V16'],
  '暄陶旗': ['#ff9384', 'M7 5H17M7 8Q9 10 6 13Q5 19 12 20Q19 19 18 13Q15 10 17 8Z'],
  '湛绫舫': ['#b4a4ff', 'M12 4V16M12 6L5 14H12M13 8L18 14H13M3 16H21L17 20H7Z'],
  '朔砚营': ['#a4c6ee', 'M5 14H19L17 19H7ZM12 4V11M8 6L16 10M16 6L8 10'],
  '苍岚军': ['#68ccff', 'M3 16L9 7L12 12L15 5L21 16ZM6 19H18'],
  '玄岳军': ['#ffbc68', 'M4 19V10H8V6H16V10H20V19ZM9 19V14H15V19'],
  '中立': ['#ddd7ce', 'M12 5L19 12L12 19L5 12ZM10 12H14'],
} as const;

// A faction ID is scenario-local; its name disambiguates the two campaigns.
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
