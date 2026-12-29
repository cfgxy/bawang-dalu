import { evaluateCityDefensePower, monthlyCityConsumption } from '@bawang-dalu/core-sim';
import type { SimEvent, State } from '@bawang-dalu/core-sim';
import { factionName, narrate } from './labels.js';
import { neighborId } from './strategicMap.js';

const diplomacyAndPersonnel = new Set(['event-prisoner-captured', 'event-prisoner-persuaded', 'event-prisoner-persuade-failed',
  'event-prisoner-released', 'event-prisoner-dismissed', 'event-truce-agreed', 'event-truce-expired',
  'event-ruler-succession', 'event-faction-surrendered', 'event-faction-eliminated', 'event-loyalty-unrest']);
const economyEvents = new Set(['event-seasonal-harvest', 'event-food-shortage']);

export function buildMonthlyBriefing(state: State, eventLog: readonly SimEvent[]) {
  const player = state.factions.find(({ player }) => player);
  const playerId = player?.id;
  const owned = state.cities.filter((city) => city.factionId === playerId);
  const officers = state.officers.filter((officer) => officer.factionId === playerId && (officer.status === 'stationed' || officer.status === 'on-expedition'));
  let opening = -1, previousOpening = -1;
  for (let i = eventLog.length - 1; i >= 0; i--) if (eventLog[i]?.type === 'event-month-open') {
    if (opening < 0) opening = i;
    else { previousOpening = i; break; }
  }
  // At a month opening, report the interval just closed; before the first opening report events so far.
  const interval = eventLog.slice(previousOpening + 1, opening < 0 ? undefined : opening);
  const undone = new Set(eventLog.filter(({ type }) => type === 'event-undo-accepted').map(({ step }) => step - 1));
  const events = interval.filter(({ type, step }) => type !== 'event-command-commit' || !undone.has(step));
  const involvesPlayer = (entry: SimEvent) => !!playerId && [entry.attackerFactionId, entry.defenderFactionId, entry.factionId, entry.toFactionId].includes(playerId);
  const knownBattle = (entry: SimEvent) => typeof entry.attackerFactionId === 'string' && (entry.defenderFactionId === null || typeof entry.defenderFactionId === 'string');
  const settlements = events.filter(({ type }) => type === 'event-battle-settlement');
  const playerBattle = events.some((entry) => (entry.type === 'event-battle-encounter' || entry.type === 'event-battle-settlement') && involvesPlayer(entry));
  const byPlayer = (a: SimEvent, b: SimEvent) => Number(involvesPlayer(b)) - Number(involvesPlayer(a));
  const changes = events.filter((entry) => entry.type === 'event-faction-surrendered'
    || entry.type === 'event-battle-settlement' && entry.attackerWon === true).sort(byPlayer);
  const territory = changes.flatMap((entry) => {
    const cityIds = entry.type === 'event-faction-surrendered' && Array.isArray(entry.cityIds) ? entry.cityIds : [entry.targetCityId];
    const factionId = entry.type === 'event-faction-surrendered' ? entry.toFactionId : entry.attackerFactionId;
    const name = factionName(state, typeof factionId === 'string' ? factionId : null);
    const cities = state.cities.filter(({ id }) => cityIds.includes(id));
    return cities.length ? cities.map((city) => `${name}接掌${city.name}。`) : [narrate(entry, state)];
  });
  const background = settlements.filter((entry) => knownBattle(entry) && !involvesPlayer(entry));
  const peopleAndDiplomacy = events.filter((entry) => diplomacyAndPersonnel.has(entry.type)
    || economyEvents.has(entry.type)
    || (entry.type === 'event-command-commit' && entry.command === 'recruitOfficer'))
    .sort(byPlayer);
  const local = (id: string) => state.cities.find((city) => city.id === id);
  const border = owned.flatMap((city) => state.edges.flatMap((edge) => {
    const id = neighborId(edge, city.id);
    const neighbor = id ? local(id) : undefined;
    return neighbor && neighbor.factionId !== playerId ? [{ from: city, to: neighbor, edge }] : [];
  }));
  const hungry = owned.filter((city) => city.food < 2 * monthlyCityConsumption(state, city));
  const weak = owned.filter((city) => city.garrison < 100 || !city.stationedOfficers.length);
  const threats = border.filter(({ to }) => to.factionId && !state.diplomacy.some((relation) => relation.status === 'truce'
    && playerId && relation.factionIds.includes(playerId) && relation.factionIds.includes(to.factionId!)))
    .sort((a, b) => (evaluateCityDefensePower(state, b.to, b.edge.routeKind) - evaluateCityDefensePower(state, b.from))
      - (evaluateCityDefensePower(state, a.to, a.edge.routeKind) - evaluateCityDefensePower(state, a.from)));
  const available = state.officers.filter((officer) => officer.status === 'inactive' && officer.factionId === null && officer.discovered && (officer.availableFromYear ?? 0) <= state.year)
    .sort((a, b) => (b.baseAttributes.politics ?? 0) - (a.baseAttributes.politics ?? 0)).slice(0, 3);
  const names = (cities: { name: string }[]) => cities.map(({ name }) => name).join('、');
  const seat = owned.find((city) => city.stationedOfficers.includes(player?.rulerOfficerId ?? '')) ?? owned[0];
  const neutral = border.find(({ to }) => to.factionId === null);
  const progress = (done: boolean) => done ? '已达成' : '进行中';
  const recent = eventLog.slice((opening < 0 ? -1 : previousOpening) + 1).filter((entry) => !undone.has(entry.step));
  const recruited = recent.some((entry) => entry.type === 'event-officer-recruited' && (entry.factionId === playerId || owned.some((city) => city.id === entry.cityId)));
  const expansion = recent.some((entry) => entry.type === 'event-dispatch-departure' && entry.defenderFactionId === null && entry.attackerFactionId === playerId);
  const seasonal = events.filter(({ type }) => type === 'event-seasonal-harvest').length;
  const shortages = events.filter(({ type }) => type === 'event-food-shortage').length;
  const unrest = events.filter(({ type }) => type === 'event-loyalty-unrest').length;
  const economySummary = seasonal || shortages || unrest
    ? `季收 ${seasonal} 次，缺粮 ${shortages} 城次，忠心动荡 ${unrest} 人次。`
    : '本期无季收、缺粮或忠心动荡。';
  return {
    count: new Set([...changes, ...background, ...peopleAndDiplomacy]).size,
    conclusion: `${state.year} 年 ${state.month + 1} 月 · ${player?.name ?? '玩家'}掌 ${owned.length} 城、领 ${officers.length} 将。${playerBattle ? '本期经历了本方战斗。' : '本期未见本方战斗。'}${economySummary}`,
    territory, battles: background.map((entry) => narrate(entry, state)), politics: peopleAndDiplomacy.map((entry) => narrate(entry, state)),
    risks: [
      hungry.length ? `粮草不足两月：${names(hungry)}。` : '己方暂无缺粮城。',
      threats.length ? `边境相接：${threats.slice(0, 3).map(({ from, to }) => `${from.name}邻接${to.name}`).join('、')}。` : '暂无未停战的邻敌。',
      weak.length ? `空城或守军不足百人：${names(weak)}。` : '暂无空城或守军不足百人的城池。',
      available.length ? `在野名贤：${names(available)}。招募需己方城池留有驻将空位（常规登庸上限六位，劝降俘虏上限四位），并耗一令。` : '当前无可荐在野名贤。',
    ],
    suggestions: [
      ...(seat ? [{ text: `整备${seat.name}：留足两月粮草、百名守军与四十城防。`, status: progress(!hungry.includes(seat) && seat.garrison >= 100 && seat.defense >= 40) }] : []),
      ...(available.length || recruited ? [{ text: '招募一名在野贤士。', status: progress(recruited) }] : []),
      ...(neutral || expansion ? [{ text: neutral ? `观察${neutral.from.name}附近的${neutral.to.name}，比较路况与守军。` : '已向相邻无主城派军。', status: progress(expansion) }] : []),
    ],
  };
}

export type Briefing = ReturnType<typeof buildMonthlyBriefing>;
