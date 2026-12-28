import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createGame, previewCommandRepeatability } from '@bawang-dalu/core-sim';
import { NewGame } from '../../build/test/GameGuide.js';
import { StrategicMap } from '../../build/test/StrategicMap.js';
import { ResultCard } from '../../build/test/ResultCard.js';

const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));

test('new game is a two-step ruler and confirmation flow with no version or scenario switcher', () => {
  const base = { seed: '1', seedValid: true, mode: 'modernized', step: 1, playerFactionId: 'faction-001', onFaction() {}, onStep() {}, onBackTitle() {}, onGameRules() {}, onSeed() {}, onMode() {}, onOpen() {}, onStart() {} };
  const ruler = render(NewGame, base);
  assert.match(ruler, /壹 择主/);
  assert.match(ruler, /data-testid="newgame-atlas"/);
  assert.doesNotMatch(ruler, /scenario-national-campaign|ruleset-v3|five-city|中原初战|五城/);
  const confirm = render(NewGame, { ...base, step: 2, gameRules: { noAgingDeath: true, noBattleDeath: true, resourceTier: 'standard' } });
  assert.match(confirm, /data-testid="newgame-rules"/);
  assert.match(confirm, /data-testid="btn-start-game"/);
  assert.match(confirm, /贰 确认/);
  const source = readFileSync(new URL('../../src/GameGuide.tsx', import.meta.url), 'utf8');
  assert.match(source, /scenarioId: 'national-campaign', playerFactionId, gameRules/);
});
test('v3 atlas renders the four independent layer controls and keeps city coordinates outside season styling', () => {
  const state = createGame('classic', 1, { scenarioId: 'national-campaign' });
  const markup = render(StrategicMap, { state, selectedCity: 'city-001', onCity() {}, locked: false, summaryHost: null });
  assert.match(markup, /data-testid="atlas"/);
  for (const layer of ['factions', 'supply', 'forces', 'roads']) assert.match(markup, new RegExp(`data-testid="layer-${layer}" aria-pressed="true"`));
  for (const control of ['atlas-zoom-in', 'atlas-zoom-out', 'atlas-fit', 'atlas-locate']) assert.ok(markup.includes(`data-testid="${control}"`));
  assert.match(markup, /data-season="spring"/);
  assert.match(markup, /data-testid="city-btn-city-001"[^>]*style="left:[^;]+;top:[^;]+/);
  const mapSource = readFileSync(new URL('../../src/strategicMap.ts', import.meta.url), 'utf8');
  assert.match(mapSource, /drawV3Atlas/);
  assert.doesNotMatch(mapSource, /isV3Ruleset|scenarioId ===/);
  assert.match(mapSource, /seasonColor/);
  const appSource = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
  assert.match(appSource, /data-active-dock=\{activeDock \?\? 'none'\}/);
  for (const key of ['domestic', 'personnel', 'military', 'diplomacy', 'intel']) assert.ok(appSource.includes(key));
});
test('repeat preview rejects commands outside the four atomic domestic commands', () => {
  const state = createGame('modernized', 1, { scenarioId: 'national-campaign' });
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
  const state = createGame('modernized', 2, { scenarioId: 'national-campaign' });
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
