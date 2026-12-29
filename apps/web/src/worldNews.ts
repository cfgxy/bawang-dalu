import type { SimEvent, State } from '@bawang-dalu/core-sim';
import { narrate } from './labels.js';

export type WorldArrow = { fromCityId: string; toCityId: string; factionId: string };
export type WorldNews = { arrows: WorldArrow[]; pulse?: { cityId: string; factionId: string }; summary: string; impact: string; focusCityId: string };

const field = (event: SimEvent, key: string): unknown => (event as unknown as Record<string, unknown>)[key];
const text = (event: SimEvent, key: string) => typeof field(event, key) === 'string' ? field(event, key) as string : '';
const involved = (event: SimEvent, factionId: string) => [text(event, 'attackerFactionId'), text(event, 'defenderFactionId'), text(event, 'factionId'), text(event, 'toFactionId')].includes(factionId);

export function extractTurnWorldNews(state: State, eventLog: readonly SimEvent[], previousEventIndex: number): WorldNews | null {
  const player = state.factions.find(({ player }) => player);
  if (!player) return null;
  const recent = eventLog.slice(Math.max(0, previousEventIndex));
  const attacks = recent.filter((event) => event.type === 'event-battle-encounter' && text(event, 'defenderFactionId') === player.id);
  const captures = recent.filter((event) => event.type === 'event-battle-settlement' && field(event, 'attackerWon') === true);
  const surrenders = recent.filter((event) => event.type === 'event-faction-surrendered');
  const truces = recent.filter((event) => event.type === 'event-truce-expired');
  const others = [...captures, ...surrenders, ...truces].filter((event) => !involved(event, player.id));
  const priority = attacks.length ? attacks : [...captures, ...surrenders, ...truces].filter((event) => {
    const target = text(event, 'targetCityId');
    return target && state.cities.some((city) => city.id === target && state.edges.some((edge) => edge.from === city.id || edge.to === city.id)
      && state.edges.some((edge) => edge.from === city.id || edge.to === city.id) && (city.factionId === player.id || event.type === 'event-battle-settlement'));
  }).sort((a, b) => Number(b.type === 'event-faction-surrendered') - Number(a.type === 'event-faction-surrendered'));
  const seen = new Set<string>();
  const chosen = [...priority, ...others].filter((event) => {
    const key = `${event.type}:${text(event, 'targetCityId') || text(event, 'cityId')}:${text(event, 'attackerFactionId') || text(event, 'factionId')}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 2);
  if (!chosen.length) return null;
  const arrows: WorldArrow[] = [];
  let pulse: WorldNews['pulse'];
  for (const event of chosen) {
    const toCityId = text(event, 'targetCityId') || text(event, 'cityId');
    const factionId = text(event, 'attackerFactionId') || text(event, 'toFactionId') || text(event, 'factionId');
    const requestedFrom = text(event, 'sourceCityId') || text(event, 'fromCityId');
    const fromCityId = requestedFrom && state.edges.some((edge) => edge.from === requestedFrom && edge.to === toCityId || edge.to === requestedFrom && edge.from === toCityId)
      ? requestedFrom : (() => { const edge = state.edges.find((item) => item.from === toCityId || item.to === toCityId); return edge ? edge.from === toCityId ? edge.to : edge.from : ''; })();
    if (toCityId && factionId && fromCityId && fromCityId !== toCityId) {
      const edge = state.edges.find((item) => item.from === fromCityId && item.to === toCityId || item.to === fromCityId && item.from === toCityId);
      if (edge) arrows.push({ fromCityId, toCityId, factionId });
    }
    if (!pulse && toCityId && (event.type === 'event-battle-settlement' && field(event, 'attackerWon') === true || event.type === 'event-faction-surrendered')) pulse = { cityId: toCityId, factionId };
  }
  const focusCityId = text(chosen[0]!, 'targetCityId') || text(chosen[0]!, 'cityId') || state.cities[0]?.id || '';
  const cityName = (id: string) => state.cities.find((city) => city.id === id)?.name ?? '城池';
  const factionName = (id: string) => {
    const faction = state.factions.find((item) => item.id === id);
    return state.officers.find((item) => item.id === faction?.rulerOfficerId)?.name ?? faction?.name ?? '诸侯';
  };
  const shortTitle = (event: SimEvent) => {
    const targetCityId = text(event, 'targetCityId') || text(event, 'cityId');
    const attackerId = text(event, 'attackerFactionId') || text(event, 'toFactionId') || text(event, 'factionId');
    if (event.type === 'event-battle-encounter') return `${factionName(text(event, 'attackerFactionId'))}进逼${cityName(targetCityId)}！`;
    if (event.type === 'event-battle-settlement' && field(event, 'attackerWon') === true) return `${factionName(text(event, 'attackerFactionId'))}攻克${cityName(targetCityId)}`;
    if (event.type === 'event-faction-surrendered') return `${factionName(text(event, 'factionId'))}降于${factionName(text(event, 'toFactionId'))}`;
    if (event.type === 'event-truce-expired') {
      const otherId = (field(event, 'factionIds') as string[] | undefined)?.find((id) => id !== player.id) ?? '';
      return `与${factionName(otherId)}停战期满`;
    }
    return `${factionName(attackerId)}于${cityName(targetCityId)}有变`;
  };
  const summary = chosen.map(shortTitle).join(' · ');
  const impact = attacks.length ? '边境已受袭，先核验驻军与补给。' : '天下局势改变，留意相邻城池与兵力调度。';
  return { arrows: arrows.slice(0, 2), ...(pulse ? { pulse } : {}), summary, impact, focusCityId };
}

export type ChronicleMonth = { label: string; events: string[] };
export function buildRecentChronicle(state: State, eventLog: readonly SimEvent[], maxMonths = 3): ChronicleMonth[] {
  const starts = eventLog.reduce<number[]>((indices, event, index) => event.type === 'event-month-open' ? [...indices, index] : indices, []);
  const groups = starts.slice(-Math.max(1, maxMonths)).map((start, i, selected) => {
    const end = selected[i + 1] ?? eventLog.length;
    const monthEvents = eventLog.slice(start, end).filter((event) => ['event-battle-settlement', 'event-faction-surrendered', 'event-faction-eliminated', 'event-truce-agreed', 'event-truce-expired', 'event-officer-recruited', 'event-seasonal-harvest'].includes(event.type));
    const opening = eventLog[start]!;
    const year = typeof field(opening, 'year') === 'number' ? field(opening, 'year') : state.year;
    const month = typeof field(opening, 'month') === 'number' ? Number(field(opening, 'month')) + 1 : state.month + 1;
    return { label: `${year} 年 ${month} 月`, events: monthEvents.map((event) => narrate(event, state)) };
  });
  if (!groups.length) return [{ label: `${state.year} 年 ${state.month + 1} 月`, events: eventLog.slice(-40).filter((event) => ['event-battle-settlement', 'event-faction-surrendered', 'event-truce-agreed', 'event-truce-expired', 'event-officer-recruited', 'event-seasonal-harvest'].includes(event.type)).map((event) => narrate(event, state)) }];
  return groups.reverse();
}
