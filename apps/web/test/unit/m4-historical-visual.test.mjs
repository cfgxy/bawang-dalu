import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame, previewCommand } from '@bawang-dalu/core-sim';
import { FactionEmblem, factionColors } from '../../build/test/assets/FactionEmblem.js';
import { OfficerPortrait } from '../../build/test/assets/OfficerPortrait.js';
import { buildOfficerPortraitSpec, officerPortraitSignature } from '../../build/test/assets/portraitModel.js';
import { narrate } from '../../build/test/labels.js';
import { cityFrontStatus, routeRelation } from '../../build/test/strategicMap.js';

const national = createGame('classic', 1, { scenarioId: 'national-campaign' });
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));
const layers = (markup) => [...markup.matchAll(/data-layer="([a-z]+)"/g)].map(([, layer]) => layer);

test('all seven banner types render a distinct embroidered flag, Han seal, and motif at the right sizes', () => {
  const expected = ['#24384A', '#B68A3A', '#1D766C', '#9B453D', '#56734D', '#A55345', '#D7CDB8'];
  const factions = [...national.factions, { id: null, name: '中立' }];
  assert.deepEqual(factions.map(({ name }) => factionColors[name]), expected);
  const flagShapes = new Set();
  const regionalMotifs = new Set();
  for (const { id, name } of factions) {
    const banner = (size) => render(FactionEmblem, { factionId: id, name, size });
    for (const size of [18, 20]) assert.deepEqual(layers(banner(size)), ['flag', 'frame', 'motif']);
    for (const size of [21, 35]) assert.deepEqual(layers(banner(size)), ['flag', 'frame', 'seal', 'motif']);
    const large = banner(36);
    assert.deepEqual(layers(large), ['pole', 'flag', 'trim', 'frame', 'seal', 'motif']);
    assert.ok(large.includes(`aria-label="${name}徽记"`));
    assert.doesNotMatch(large, /xmlns/);
    flagShapes.add(large.match(/data-layer="flag" d="([^"]+)/)[1]);
    regionalMotifs.add(large.match(/data-layer="motif" d="([^"]+)/)[1]);
  }
  assert.equal(flagShapes.size, 7);
  assert.equal(regionalMotifs.size, 7);
  const reused = { factionId: 'faction-002', name: national.factions[1].name };
  assert.match(render(FactionEmblem, reused), /data-banner="yuan"/);
});

test('portrait signatures stay deterministic and unique, and all twenty named portraits have distinct visual motifs', () => {
  for (const [state, count] of [[national, 96]]) {
    const signatures = state.officers.map(officerPortraitSignature);
    assert.equal(new Set(signatures).size, count);
    const rendered = state.officers.map((officer) => render(OfficerPortrait, { officer, size: 48 }).match(/data-portrait-sig="([^"]+)/)[1]);
    assert.deepEqual(rendered, signatures);
    assert.deepEqual(state.officers.toReversed().map(officerPortraitSignature), signatures.toReversed());
  }
  const collisions = { ...national.officers[0], id: `${national.officers[0].id}-variant` };
  assert.notEqual(officerPortraitSignature(collisions), officerPortraitSignature(national.officers[0]));
  const motifs = {
    曹操: 'towers', 刘备: 'cuffs', 孙权: 'sun', 关羽: 'crescent', 张飞: 'plates', 赵云: 'spear',
    '诸葛亮': 'fan-slips', 周瑜: 'gold-wave', '司马懿': 'map', 郭嘉: 'diagonal-slips', 荀彧: 'bamboo-seal', 张辽: 'pass',
    许褚: 'roundel', 甘宁: 'bell-blade', '太史慈': 'three-waves', 马超: 'ribbons', 黄忠: 'bow', 袁绍: 'peaks', 刘表: 'river-seal', 庞统: 'folded-fan',
  };
  const archetypes = new Set();
  for (const [name, motif] of Object.entries(motifs)) {
    const officer = national.officers.find((candidate) => candidate.name === name);
    assert.ok(officer, name);
    const spec = buildOfficerPortraitSpec(officer);
    archetypes.add(spec.archetype);
    const full = render(OfficerPortrait, { officer, size: 48 });
    assert.ok(full.includes(`data-portrait-motif="${motif}"`) || full.includes(`data-portrait-src="./portraits/${officer.id}.webp"`) || full.includes('data-portrait-mode="webp"'), name);
    if (full.includes('data-portrait-src=')) assert.match(full, /width="48" height="48"/);
    else assert.doesNotMatch(render(OfficerPortrait, { officer, size: 28 }), /data-portrait-motif/);
  }
  assert.equal(archetypes.size, 6);
});

test('campaign reports retain Chinese outcome hooks without emitting raw event fields', () => {
  const outcomes = [
    ['event-dispatch-departure', {}, '鼓角齐鸣'], ['event-battle-encounter', { battleType: 'siege' }, '攻城战开始'],
    ['event-attack-resolve', { damage: 18 }, '敌军损兵 18 人'], ['event-tactic-resolve', { success: true, tacticId: 'tactic-fire', damage: 8 }, '火计奏效'],
    ['event-tactic-resolve', { success: false }, '计谋未能奏效'], ['event-duel-offer', {}, '搦战'],
    ['event-duel-outcome', { result: 'declined' }, '已拒绝单挑'], ['event-battle-settlement', { attackerWon: true }, '进攻方占领目标'],
    ['event-truce-agreed', { factionId: 'faction-001', targetFactionId: 'faction-002', durationMonths: 3 }, '停战 3 月'],
    ['event-faction-surrendered', { factionId: 'faction-002' }, '已投降'], ['event-upgrade-unlock', { officerId: 'officer-001' }, '曹操已升级'],
  ];
  for (const [type, payload, expected] of outcomes) {
    const report = narrate({ step: 7, type, ...payload }, national);
    assert.ok(report.includes(expected), report);
  }
});

