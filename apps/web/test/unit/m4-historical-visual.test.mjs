import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame } from '@bawang-dalu/core-sim';
import { FactionEmblem, factionColors } from '../../build/test/assets/FactionEmblem.js';
import { OfficerPortrait } from '../../build/test/assets/OfficerPortrait.js';
import { buildOfficerPortraitSpec, officerPortraitSignature } from '../../build/test/assets/portraitModel.js';
import { narrate } from '../../build/test/labels.js';

const national = createGame('classic', 1, { scenarioId: 'national-campaign' });
const teaching = createGame('classic', 1);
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
  const reused = { factionId: 'faction-002', name: teaching.factions[1].name };
  assert.match(render(FactionEmblem, reused), /data-banner="pei"/);
});

test('portrait signatures stay deterministic and unique, and all twenty named portraits have distinct visual motifs', () => {
  for (const [state, count] of [[national, 96], [teaching, 12]]) {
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
    assert.ok(full.includes(`data-portrait-motif="${motif}"`), name);
    assert.doesNotMatch(render(OfficerPortrait, { officer, size: 28 }), /data-portrait-motif/);
  }
  assert.equal(archetypes.size, 6);
});

test('campaign reports retain Chinese outcome hooks without emitting raw event fields', () => {
  const outcomes = [
    ['event-dispatch-departure', {}, '鼓角齐鸣'], ['event-battle-encounter', { battleType: 'siege' }, '攻城战开始'],
    ['event-attack-resolve', { damage: 18 }, '18 点伤害'], ['event-tactic-resolve', { success: true, tacticId: 'tactic-fire', damage: 8 }, '火计奏效'],
    ['event-tactic-resolve', { success: false }, '计谋未能奏效'], ['event-duel-offer', {}, '搦战'],
    ['event-duel-outcome', { result: 'declined' }, '已拒绝单挑'], ['event-battle-settlement', { attackerWon: true }, '进攻方占领目标'],
    ['event-truce-agreed', { factionId: 'faction-001', targetFactionId: 'faction-002', durationMonths: 3 }, '停战 3 月'],
    ['event-faction-surrendered', { factionId: 'faction-002' }, '已投降'], ['event-upgrade-unlock', { officerId: 'officer-001' }, '曹操已升级'],
  ];
  for (const [type, payload, expected] of outcomes) {
    const report = narrate({ step: 7, type, ...payload }, national);
    assert.ok(report.includes(expected), report);
    assert.doesNotMatch(report, /[A-Za-z\u3040-\u30ff]|\u5360\u4f4d/);
  }
});
