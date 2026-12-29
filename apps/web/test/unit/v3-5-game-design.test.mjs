import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '@bawang-dalu/core-sim';
import { buildMonthlyBriefing } from '../../build/test/briefing.js';
import { buildEndingChronicle, formatChronicleText } from '../../build/test/chronicle.js';
import { buildRecentChronicle, extractTurnWorldNews } from '../../build/test/worldNews.js';

test('briefing hides undiscovered and future officers and uses actual recruitment events', () => {
  const state = createGame('modernized', 3, { scenarioId: 'national-campaign' });
  const own = state.factions.find((faction) => faction.player);
  const people = state.officers.filter((officer) => officer.status === 'inactive' && officer.factionId === null).slice(0, 3);
  for (const [index, officer] of people.entries()) { officer.discovered = index === 0; officer.availableFromYear = index === 1 ? state.year + 1 : state.year; }
  const eventLog = [{ type: 'event-officer-recruited', step: 1, factionId: own.id, cityId: state.cities.find((city) => city.factionId === own.id).id }];
  const briefing = buildMonthlyBriefing(state, eventLog);
  assert.match(briefing.risks.find((line) => line.includes('驻将空位')), /常规登庸上限六位，劝降俘虏上限四位/);
  assert.ok(briefing.suggestions.some((item) => item.text.includes('招募') && item.status === '已达成'));
});

test('world news prioritizes player attacks and caps route arrows and flag pulses', () => {
  const state = createGame('modernized', 4, { scenarioId: 'national-campaign' });
  const player = state.factions.find((faction) => faction.player);
  const events = [
    { type: 'event-battle-encounter', step: 1, attackerFactionId: 'faction-002', defenderFactionId: player.id, sourceCityId: 'city-005', targetCityId: 'city-001' },
    { type: 'event-battle-settlement', step: 1, attackerFactionId: 'faction-002', defenderFactionId: player.id, attackerWon: true, targetCityId: 'city-001', sourceCityId: 'city-005' },
    ...['city-004', 'city-006', 'city-007'].map((targetCityId, index) => ({ type: 'event-battle-settlement', step: index + 2, attackerFactionId: 'faction-002', defenderFactionId: null, attackerWon: true, targetCityId, sourceCityId: 'city-005' })),
  ];
  const news = extractTurnWorldNews(state, events, 0);
  assert.ok(news);
  assert.match(news.impact, /受袭/);
  assert.match(news.summary, /进逼/);
  assert.doesNotMatch(news.summary, /攻方损兵 0 人/);
  assert.ok(news.arrows.length <= 2);
  const territorial = extractTurnWorldNews(state, events.slice(2), 0);
  assert.ok(territorial?.pulse);
  assert.ok(territorial.arrows.length <= 2);
  const repeated = extractTurnWorldNews(state, [events[2], events[2]], 0);
  assert.equal(repeated?.summary.split(' · ').length, 1);
  assert.match(repeated.summary, /攻克/);
});

test('recent chronicle groups the newest months in reverse chronological order', () => {
  const state = createGame('modernized', 5, { scenarioId: 'national-campaign' });
  const rows = [1, 2, 3, 4].flatMap((month) => [{ type: 'event-month-open', step: month, year: 200, month: month - 1 }, { type: 'event-seasonal-harvest', step: month, factionId: 'faction-001' }]);
  const report = buildRecentChronicle(state, rows, 3);
  assert.equal(report.length, 3);
  assert.match(report[0].label, /4 月/);
  assert.ok(report.every((month) => month.events.length === 1));
});

test('ending chronicle has 3-5 milestones, a defeat diagnosis, and plain text export', () => {
  const state = createGame('modernized', 6, { scenarioId: 'national-campaign' });
  const player = state.factions.find((faction) => faction.player);
  const city = state.cities.find((item) => item.factionId === player.id);
  city.food = 0;
  const log = [{ type: 'event-battle-settlement', step: 1, attackerWon: true, attackerFactionId: player.id, defenderFactionId: null, sourceCityId: city.id, targetCityId: 'city-024' }];
  const chronicle = buildEndingChronicle(state, log, 'defeat');
  assert.ok(chronicle.milestones.length >= 3 && chronicle.milestones.length <= 5);
  assert.ok(chronicle.milestones.some((line) => line.includes('粮草见底')));
  assert.match(formatChronicleText(chronicle), /^汉末风云 · .*\n\n01  /);
});
