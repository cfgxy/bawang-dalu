import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame, previewCommandRepeatability, serializeSave, stateDigest, upgradeV2SaveToV3 } from '@bawang-dalu/core-sim';
import { NewGame } from '../../build/test/GameGuide.js';
import { StrategicMap } from '../../build/test/StrategicMap.js';
import { ResultCard } from '../../build/test/ResultCard.js';

const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));

test('new game defaults to v3-p2 for national campaign and routes five-city to v2', () => {
  const base = { seed: '1', seedValid: true, mode: 'modernized', scenario: 'national-campaign', ruleset: 'v3-p2', step: 1, playerFactionId: 'faction-001', onFaction() {}, onStep() {}, onBackTitle() {}, onGameRules() {}, onSeed() {}, onMode() {}, onScenario() {}, onRuleset() {}, onOpen() {}, onStart() {} };
  const national = render(NewGame, base);
  assert.match(national, /data-testid="ruleset-v3-p2" aria-pressed="true"/);
  assert.match(national, /data-testid="ruleset-v3-p1" aria-pressed="false"/);
  assert.match(national, /data-testid="ruleset-v2" aria-pressed="false"/);
  const confirm = render(NewGame, { ...base, step: 3, gameRules: { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' } });
  assert.match(confirm, /data-testid="newgame-rules"/);
  const source = readFileSync(new URL('../../src/GameGuide.tsx', import.meta.url), 'utf8');
  assert.match(source, /scenario === 'national-campaign' \? \{ playerFactionId, ruleset,/);
});

test('v3 atlas renders the four independent layer controls and keeps city coordinates outside season styling', () => {
  const state = createGame('classic', 1, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const markup = render(StrategicMap, { state, selectedCity: 'city-001', onCity() {}, locked: false, summaryHost: null });
  assert.match(markup, /data-testid="atlas"/);
  for (const layer of ['factions', 'supply', 'forces', 'roads']) assert.match(markup, new RegExp(`data-testid="layer-${layer}" aria-pressed="true"`));
  for (const control of ['atlas-zoom-in', 'atlas-zoom-out', 'atlas-fit', 'atlas-locate']) assert.ok(markup.includes(`data-testid="${control}"`));
  assert.match(markup, /data-season="spring"/);
  assert.match(markup, /data-testid="city-btn-city-001"[^>]*style="left:[^;]+;top:[^;]+/);
  const mapSource = readFileSync(new URL('../../src/strategicMap.ts', import.meta.url), 'utf8');
  assert.match(mapSource, /drawV3Atlas\(ctx, state, w, h, selectedCity, layers/);
  assert.match(mapSource, /state\.scenarioId === 'national-campaign' && isV3Ruleset\(state\.ruleset\)/);
  assert.match(mapSource, /const seasonColor: Record<StrategicSeason, string>/);
  assert.match(mapSource, /const x = nx \* w, y = ny \* h;/, 'v3 canvas city centers track DOM hit areas without a seasonal transform');
  const appSource = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(appSource, /data-active-dock=\{activeDock \?\? 'none'\}/);
  for (const key of ['domestic', 'personnel', 'military', 'diplomacy', 'intel']) assert.ok(appSource.includes(key));
});

test('repeat preview rejects commands outside the four atomic domestic commands', () => {
  const state = createGame('modernized', 1, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const cityId = state.cities.find((city) => city.factionId === state.activeFactionId).id;
  for (const type of ['developFarm', 'developCommerce', 'pacifyCity', 'buildDefense']) {
    const result = previewCommandRepeatability(state, { type, factionId: state.activeFactionId, cityId });
    assert.equal(typeof result.repeatable, 'boolean');
  }
  const excluded = previewCommandRepeatability(state, { type: 'tradeFood', factionId: state.activeFactionId, cityId, amount: 10, direction: 'buy' });
  assert.equal(excluded.repeatable, false);
  assert.match(excluded.reason, /outside the repeatable whitelist/);
});

test('result cards render six scene families and gate repeat versus reselect', () => {
  const state = createGame('modernized', 2, { scenarioId: 'national-campaign', ruleset: 'v3-p1' });
  const cityId = state.cities.find((city) => city.factionId === state.activeFactionId).id;
  const commands = [
    [{ type: 'developFarm', factionId: state.activeFactionId, cityId }, 'farm', true],
    [{ type: 'tradeFood', factionId: state.activeFactionId, cityId, amount: 10, direction: 'buy' }, 'market', false],
    [{ type: 'buildDefense', factionId: state.activeFactionId, cityId }, 'civic', true],
    [{ type: 'searchCity', factionId: state.activeFactionId, cityId, officerId: state.cities.find((city) => city.id === cityId).stationedOfficers[0] }, 'recruit', false],
    [{ type: 'levyTroops', factionId: state.activeFactionId, cityId, amount: 10 }, 'military', false],
    [{ type: 'sample' }, 'other', false],
  ];
  for (const [command, scene, repeatable] of commands) {
    const markup = render(ResultCard, { result: { command, before: state, after: state, step: 1 }, onCommand() {}, onReselect() {}, onDismiss() {} });
    assert.match(markup, new RegExp(`data-scene="${scene}"`));
    assert.equal(markup.includes('data-testid="repeat-command"'), repeatable);
    assert.equal(markup.includes('data-testid="reselect-command"'), !repeatable);
  }
});

test('v2 month-start saves upgrade to v3 and progressed saves are refused', () => {
  const initial = createGame('classic', 7, { scenarioId: 'national-campaign' });
  const upgraded = JSON.parse(upgradeV2SaveToV3(serializeSave(initial)));
  assert.equal(upgraded.saveVersion, 3);
  assert.equal(upgraded.state.ruleset, 'v3-p1');
  const progressed = JSON.parse(serializeSave(initial));
  progressed.state.lastRestorePoint = { ...progressed.state.lastRestorePoint, kind: 'command' };
  progressed.stateDigest = stateDigest(progressed.state);
  assert.throws(() => upgradeV2SaveToV3(progressed), /month-start/);
});
