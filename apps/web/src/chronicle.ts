import type { SimEvent, State } from '@bawang-dalu/core-sim';
import type { Ending } from './controller.js';
import { factionName, narrate } from './labels.js';

export type EndingChronicle = { title: string; milestones: string[]; ending: Ending };
const value = (event: SimEvent, key: string): unknown => (event as unknown as Record<string, unknown>)[key];
const id = (event: SimEvent, key: string) => typeof value(event, key) === 'string' ? value(event, key) as string : '';

export function buildEndingChronicle(state: State, eventLog: readonly SimEvent[], ending: Ending): EndingChronicle {
  const player = state.factions.find(({ player }) => player);
  const factionId = player?.id ?? state.activeFactionId;
  const milestones: string[] = [];
  const take = (line: string) => { if (line && !milestones.includes(line) && milestones.length < 5) milestones.push(line); };
  const wins = eventLog.filter((event) => event.type === 'event-battle-settlement' && event.attackerFactionId === factionId && event.attackerWon === true);
  const first = wins[0];
  if (first) {
    const city = state.cities.find(({ id: cityId }) => cityId === id(first, 'targetCityId'));
    take(city ? `首克${city.name}，打开扩张门户。` : narrate(first, state));
  }
  for (const event of eventLog) {
    if (event.type === 'event-officer-recruited' && event.factionId === factionId) {
      const officer = state.officers.find(({ id: officerId }) => officerId === id(event, 'officerId'));
      if (officer) take(`${officer.name}归心，加入麾下。`);
    }
    if (event.type === 'event-faction-eliminated' && event.factionId !== factionId) take(`${factionName(state, typeof event.factionId === 'string' ? event.factionId : null)}败亡，群雄格局再变。`);
    if (event.type === 'event-battle-settlement' && event.attackerFactionId === factionId && event.attackerWon === true && event !== first) take(narrate(event, state));
    if (event.type === 'event-faction-surrendered' && event.toFactionId === factionId) take('一方归降，天下版图归于一统。');
  }
  const ownCities = state.cities.filter(({ factionId: owner }) => owner === factionId);
  if (ending === 'defeat') {
    const empty = ownCities.find(({ garrison, stationedOfficers }) => garrison < 80 || !stationedOfficers.length);
    const hungry = ownCities.find(({ food }) => food < 60);
    if (hungry) take(`${hungry.name}粮草见底，补给线未能续上。`);
    else if (empty) take(`${empty.name}守备薄弱，空城与兵力不足留下破绽。`);
    else if (state.factions.find(({ id: faction }) => faction === factionId)?.commandsRemaining === 0) take('余令耗尽，错失了调整防线的时机。');
  }
  if (milestones.length >= 5) milestones.pop();
  take(ending === 'unification' ? '终局：一统九州，战事告终。' : '终局：最后的城池失守，霸业中断。');
  while (milestones.length < 3) milestones.splice(milestones.length - 1, 0, milestones.length === 1 ? '经营城池与调度将领，天下局势逐步改变。' : '诸侯并起，战与和交织推进。');
  return { title: ending === 'unification' ? '一统九州' : wins.length ? '威震中原' : '群雄饮恨', milestones, ending };
}

export function formatChronicleText(chronicle: EndingChronicle) {
  return [`汉末风云 · ${chronicle.title}`, '', ...chronicle.milestones.map((line, index) => `${String(index + 1).padStart(2, '0')}  ${line}`), ''].join('\n');
}