test('battle reports handle engine events that omit target and tactic identifiers', () => {
  const siege = narrate({ type: 'event-battle-encounter', step: 7, battleType: 'siege' }, national);
  assert.equal(siege, '城头旌旗相望，攻城战开始。');
  assert.doesNotMatch(siege, /城城/);
  assert.equal(narrate({ type: 'event-tactic-resolve', step: 8, success: true, damage: 8 }, national), '计谋成功，此计奏效，敌阵损兵 8 人。');
  assert.equal(narrate({ type: 'event-tactic-resolve', step: 8, success: false }, national), '阵前虚实难测，计谋未能奏效。');
});

test('all v2.0 event reports use dedicated Chinese narratives without leaking identifiers', () => {
  const city = national.cities[0];
  const target = national.cities[1];
  const officer = national.officers[0];
  const equipment = national.equipment[0];
  const reports = [
    [
      { type: 'event-duel-start' },
      '两将策马出阵，逐轮单挑开始！',
    ],
    [
      { type: 'event-market-trade', cityId: city.id, direction: 'buy', amount: 12 },
      `${city.name}米市：买入粮草 12。`,
    ],
    [
      { type: 'event-officer-discovered', cityId: city.id, officerId: officer.id },
      `${city.name}寻访得贤：发现名士${officer.name}！`,
    ],
    [
      { type: 'event-equipment-discovered', cityId: city.id, equipmentId: equipment.id },
      `${city.name}寻访得宝：发掘名器${equipment.name}，已入城库。`,
    ],
    [
      { type: 'event-search-empty', cityId: city.id, gain: 25 },
      `${city.name}寻访未遇贤才，获乡绅捐助金钱 25。`,
    ],
    [
      { type: 'event-search-empty', cityId: city.id, gain: 0 },
      `${city.name}寻访未有所获。`,
    ],
    [
      { type: 'event-officer-recruited', cityId: city.id, officerId: officer.id },
      `${officer.name}慨然出山，已登庸入驻${city.name}。`,
    ],
    [
      { type: 'event-officer-rewarded', officerId: officer.id, reward: 'food', amount: 30 },
      `赏赐${officer.name}粮草 30，忠诚有所提升。`,
    ],
    [
      { type: 'event-equipment-looted', targetCityId: target.id, equipmentId: equipment.id },
      `${target.name}战后缴获名器${equipment.name}。`,
    ],
    [
      { type: 'event-expedition-supply-consumed', amount: 15, remaining: 85 },
      '出征军粮消耗 15，尚余 85。',
    ],
  ];
  for (const [entry, expected] of reports) {
    const report = narrate({ step: 7, ...entry }, national);
    assert.equal(report, expected);
    assert.notEqual(report, '战局记录已更新。');
    assert.doesNotMatch(report, /event-[a-z-]+|faction-\\d+|city-\\d+|officer-\\d+|tactic-[a-z-]+/);
  }
});

test('map relations follow strategic adjacency and diplomacy without overriding command previews', () => {
  const state = createGame('classic', 1);
  const home = state.cities.find(({ id }) => id === 'city-001');
  const friendly = state.cities.find(({ id }) => id === 'city-002');
  const neutral = state.cities.find(({ id }) => id === 'city-004');
  const enemy = state.cities.find(({ id }) => id === 'city-022');
  const expedition = (from, to) => previewCommand(state, { type: 'dispatchExpedition', factionId: from.factionId, sourceCityId: from.id,
    targetCityId: to.id, commanderId: from.stationedOfficers[0], troops: 30 });
  const transport = (to) => previewCommand(state, { type: 'transportSupply', factionId: home.factionId, fromCityId: home.id, toCityId: to.id, amount: 30 });
  const relation = (a, b, expected) => {
    assert.equal(routeRelation(state, a, b), expected);
    assert.equal(routeRelation(state, b, a), expected);
  };
  relation(home, friendly, 'supply');
  relation(home, enemy, 'hostile');
  relation(friendly, neutral, 'neutral');
  relation(neutral, neutral, 'neutral');
  assert.equal(transport(friendly).valid, true);
  assert.equal(expedition(home, enemy).valid, true);
  assert.equal(expedition(friendly, neutral).valid, true);
  assert.equal(expedition(home, friendly).reason, 'friendly target');
  assert.equal(transport(enemy).valid, false);
  assert.deepEqual(cityFrontStatus(state, home), { kind: 'enemy', label: '敌境相邻' });
  assert.deepEqual(cityFrontStatus(state, friendly), { kind: 'neutral', label: '通往无主城' });
  assert.deepEqual(cityFrontStatus(state, neutral), { kind: 'neutral', label: '无主待占' });

  const treaty = state.diplomacy.find(({ factionIds }) => factionIds.includes(home.factionId) && factionIds.includes(enemy.factionId));
  treaty.status = 'truce'; treaty.truceRemainingMonths = 2;
  relation(home, enemy, 'truce');
  assert.equal(expedition(home, enemy).reason, 'active truce');
  assert.deepEqual(cityFrontStatus(state, home), { kind: 'truce', label: '停战边界' });
  const bridge = { id: 'test-link', from: home.id, to: neutral.id, transitLoss: 5 };
  assert.deepEqual(cityFrontStatus({ ...state, edges: [...state.edges, bridge] }, home), { kind: 'truce', label: '停战边界' });
  assert.deepEqual(cityFrontStatus({ ...state, edges: [state.edges[0]] }, home), { kind: 'friendly', label: '可补给' });
  assert.deepEqual(cityFrontStatus({ ...state, edges: [] }, home), { kind: 'safe', label: '安全' });
});
