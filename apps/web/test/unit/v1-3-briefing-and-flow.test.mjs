import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { stepAiOnce } from '@bawang-dalu/core-sim';
import { startSession, runCommand, isPlayerBattle, runAiUntilPlayer, runAi } from '../../build/test/controller.js';
import { buildMonthlyBriefing } from '../../build/test/briefing.js';
import { MonthlyBriefing } from '../../build/test/MonthlyBriefing.js';

const options = { scenarioId: 'national-campaign' };
const start = () => startSession('modernized', 1, options);
const end = { type: 'endFactionTurn', factionId: 'faction-001' };
const march = { type: 'dispatchExpedition', factionId: 'faction-001', sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001' };

test('national progression stops on player control, settles unrelated battles, and preserves exact replay', () => {
  const initial = start();
  assert.equal(isPlayerBattle(initial.state), false);
  const attack = runCommand(initial, march);
  assert.equal(isPlayerBattle(attack.state), true);
  assert.strictEqual(runAiUntilPlayer(attack), attack);
  const handingOff = runCommand(initial, end);
  const automatic = runAiUntilPlayer(handingOff);
  assert.equal(automatic.state.month, 1);
  assert.equal(automatic.state.activeFactionId, 'faction-001');
  assert.equal(automatic.state.battle, null);
  const settlements = automatic.eventLog.filter(({ type }) => type === 'event-battle-settlement');
  assert.ok(settlements.length > 0);
  assert.ok(settlements.every(({ attackerFactionId, defenderFactionId }) => ![attackerFactionId, defenderFactionId].includes('faction-001')));
  const scripted = automatic.commands.slice(1).reduce((session, command) => runCommand(session, command), handingOff);
  assert.deepEqual(automatic, scripted);
  let manual = handingOff;
  for (let guard = 0; manual.state.month < 1 && guard < 100; guard++) {
    const wouldBattle = Boolean(stepAiOnce(manual.state).state.battle);
    const next = runAi(manual, 'step');
    if (wouldBattle) assert.ok(next.commands.length > manual.commands.length + 1);
    assert.equal(next.state.battle, null);
    manual = next;
  }
  assert.deepEqual(manual, automatic);
});

test('an unrelated duel is resolved in the same AI click, but an involved duel is not', () => {
  let session = runCommand(start(), end);
  const attacker = session.state.activeFactionId;
  const from = session.state.cities.find(({ id }) => id === 'city-006');
  assert.equal(from.factionId, attacker);
  session = runCommand(session, { ...march, factionId: attacker, sourceCityId: from.id, targetCityId: 'city-021', commanderId: from.stationedOfficers[0] });
  assert.equal(isPlayerBattle(session.state), false);
  session.state.battle.units[1].x = 1;
  session = runCommand(session, { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
  assert.ok(session.state.battle.pendingDuel);
  const collapsed = runAi(session, 'turn');
  assert.equal(collapsed.state.battle, null);
  assert.ok(collapsed.eventLog.some(({ type }) => type === 'event-duel-outcome' || type === 'event-duel-action'));
  assert.ok(collapsed.eventLog.some(({ type }) => type === 'event-battle-settlement'));

  let human = runCommand(start(), { ...march, targetCityId: 'city-022' });
  human.state.battle.units[1].x = 1;
  const humanDefender = human.state.battle.units[1].officerId;
  human.state.officers.find(({ id }) => id === humanDefender).baseAttributes.martial = 60;
  human = runCommand(human, { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
  assert.equal(isPlayerBattle(human.state), true);
  assert.equal(runAiUntilPlayer(human).state.battle.pendingDuel?.challengerUnitId, 'unit-attacker');
  human.state.factions[0].player = false;
  human.state.factions.find(({ id }) => id === 'faction-006').player = true;
  assert.equal(isPlayerBattle(human.state), true, 'also identifies the player as defender');
});

test('briefing renders six sections, player-first territory, 5-row overflow and localized safe fallbacks', () => {
  const { state } = start();
  state.month = 1;
  const battle = { type: 'event-battle-settlement', attackerWon: true, attackerFactionId: 'faction-002', defenderFactionId: null,
    attackerLosses: 27, defenderLosses: 35, gateDefenseRemaining: 5, sourceCityId: 'city-005', targetCityId: 'city-004' };
  const rows = [
    ...Array.from({ length: 7 }, (_, i) => ({ ...battle, step: i + 1 })),
    { ...battle, attackerFactionId: 'faction-001', targetCityId: 'city-020', step: 8 },
    { type: 'event-command-commit', command: 'recruitOfficer', factionId: 'faction-001', cityId: 'city-002', officerId: 'officer-061', step: 9 },
    { type: 'event-battle-settlement', step: 10, attackerWon: false },
    { type: 'event-month-open', step: 11, month: 1 },
  ];
  const before = structuredClone([state, rows]);
  const briefing = buildMonthlyBriefing(state, rows);
  assert.equal(briefing.battles.length, 7);
  assert.equal(briefing.territory.length, 8);
  assert.match(briefing.territory[0], /汉中/);
  assert.match(briefing.conclusion, /200 年 2 月.*本方战斗/);
  assert.match(briefing.battles[0], /濮阳.*攻方损兵 27 人.*守方损兵 35 人.*剩余城防 5/);
  assert.ok(briefing.suggestions.some(({ text, status }) => text.includes('招募') && status === '已达成'));
  assert.ok(briefing.suggestions.length <= 3);
  assert.deepEqual([state, rows], before);
  const html = renderToStaticMarkup(createElement(MonthlyBriefing, { briefing }));
  for (const label of ['本月结论', '领土变化', '关键战报', '政治与人事', '玩家风险', '下月建议', '展开其余 2 项', '展开其余 3 项']) assert.ok(html.includes(label));
  assert.equal((html.match(/<section>/g) ?? []).length, 6);
  assert.doesNotMatch(html, /event-[a-z-]+|faction-\d+|city-\d+|officer-\d+|tactic-[a-z-]+|recruitOfficer/);
});
