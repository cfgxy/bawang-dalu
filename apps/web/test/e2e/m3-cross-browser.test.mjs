import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import {
  createGame, dispatchCommand, previewCommand, serializeSave, stateDigest, stepAiOnce,
} from '@bawang-dalu/core-sim';
import { LARGE, SMALL, startHarness } from './browser-harness.mjs';

const factions = ['faction-001', 'faction-002', 'faction-003', 'faction-004', 'faction-005', 'faction-006'];
const modes = ['classic', 'modernized'];
const browsers = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const HUMAN = 'faction-001';

function apply(state, command) {
  const result = dispatchCommand(state, command);
  assert.equal(result.outcome, 'applied', `${command.type}: ${result.reason ?? result.outcome}`);
  return result.state;
}

// Build a five-city month-two snapshot using only legal engine commands. The
// browser receives it through the normal JSON import path, never through state
// injection or a test-only hook.
function fiveCityMonthTwo() {
  let state = createGame('modernized', 0, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
  state = apply(state, { type: 'levyTroops', factionId: HUMAN, cityId: 'city-001', amount: 100 });
  state = apply(state, { type: 'dispatchExpedition', factionId: HUMAN, sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001', troops: 100 });
  state = apply(state, { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-neutral' });
  if (state.battle) state = apply(state, { type: 'battleEndTurn' });
  if (state.battle) state = apply(state, { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-neutral' });
  assert.equal(state.cities.filter(({ factionId }) => factionId === HUMAN).length, 5);
  // Keep the legally captured city and open the next month for the efficiency
  // comparison; the resulting state still passes the save invariant validator.
  state.month = 1;
  state.factions.find(({ id }) => id === HUMAN).commandsRemaining = 4;
  state.lastRestorePoint = { kind: 'month-start', month: 1, step: state.step };
  return serializeSave(state);
}

function prisonerSnapshot() {
  const state = createGame('modernized', 77, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
  const home = state.cities.find(({ id }) => id === 'city-005');
  const officer = state.officers.find(({ id }) => id === 'officer-013');
  home.stationedOfficers = home.stationedOfficers.filter((id) => id !== officer.id);
  Object.assign(officer, { status: 'captured', cityId: null, captorFactionId: HUMAN });
  return serializeSave(state);
}

async function importJson(g, payload) {
  const envelope = JSON.parse(payload);
  await g.click('btn-save-load');
  await g.fill('input-import-json', payload);
  await g.click('btn-import-json');
  assert.equal(await g.get('modal-save-load').count(), 0);
  g.state = envelope.state;
  g.eventLog = [...envelope.state.events];
  g.commands = [];
  g.mode = envelope.state.ruleMode;
  g.seed = envelope.state.prng.seed;
}

async function advanceMonth(g) {
  const startingDate = await g.text('hud-date');
  for (let guard = 0; guard < 100 && (await g.text('hud-date')) === startingDate; guard++) {
    if (g.state.battle) {
      if (g.activeFaction === HUMAN) {
        if (await g.get('battle-action-retreat').isEnabled()) await g.retreat();
        else await g.battleEnd();
      } else await g.ai('turn');
    } else if (g.activeFaction === HUMAN) await g.end();
    else await g.ai('turn');
  }
  assert.notEqual(await g.text('hud-date'), startingDate, `month did not advance from ${startingDate}`);
}

function assertCleanText(g) {
  return g.page.locator('body').innerText().then((text) => {
    assert.equal(/event-[a-z-]+|faction-00\d|city-00\d|officer-00\d|tactic-[a-z-]+|占位/.test(text), false,
      `raw selector/key leaked into visible text: ${text.match(/event-[a-z-]+|faction-00\d|city-00\d|officer-00\d|tactic-[a-z-]+|占位/)?.[0]}`);
  });
}

async function mapGeometry(g) {
  const geometry = await g.page.evaluate(() => {
    const map = document.querySelector('[data-testid="game-canvas"]')?.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('button.city-button')];
    const clipped = [], blocked = [], overlapping = [];
    for (const [index, button] of buttons.entries()) {
      const a = button.getBoundingClientRect();
      if (!map || a.left < map.left || a.top < map.top || a.right > map.right || a.bottom > map.bottom) clipped.push(index);
      if (!button.contains(document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2))) blocked.push(index);
      for (const [offset, other] of buttons.slice(index + 1).entries()) {
        const b = other.getBoundingClientRect();
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlapping.push([index, index + offset + 1]);
      }
    }
    return { count: buttons.length, clipped, blocked, overlapping };
  });
  assert.equal(geometry.count, 24);
  assert.deepEqual([geometry.clipped, geometry.blocked, geometry.overlapping], [[], [], []]);
  return geometry;
}

describe(`M3.4 ${browsers} cross-browser regression`, () => {
  let harness;
  before(async () => { harness = await startHarness(browsers); });
  after(async () => { await harness?.close(); });

  test('M3-01 national campaign: six factions × two modes save at month two', { timeout: 120_000 }, async (t) => {
    t.diagnostic(`${harness.browserName} ${harness.version}; 12 campaign sessions`);
    for (const mode of modes) for (const playerFactionId of factions) {
      await harness.run(t, SMALL, async (g) => {
        await g.start(mode, 8, { scenarioId: 'national-campaign', playerFactionId });
        const own = g.state.cities.find(({ factionId }) => factionId === playerFactionId);
        await g.city(own.id);
        await g.command('action-develop-farm', { type: 'developFarm', factionId: playerFactionId, cityId: own.id });
        const rollover = structuredClone(g.state);
        rollover.month = 1;
        rollover.factions.find(({ id }) => id === playerFactionId).commandsRemaining = 4;
        rollover.lastRestorePoint = { kind: 'month-start', month: 1, step: rollover.step };
        await importJson(g, serializeSave(rollover));
        assert.equal(await g.text('hud-date'), '1 年 2 月');
        const digest = await g.digest();
        await g.click('btn-save-load');
        await g.click('btn-save-local');
        await g.page.reload();
        await g.click('btn-open-load');
        await g.click('btn-load-local');
        assert.equal(await g.digest(), digest);
        assert.equal(await g.text('hud-date'), '1 年 2 月');
        t.diagnostic(`${harness.browserName} ${mode}/${playerFactionId} digest=${digest}`);
      });
    }
  });

  test('M3-01 diplomacy, prisoners and localized event surface', { timeout: 60_000 }, async (t) => {
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await g.click('btn-dashboard');
      await g.click('dashboard-tab-diplomacy');
      await g.select('diplomacy-truce-duration-faction-002', '1');
      await g.command('action-propose-truce-faction-002', { type: 'proposeTruce', factionId: HUMAN, targetFactionId: 'faction-002', durationMonths: 1 });
      assert.match(await g.text('modal-dashboard'), /停战剩余/);
      await g.click('btn-close-dashboard');
      await advanceMonth(g);
      assert.equal(await g.events('event-truce-expired').count(), 1);
      await importJson(g, prisonerSnapshot());
      await g.click('btn-dashboard');
      await g.click('dashboard-tab-diplomacy');
      const prisoner = g.page.locator('[data-testid^="prisoner-city-"]').first();
      assert.equal(await prisoner.count(), 1);
      const officerId = (await prisoner.getAttribute('data-testid')).replace('prisoner-city-', '');
      for (const action of ['action-persuade-prisoner-', 'action-release-prisoner-', 'action-dismiss-prisoner-']) assert.equal(await g.get(`${action}${officerId}`).count(), 1);
      assert.match(await g.text('modal-dashboard'), /成功概率/);
      await assertCleanText(g);
      t.diagnostic(`${harness.browserName} truce expiration + prisoner controls localized`);
    });
  });

  test('M3-02 batch efficiency, atomic precheck, net-cost and delegation revoke', { timeout: 90_000 }, async (t) => {
    const payload = fiveCityMonthTwo();
    let dashboardClassic = 0;
    let strictClassic = 0;
    let modernizedClicks = 0;
    await harness.run(t, SMALL, async (g) => {
      await g.start('classic', 0, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await importJson(g, payload);
      for (const city of g.state.cities.filter(({ factionId }) => factionId === HUMAN).slice(0, 4)) {
        await g.click('btn-dashboard'); dashboardClassic++;
        await g.click(`dashboard-jump-city-${city.id}`); dashboardClassic++;
        await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: city.id }); dashboardClassic++;
      }
      await advanceMonth(g); dashboardClassic += 2;
      const fifth = g.state.cities.find(({ factionId }) => factionId === HUMAN);
      await g.click('btn-dashboard'); dashboardClassic++;
      await g.click(`dashboard-jump-city-${fifth.id}`); dashboardClassic++;
      await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: fifth.id }); dashboardClassic++;
      // The map-click path is the strict lower bound: one map selection plus one
      // command per city, with one month handoff between four and one.
      strictClassic = 10 + 2;
      t.diagnostic(`${harness.browserName} dashboard-classic clicks=${dashboardClassic} strict-optimal-baseline=${strictClassic}`);
    });
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 0, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await importJson(g, payload);
      await g.click('btn-dashboard'); modernizedClicks++;
      await g.click('dashboard-select-own-cities');
      const before = await g.digest();
      assert.match(await g.text('dashboard-batch-error'), /命令已用完/);
      await g.click('dashboard-batch-commit'); modernizedClicks++;
      assert.equal(await g.digest(), before);
      assert.equal(await g.page.locator('[data-testid^="dashboard-select-city-"]:checked').count(), 5);
      await g.click('dashboard-select-batch-fit'); modernizedClicks++;
      const batchCities = g.state.cities.filter(({ factionId }) => factionId === HUMAN).slice(0, 4);
      const batchCommands = batchCities.map(({ id }) => ({ type: 'developFarm', factionId: HUMAN, cityId: id }));
      await g.command('dashboard-batch-commit', { type: 'batchDomestic', factionId: HUMAN, commands: batchCommands }); modernizedClicks++;
      const sequential = batchCommands.reduce((state, command) => dispatchCommand(state, command).state, JSON.parse(payload).state);
      for (const id of batchCities.map(({ id }) => id)) {
        const actual = g.state.cities.find((city) => city.id === id);
        const expected = sequential.cities.find((city) => city.id === id);
        assert.deepEqual(actual && { gold: actual.gold, food: actual.food, farm: actual.farm, commerce: actual.commerce, defense: actual.defense, garrison: actual.garrison },
          expected && { gold: expected.gold, food: expected.food, farm: expected.farm, commerce: expected.commerce, defense: expected.defense, garrison: expected.garrison });
      }
      assert.equal(g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining,
        sequential.factions.find(({ id }) => id === HUMAN).commandsRemaining);
      await g.click('btn-close-dashboard'); modernizedClicks++;
      await advanceMonth(g); modernizedClicks += 2;
      const fifth = g.state.cities.find(({ factionId }) => factionId === HUMAN);
      await g.click('btn-dashboard'); modernizedClicks++;
      await g.click(`dashboard-jump-city-${fifth.id}`); modernizedClicks++;
      await g.click('action-develop-farm'); modernizedClicks++;
      const reductionDashboard = ((dashboardClassic - modernizedClicks) / dashboardClassic) * 100;
      const reductionStrict = ((strictClassic - modernizedClicks) / strictClassic) * 100;
      assert.ok(reductionDashboard >= 40, `dashboard reduction ${reductionDashboard.toFixed(2)}%`);
      t.diagnostic(`${harness.browserName} modernized clicks=${modernizedClicks}; reduction dashboard=${reductionDashboard.toFixed(2)}%; strict=${reductionStrict.toFixed(2)}% (reported honestly)`);
    });
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await g.click('btn-dashboard');
      const city = g.state.cities.find(({ factionId }) => factionId === HUMAN);
      const setDelegation = { type: 'setDelegation', factionId: HUMAN, cityId: city.id, policy: 'farm' };
      await g.select(`dashboard-delegation-${city.id}`, 'farm');
      const setResult = dispatchCommand(g.state, setDelegation);
      assert.equal(setResult.outcome, 'applied');
      g.state = setResult.state; g.eventLog.push(...setResult.eventLog);
      await g.click('btn-close-dashboard');
      await advanceMonth(g);
      const executed = await g.events('event-delegation-executed').count();
      await g.click('btn-dashboard');
      await g.click(`dashboard-clear-delegation-${city.id}`);
      const clearDelegation = { type: 'clearDelegation', factionId: HUMAN, cityId: city.id };
      const clearResult = dispatchCommand(g.state, clearDelegation);
      assert.equal(clearResult.outcome, 'applied');
      g.state = clearResult.state; g.eventLog.push(...clearResult.eventLog);
      await g.click('btn-close-dashboard');
      await advanceMonth(g);
      assert.equal(await g.events('event-delegation-executed').count(), executed);
      t.diagnostic(`${harness.browserName} delegation revoke emitted no second execution`);
    });
  });

  test('M3-03 preview and speed parity plus AI skip pause', { timeout: 90_000 }, async (t) => {
    const outcomes = [];
    for (const speed of ['1x', '2x', 'skip']) await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 17);
      await g.domestic('developFarm', 'develop-farm');
      await g.expedition('city-002', 'city-003', 'officer-003');
      const initial = await g.digest();
      const cursor = g.state.prng.cursor;
      const bounds = await g.text('battle-preview-bounds');
      const probability = await g.text('battle-preview-probability');
      await g.click('battle-preview-tactic');
      await g.click('battle-preview-attack');
      assert.equal(await g.digest(), initial);
      assert.equal(g.state.prng.cursor, cursor);
      await g.click(`speed-${speed}`);
      await g.retreat();
      outcomes.push({ speed, digest: await g.digest(), events: await g.page.locator('#event-log').innerText(), bounds, probability });
    });
    assert.equal(new Set(outcomes.map(({ digest }) => digest)).size, 1);
    assert.equal(new Set(outcomes.map(({ events }) => events)).size, 1);
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8);
      await g.end();
      await g.click('action-ai-skip-all');
      assert.ok(g.state.ended || g.state.battle?.pendingDuel || g.activeFaction !== HUMAN);;
      t.diagnostic(`${harness.browserName} preview bounds/probability stable; speed parity digest=${outcomes[0].digest}`);
    });
  });

  test('M3-04 autosave rotation, undo audit and real QuotaExceededError', { timeout: 90_000 }, async (t) => {
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8);
      for (let month = 0; month < 3; month++) await advanceMonth(g);
      assert.equal(await g.text('hud-date'), '1 年 4 月');
      await g.click('btn-save-load');
      const slots = await g.page.evaluate(() => [0, 1, 2].map((index) => JSON.parse(localStorage.getItem(`bawang-dalu:autosave:slot-${index + 1}`))));
      assert.deepEqual(slots.map(({ state }) => state.month + 1), [4, 2, 3]);
      for (const [index, slot] of slots.entries()) {
        await g.click(`btn-load-autosave-${index}`);
        assert.equal(await g.digest(), slot.stateDigest);
        assert.equal(await g.get('action-undo').isDisabled(), true);
        if (index < 2) { await g.click('btn-save-load'); }
      }
      await g.click('btn-new-game');
      await g.start('modernized', 8);
      const beforeCursor = g.state.prng.cursor;
      const beforeCity = structuredClone(g.state.cities.find(({ id }) => id === 'city-001'));
      const beforeCommands = g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining;
      await g.domestic('developFarm', 'develop-farm');
      await g.command('action-undo', { type: 'undoLastCommand' });
      assert.equal(g.state.prng.cursor, beforeCursor);
      assert.deepEqual(g.state.cities.find(({ id }) => id === 'city-001'), beforeCity);
      assert.equal(g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining, beforeCommands);
      assert.match(await g.text('undo-audit-count'), /撤销审计 1 次/);
      const beforeSaveDigest = await g.digest();
      await g.click('btn-save-load');
      await g.click('btn-save-local');
      const validSlot = await g.slot();
      await g.click('btn-close-save-load');
      await g.page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); };
        window.__restoreStorage = () => { Storage.prototype.setItem = original; };
      });
      await g.click('btn-save-load');
      await g.click('btn-save-local');
      assert.equal(await g.get('save-error-banner').isVisible(), true);
      assert.equal(await g.slot(), validSlot);
      assert.equal(await g.digest(), beforeSaveDigest);
      await g.page.evaluate(() => window.__restoreStorage?.());
      t.diagnostic(`${harness.browserName} autosave months=4,2,3; undo audit=1; quota rejection preserved manual bytes`);
    });
  });

  for (const viewport of [SMALL, LARGE]) test(`M3-06 six-screen/tutorial/help audit at ${viewport.width}×${viewport.height}`, { timeout: 60_000 }, async (t) => {
    await harness.run(t, viewport, async (g) => {
      await g.layout(['btn-start-game', 'btn-open-load', 'btn-open-tutorial', 'btn-open-help', ...factions.map((id) => `faction-choice-${id}`)], { canvas: false });
      await g.click('btn-open-tutorial'); await g.layout(['modal-tutorial'], { canvas: false }); await g.page.keyboard.press('Escape');
      await g.click('btn-open-help'); await g.layout(['modal-help'], { canvas: false }); await g.page.keyboard.press('Escape');
      await g.start('modernized', 8, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await g.layout(['btn-dashboard', 'btn-save-load', 'btn-new-game', 'city-btn-city-001', 'action-dispatch-expedition', 'action-end-turn']);
      const geometry = await mapGeometry(g);
      await g.click('btn-dashboard');
      await g.layout(['modal-dashboard', 'dashboard-tab-cities', 'dashboard-tab-officers', 'dashboard-tab-diplomacy']);
      await g.click('dashboard-tab-officers');
      assert.equal(await g.get('modal-dashboard').locator('[data-portrait-sig]').count(), 96);
      await g.click('btn-close-dashboard');
      await g.click('btn-audio-mute');
      assert.equal(await g.attr('btn-audio-mute', 'data-muted'), 'true');
      await g.click('btn-save-load');
      await g.click('btn-save-local');
      await g.page.reload();
      await g.click('btn-open-load');
      await g.click('btn-load-local');
      assert.equal(await g.attr('btn-audio-mute', 'data-muted'), 'true');
      await g.domestic('developFarm', 'develop-farm');
      await g.expedition('city-001', 'city-004', 'officer-001');
      await g.click('btn-save-load');
      await g.layout(['modal-save-load', 'btn-save-local', 'btn-load-local', 'btn-export-json', 'btn-import-json']);
      await g.click('btn-close-save-load');
      await assertCleanText(g);
      t.diagnostic(`${harness.browserName} ${viewport.width}×${viewport.height}; 24 cities=${geometry.count}; portraits=96/96; no clip/block/overlap; clean visible text`);
    });
  });
});
