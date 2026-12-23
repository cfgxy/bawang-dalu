import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import {
  createGame, createNationalGame, dispatchCommand, previewCommand, serializeSave, settleBattle, stateDigest, stepAiOnce,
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
function fiveCityMonthTwo(mode) {
  let state = createGame(mode, 96, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
  state = apply(state, { type: 'levyTroops', factionId: HUMAN, cityId: 'city-001', amount: 100 });
  state = apply(state, { type: 'dispatchExpedition', factionId: HUMAN, sourceCityId: 'city-001', targetCityId: 'city-004', commanderId: 'officer-001', troops: 100 });
  while (state.battle) {
    const attacker = state.battle.units.find(({ id }) => id === 'unit-attacker');
    const defender = state.battle.units.find(({ factionId, troops }) => factionId !== HUMAN && troops > 0);
    state = state.battle.activeFactionId === HUMAN && attacker && !attacker.acted && defender
      ? apply(state, { type: 'battleAttack', attackerUnitId: attacker.id, defenderUnitId: defender.id })
      : apply(state, { type: 'battleEndTurn' });
  }
  assert.equal(state.cities.filter(({ factionId }) => factionId === HUMAN).length, 5);
  while (!(state.month === 1 && state.activeFactionId === HUMAN)) {
    state = state.activeFactionId === HUMAN
      ? apply(state, { type: 'endFactionTurn', factionId: HUMAN })
      : apply(state, stepAiOnce(state).command);
  }
  assert.equal(state.factions.find(({ id }) => id === HUMAN).commandsRemaining, 4);
  return serializeSave(state);
}

function successionSnapshot() {
  const state = createNationalGame('modernized', 8, { playerFactionId: HUMAN });
  const weak = 'faction-006';
  const former = state.cities.find(({ id }) => id === 'city-021');
  const isolated = state.cities.find(({ id }) => id === 'city-022');
  // Jinyang is not adjacent to Runan, so the ruler cannot withdraw there.
  const distant = state.cities.find(({ id }) => id === 'city-008');
  const ruler = state.factions.find(({ id }) => id === weak).rulerOfficerId;
  former.factionId = null;
  distant.factionId = weak;
  for (const id of [...former.stationedOfficers]) {
    if (id === ruler) { isolated.stationedOfficers.unshift(id); state.officers.find((officer) => officer.id === id).cityId = isolated.id; }
    else { distant.stationedOfficers.push(id); state.officers.find((officer) => officer.id === id).cityId = distant.id; }
  }
  former.stationedOfficers = [];
  const sourceOfficer = state.cities.find(({ id }) => id === 'city-023').stationedOfficers[0];
  let battle = apply(state, { type: 'dispatchExpedition', factionId: HUMAN, sourceCityId: 'city-023', targetCityId: 'city-022', commanderId: sourceOfficer });
  battle = apply(battle, { type: 'battleEndTurn' });
  battle = settleBattle(battle, true);
  assert.ok(battle.events.some(({ type }) => type === 'event-ruler-succession'));
  return serializeSave(battle);
}
function prisonerSnapshot() {
  const state = createGame('modernized', 77, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
  const home = state.cities.find(({ id }) => id === 'city-005');
  const officer = state.officers.find(({ id }) => id === 'officer-013');
  home.stationedOfficers = home.stationedOfficers.filter((id) => id !== officer.id);
  Object.assign(officer, { status: 'captured', cityId: null, captorFactionId: HUMAN });
  return serializeSave(state);
}

function endingSnapshot() {
  const state = createGame('modernized', 8);
  for (const city of state.cities) city.factionId = HUMAN;
  for (const officer of state.officers) if (officer.status === 'stationed') officer.factionId = HUMAN;
  for (const faction of state.factions) faction.ended = faction.id !== HUMAN;
  state.factions.find(({ id }) => id === HUMAN).commandsRemaining = 4;
  state.ended = true;
  state.phase = 'ended';
  state.events.push({ type: 'event-unification-ending', step: state.step });
  return serializeSave(state);
}

async function importJson(g, payload) {
  const envelope = JSON.parse(payload);
  await g.click('btn-save-load');
  await g.fill('input-import-json', payload);
  await g.click('btn-import-json');
  assert.equal(await g.get('modal-save-load').count(), 0);
  g.syncState(envelope.state);
  g.mode = envelope.state.ruleMode;
  g.seed = envelope.state.prng.seed;
}

async function advanceMonth(g) {
  const startingDate = await g.text('hud-date');
  for (let guard = 0; guard < 100 && (await g.text('hud-date')) === startingDate; guard++) {
    if (g.state.battle) {
      if (g.activeFaction === g.playerFactionId) {
        if (await g.get('battle-action-retreat').isEnabled()) await g.retreat();
        else await g.battleEnd();
      } else if (g.mode === 'modernized') await g.aiSkipAll();
      else await g.ai('turn');
    } else if (g.activeFaction === g.playerFactionId) await g.end();
    else if (g.mode === 'modernized') await g.aiSkipAll();
    else await g.ai('turn');
  }
  assert.notEqual(await g.text('hud-date'), startingDate, `month did not advance from ${startingDate}`);
}

function assertCleanText(g) {
  return g.page.locator('body').innerText().then((text) => {
    assert.equal(/event-[a-z-]+|faction-00\d|city-00\d|officer-00\d|tactic-[a-z-]+|\u5360\u4f4d/.test(text), false,
      `raw selector/key leaked into visible text: ${text.match(/event-[a-z-]+|faction-00\d|city-00\d|officer-00\d|tactic-[a-z-]+|\u5360\u4f4d/)?.[0]}`);
  });
}

async function mapGeometry(g) {
  const geometry = await g.page.evaluate(() => {
    const map = document.querySelector('[data-testid="game-canvas"]')?.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('button.city-button')];
    const clipped = [], blocked = [], overlapping = [];
    let minGap = Infinity, minEdge = Infinity;
    for (const [index, button] of buttons.entries()) {
      const a = button.getBoundingClientRect();
      if (map) minEdge = Math.min(minEdge, a.left - map.left, a.top - map.top, map.right - a.right, map.bottom - a.bottom);
      if (!map || a.left < map.left || a.top < map.top || a.right > map.right || a.bottom > map.bottom) clipped.push(index);
      if (!button.contains(document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2))) blocked.push(index);
      for (const [offset, other] of buttons.slice(index + 1).entries()) {
        const b = other.getBoundingClientRect();
        const dx = Math.max(a.left - b.right, b.left - a.right);
        const dy = Math.max(a.top - b.bottom, b.top - a.bottom);
        minGap = Math.min(minGap, Math.hypot(Math.max(0, dx), Math.max(0, dy)));
        if (dx < 0 && dy < 0) overlapping.push([index, index + offset + 1]);
      }
    }
    return { count: buttons.length, clipped, blocked, overlapping, minGap, minEdge };
  });
  assert.equal(geometry.count, 24);
  assert.deepEqual([geometry.clipped, geometry.blocked, geometry.overlapping], [[], [], []], JSON.stringify(geometry));
  assert.ok(geometry.minGap > 0 && geometry.minEdge > 0, JSON.stringify(geometry));
  return geometry;
}

async function settleCombat(g) {
  for (let guard = 0; guard < 80 && g.state.battle; guard++) {
    if (g.activeFaction === g.playerFactionId) {
      const attacker = g.state.battle.units.find(({ id }) => id === 'unit-attacker');
      const defender = g.state.battle.units.find(({ factionId, troops }) => factionId !== g.playerFactionId && troops > 0);
      if (attacker && !attacker.acted && defender) await g.attack(defender.id);
      else await g.battleEnd();
    } else await g.ai('step');
  }
  assert.equal(g.state.battle, null, 'combat did not settle');
}

function previewNumbers(boundsText, probabilityText) {
  const bounds = boundsText.match(/(\d+)–(\d+)/);
  const probability = probabilityText.match(/([\d.]+)%/);
  assert.ok(bounds && probability, `${boundsText} / ${probabilityText}`);
  return { min: Number(bounds[1]), max: Number(bounds[2]), probability: Number(probability[1]) };
}

function assertPreview(g, command, boundsText, probabilityText) {
  const expected = previewCommand(g.state, command);
  const actual = previewNumbers(boundsText, probabilityText);
  assert.deepEqual({ min: actual.min, max: actual.max }, expected.damageBounds);
  assert.ok(Math.abs(actual.probability - (expected.successProbability ?? 0) * 100) <= 0.01);
}

async function modalLock(g, id) {
  const digest = await g.digest();
  await g.page.keyboard.press('Escape');
  assert.equal(await g.get(id).isVisible(), true);
  assert.equal(await g.digest(), digest);
  const interactive = g.get('hud-bar').locator('button').or(g.page.locator('.layout button, .layout input, .layout select'));
  assert.deepEqual(await interactive.evaluateAll((elements) => elements.filter((element) => !element.matches(':disabled')).map((element) => element.dataset.testid)), []);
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
        await advanceMonth(g);
        assert.ok(await g.events('event-month-open').count() >= 1);
        assert.equal(await g.text('hud-date'), '200 年 2 月');
        const digest = await g.digest();
        await g.click('btn-save-load');
        await g.click('btn-save-local');
        await g.page.reload();
        await g.click('btn-open-load');
        await g.click('btn-load-local');
        assert.equal(await g.digest(), digest);
        assert.equal(await g.text('hud-date'), '200 年 2 月');
        t.diagnostic(`${harness.browserName} ${mode}/${playerFactionId} digest=${digest}`);
      });
    }
  });

  test('M3-01 defender siege retreat and ruler succession stay localized', { timeout: 90_000 }, async (t) => {
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 70, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      for (let guard = 0; guard < 120; guard++) {
        if (g.state.battle) {
          if (g.state.battle.type === 'siege' && g.activeFaction === g.playerFactionId && await g.get('battle-action-retreat').isEnabled()) break;
          if (g.activeFaction === g.playerFactionId) await g.battleEnd();
          else await g.ai('step');
        } else if (g.activeFaction === g.playerFactionId) await g.end();
        else await g.aiSkipAll();
      }
      assert.equal(g.state.battle?.type, 'siege');
      assert.equal(g.activeFaction, g.playerFactionId);
      const targetCity = g.state.battle.targetCityId;
      assert.equal(await g.get('battle-action-retreat').innerText(), '守城撤退');
      assert.equal(await g.get('battle-action-retreat').isEnabled(), true);
      await g.command('battle-action-retreat', { type: 'battleRetreat' });
      assert.equal(await g.events('event-battle-withdrawal').count() > 0, true);
      assert.equal(await g.attr('hud-phase', 'data-phase'), 'strategic');
      assert.notEqual(await g.attr(`city-btn-${targetCity}`, 'data-faction'), g.playerFactionId);
      await importJson(g, successionSnapshot());
      assert.equal(await g.events('event-ruler-succession').count() > 0, true);
      const successionText = await g.events('event-ruler-succession').last().innerText();
      assert.match(successionText, /继任领袖/);
      assert.equal(/event-|faction-00\d|city-00\d|officer-00\d/.test(successionText), false);
      t.diagnostic(`${harness.browserName} defender siege retreat transferred ${targetCity}; ruler succession localized`);
    });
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

  test('M3-02 batch efficiency, atomic precheck, net-cost and delegation revoke', { timeout: 120_000 }, async (t) => {
    const classicPayload = fiveCityMonthTwo('classic');
    const modernPayload = fiveCityMonthTwo('modernized');
    let dashboardClassic = 0;
    let strictClassic = 12;
    let modernizedClicks = 0;
    await harness.run(t, SMALL, async (g) => {
      await g.start('classic', 96, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await importJson(g, classicPayload);
      assert.equal(await g.attr('hud-mode', 'data-mode'), 'classic');
      const owned5 = g.state.cities.filter(({ factionId }) => factionId === HUMAN);
      assert.equal(new Set(owned5.map(({ id }) => id)).size, 5);
      await g.click('btn-dashboard');
      const [c0, c1, c2, c3, c4] = owned5;
      await g.click(`dashboard-jump-city-${c0.id}`); dashboardClassic++;
      await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: c0.id }); dashboardClassic++;
      for (const city of [c1, c2, c3]) {
        await g.click('btn-dashboard'); dashboardClassic++;
        await g.click(`dashboard-jump-city-${city.id}`); dashboardClassic++;
        await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: city.id }); dashboardClassic++;
      }
      await g.end(); dashboardClassic++;
      const aiClicks = g.commandClicks;
      await g.aiUntilHuman('turn');
      dashboardClassic += g.commandClicks - aiClicks;
      await g.click('btn-dashboard'); dashboardClassic++;
      await g.click(`dashboard-jump-city-${c4.id}`); dashboardClassic++;
      await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: c4.id }); dashboardClassic++;
      assert.ok(dashboardClassic >= 16);
      t.diagnostic(`${harness.browserName} classic sequence baseline=16 plus ${dashboardClassic - 16} extra AI clicks: jump ${c0.id}, farm, (open/jump/farm)×3, end, AI, open/jump ${c4.id}/farm = ${dashboardClassic}; strict=${strictClassic}`);
    });
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 96, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await importJson(g, modernPayload);
      assert.equal(await g.attr('hud-mode', 'data-mode'), 'modernized');
      const owned5 = g.state.cities.filter(({ factionId }) => factionId === HUMAN);
      assert.equal(new Set(owned5.map(({ id }) => id)).size, 5);
      const [c0, c1, c2, c3, c4] = owned5;
      await g.click('btn-dashboard');
      await g.click('dashboard-select-batch-fit'); modernizedClicks++;
      const batchCommands = [c0, c1, c2, c3].map(({ id }) => ({ type: 'developFarm', factionId: HUMAN, cityId: id }));
      await g.command('dashboard-batch-commit', { type: 'batchDomestic', factionId: HUMAN, commands: batchCommands }); modernizedClicks++;
      await g.click('btn-close-dashboard'); modernizedClicks++;
      await g.end(); modernizedClicks++;
      await g.aiSkipAll(); modernizedClicks++;
      await g.city(c4.id); modernizedClicks++;
      await g.command('action-develop-farm', { type: 'developFarm', factionId: HUMAN, cityId: c4.id }); modernizedClicks++;
      const reductionDashboard = ((dashboardClassic - modernizedClicks) / dashboardClassic) * 100;
      const reductionStrict = ((strictClassic - modernizedClicks) / strictClassic) * 100;
      assert.equal(modernizedClicks, 7);
      assert.ok(reductionDashboard >= 40);
      assert.ok(reductionStrict >= 40);
      t.diagnostic(`${harness.browserName} modern sequence: fit, batch, close, end, AI-skip, map ${c4.id}, farm = ${modernizedClicks}; dashboard reduction=${reductionDashboard.toFixed(2)}%; strict reduction=${reductionStrict.toFixed(2)}%`);
    });
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 96, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await importJson(g, modernPayload);
      const owned5 = g.state.cities.filter(({ factionId }) => factionId === HUMAN);
      await g.click('btn-dashboard');
      await g.click('dashboard-select-own-cities');
      const beforeDigest = await g.digest();
      const beforeGold = owned5.map(({ gold }) => gold);
      const beforeCommands = g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining;
      assert.equal(await g.get('dashboard-batch-error').isVisible(), true);
      await g.click('dashboard-batch-commit');
      assert.equal(await g.digest(), beforeDigest);
      assert.deepEqual(await g.page.locator('[data-testid^="dashboard-select-city-"]:checked').count(), 5);
      assert.deepEqual(owned5.map(({ gold }) => gold), beforeGold);
      assert.equal(g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining, beforeCommands);
      await g.click('dashboard-select-batch-fit');
      const batchCommands = owned5.slice(0, 4).map(({ id }) => ({ type: 'developFarm', factionId: HUMAN, cityId: id }));
      await g.command('dashboard-batch-commit', { type: 'batchDomestic', factionId: HUMAN, commands: batchCommands });
      const sequential = batchCommands.reduce((state, command) => dispatchCommand(state, command).state, JSON.parse(modernPayload).state);
      for (const city of owned5.slice(0, 4)) {
        const actual = g.state.cities.find(({ id }) => id === city.id);
        const expected = sequential.cities.find(({ id }) => id === city.id);
        assert.deepEqual(actual && { gold: actual.gold, food: actual.food, farm: actual.farm, commerce: actual.commerce, defense: actual.defense, garrison: actual.garrison },
          expected && { gold: expected.gold, food: expected.food, farm: expected.farm, commerce: expected.commerce, defense: expected.defense, garrison: expected.garrison });
      }
      assert.equal(g.state.factions.find(({ id }) => id === HUMAN).commandsRemaining,
        sequential.factions.find(({ id }) => id === HUMAN).commandsRemaining);
    });
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8, { scenarioId: 'national-campaign', playerFactionId: HUMAN });
      await g.click('btn-dashboard');
      // The new front can take Xuchang before month two; use Chang'an to test explicit revocation.
      const city = g.state.cities.find(({ id }) => id === 'city-003');
      const setDelegation = { type: 'setDelegation', factionId: HUMAN, cityId: city.id, policy: 'farm' };
      await g.select(`dashboard-delegation-${city.id}`, 'farm');
      const setResult = dispatchCommand(g.state, setDelegation);
      assert.equal(setResult.outcome, 'applied');
      g.state = setResult.state; g.eventLog.push(...setResult.eventLog);
      await g.click('btn-close-dashboard');
      await advanceMonth(g);
      const executed = await g.events('event-delegation-executed').count();
      assert.ok(executed >= 1);
      await g.click('btn-dashboard');
      await g.click(`dashboard-clear-delegation-${city.id}`);
      const clearDelegation = { type: 'clearDelegation', factionId: HUMAN, cityId: city.id };
      const clearResult = dispatchCommand(g.state, clearDelegation);
      assert.equal(clearResult.outcome, 'applied');
      g.state = clearResult.state; g.eventLog.push(...clearResult.eventLog);
      await g.click('btn-close-dashboard');
      await advanceMonth(g);
      assert.equal(await g.events('event-delegation-executed').count(), executed);
      t.diagnostic(`${harness.browserName} delegation executed=${executed}, then revoke produced no additional execution`);
    });
  });

  test('M3-03 preview accuracy, combat settlement speed parity and AI skip pause', { timeout: 120_000 }, async (t) => {
    const outcomes = [];
    for (const speed of ['1x', '2x', 'skip']) await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 17);
      await g.domestic('developFarm', 'develop-farm');
      await g.expedition('city-002', 'city-003', 'officer-003');
      const attackCommand = { type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'unit-neutral' };
      assertPreview(g, attackCommand, await g.text('battle-preview-bounds'), await g.text('battle-preview-probability'));
      await g.click('battle-preview-tactic');
      const tacticCommand = { type: 'battleUseTactic', unitId: 'unit-attacker', targetUnitId: 'unit-neutral', tacticId: g.state.tactics[0].id };
      assertPreview(g, tacticCommand, await g.text('battle-preview-bounds'), await g.text('battle-preview-probability'));
      const digest = await g.digest();
      const cursor = g.state.prng.cursor;
      await g.click('battle-preview-attack');
      assert.equal(await g.digest(), digest);
      assert.equal(g.state.prng.cursor, cursor);
      await g.click(`speed-${speed}`);
      await settleCombat(g);
      assert.equal(await g.events('event-battle-settlement').count() > 0, true);
      outcomes.push({ speed, digest: await g.digest(), events: await g.page.locator('#event-log').innerText() });
    });
    assert.equal(new Set(outcomes.map(({ digest }) => digest)).size, 1);
    assert.equal(new Set(outcomes.map(({ events }) => events)).size, 1);
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8);
      await g.end();
      await g.aiSkipAll();
      const active = await g.attr('hud-active-faction', 'data-faction');
      const phase = await g.attr('hud-phase', 'data-phase');
      const paused = (active === g.playerFactionId && phase !== 'ended')
        || await g.get('modal-pending-duel').isVisible()
        || await g.get('modal-ending').isVisible();
      assert.equal(paused, true);
      t.diagnostic(`${harness.browserName} preview exact/probability ≤0.01pp; settled combat speed parity digest=${outcomes[0].digest}; live AI pause active=${active} phase=${phase}`);
    });
  });

  test('M3-04 autosave rotation, undo audit and real QuotaExceededError', { timeout: 90_000 }, async (t) => {
    await harness.run(t, SMALL, async (g) => {
      await g.start('modernized', 8);
      for (let month = 0; month < 3; month++) await advanceMonth(g);
      assert.equal(await g.text('hud-date'), '200 年 4 月');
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
      await g.click('btn-close-save-load');
      assert.equal(await g.get('action-undo').isDisabled(), true);
      await g.click('btn-new-game');
      await g.start('modernized', 8);
      await g.domestic('developFarm', 'develop-farm');
      await g.end();
      await g.aiUntilHuman('turn');
      assert.equal(await g.get('action-undo').isDisabled(), true);
      await g.click('btn-new-game');
      await g.start('modernized', 17);
      await g.domestic('developFarm', 'develop-farm');
      await g.expedition('city-002', 'city-003', 'officer-003');
      await g.retreat();
      assert.equal(await g.get('action-undo').isDisabled(), true);
      await g.click('btn-new-game');
      await g.start('classic', 8);
      assert.equal(await g.get('action-undo').count(), 0);
      t.diagnostic(`${harness.browserName} autosave months=4,2,3; duplicate/cross-month/post-battle/classic undo seals verified; quota rejection preserved manual bytes`);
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
      const portraitSigs = await g.get('modal-dashboard').locator('[data-portrait-sig]').evaluateAll((items) => items.map((item) => item.dataset.portraitSig));
      assert.equal(portraitSigs.length, 96);
      assert.equal(new Set(portraitSigs).size, 96);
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
      await g.layout(['battle-action-attack', 'battle-action-tactic', 'battle-action-end-turn', 'battle-mode-move', 'speed-controls']);
      await settleCombat(g);
      assert.equal(await g.get('battle-settlement-banner').isVisible(), true);
      await g.click('btn-save-load');
      await g.layout(['modal-save-load', 'btn-save-local', 'btn-load-local', 'btn-export-json', 'btn-import-json']);
      await g.click('btn-close-save-load');
      await importJson(g, endingSnapshot());
      await modalLock(g, 'modal-ending');
      assert.equal(await g.get('modal-ending').locator('.ending-stats dd').first().innerText(), '1');
      const endingBox = await g.get('ending-new-game').boundingBox();
      assert.equal(await g.get('ending-new-game').isVisible(), true);
      assert.ok(endingBox && endingBox.width > 0 && endingBox.height > 0);
      assert.equal(await g.get('ending-new-game').evaluate((element) => {
        const r = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
      }), true);
      await assertCleanText(g);
      t.diagnostic(`${harness.browserName} ${viewport.width}×${viewport.height}; 24 cities=${geometry.count}; overlap=${geometry.overlapping.length}, clip=${geometry.clipped.length}, blocked=${geometry.blocked.length}; gap=${geometry.minGap.toFixed(2)} px, edge=${geometry.minEdge.toFixed(2)} px; portraits=96/96 unique; battle controls/canvas/settlement + ending modal lock; clean visible text`);
    });
  });
});
