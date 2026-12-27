import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { after, test } from 'node:test';
import { computeReachableTiles, createGame, dispatchCommand, previewCommand } from '@bawang-dalu/core-sim';
import { LARGE, SMALL, startHarness } from './browser-harness.mjs';

const configuredProofRoot = process.env.V2_OVERHAUL_PROOF_DIR;
const proofRoot = configuredProofRoot ? resolve(configuredProofRoot) : await mkdtemp(resolve(tmpdir(), 'v2-overhaul-proof-'));
const screenshotDir = resolve(proofRoot, 'screenshots');
after(async () => { if (!configuredProofRoot) await rm(proofRoot, { recursive: true, force: true }); });
const shots = ['01-campaign.png', '02-strategic-1280.png', '03-officer-detail.png', '04-formation-drawer.png', '05-battle-9x7.png', '06-active-duel.png'];
const rawKeys = /event-[a-z-]+|faction-\d+|city-\d+|officer-\d+|tactic-[a-z-]+/;

async function screenshot(harness, game, viewport, name) {
  if (harness.browserName === 'chromium' && viewport === SMALL) {
    await game.page.screenshot({ path: resolve(screenshotDir, name), animations: 'disabled' });
  }
}

async function assertNoInternalIds(game) {
  assert.doesNotMatch(await game.page.locator('body').innerText(), rawKeys);
}

async function assertCityGeometry(game) {
  const geometry = await game.page.evaluate(() => {
    const map = document.querySelector('.map-art')?.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('button.city-button')];
    const clipped = [];
    const blocked = [];
    const overlapping = [];
    for (const [index, button] of buttons.entries()) {
      const rect = button.getBoundingClientRect();
      if (!map || rect.left < map.left || rect.top < map.top || rect.right > map.right || rect.bottom > map.bottom) clipped.push(index);
      if (!button.contains(document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2))) blocked.push(index);
      for (const [offset, other] of buttons.slice(index + 1).entries()) {
        const rival = other.getBoundingClientRect();
        if (rect.left < rival.right && rect.right > rival.left && rect.top < rival.bottom && rect.bottom > rival.top) {
          overlapping.push([index, index + offset + 1]);
        }
      }
    }
    return {
      count: buttons.length,
      clipped,
      blocked,
      overlapping,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
    };
  });
  assert.equal(geometry.count, 24);
  assert.deepEqual(geometry.clipped, []);
  assert.deepEqual(geometry.blocked, []);
  assert.deepEqual(geometry.overlapping, []);
  assert.ok(geometry.scrollWidth <= geometry.innerWidth, JSON.stringify(geometry));
}

async function assertBattleGeometry(game) {
  const geometry = await game.get('battle-board-9x7').evaluate((board) => {
    const bounds = board.getBoundingClientRect();
    const tiles = [...board.querySelectorAll('button')].map((button) => button.getBoundingClientRect());
    const clipped = tiles.filter((rect) => rect.left < bounds.left - .5 || rect.top < bounds.top - .5 || rect.right > bounds.right + .5 || rect.bottom > bounds.bottom + .5).length;
    let overlaps = 0;
    for (let index = 0; index < tiles.length; index += 1) for (let other = index + 1; other < tiles.length; other += 1) {
      const left = tiles[index];
      const right = tiles[other];
      const overlapX = Math.min(left.right, right.right) - Math.max(left.left, right.left);
      const overlapY = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
      if (overlapX > .5 && overlapY > .5) overlaps += 1;
    }
    return { count: tiles.length, clipped, overlaps, width: bounds.width, height: bounds.height };
  });
  assert.equal(geometry.count, 63);
  assert.equal(geometry.clipped, 0);
  assert.equal(geometry.overlaps, 0);
  assert.ok(geometry.width > 400 && geometry.height > 250, JSON.stringify(geometry));
}

async function openOfficerDetail(game) {
  await game.click('roster-officer-officer-003');
  const detail = game.get('officer-detail-card');
  for (const id of ['officer-detail-portrait', 'officer-detail-courtesy', 'officer-detail-bio', 'officer-detail-source', 'officer-bio']) {
    assert.equal(await detail.getByTestId(id).isVisible(), true, id);
  }
  const portrait = detail.getByTestId('officer-detail-portrait').locator('img.officer-portrait');
  assert.deepEqual(await portrait.evaluate((node) => [node.complete, node.naturalWidth, node.naturalHeight]), [true, 256, 256]);
  const biography = await detail.getByTestId('officer-bio').innerText();
  const biographyLength = Array.from(biography.replace(/\s/g, '')).length;
  assert.ok(biographyLength >= 70 && biographyLength <= 120, `biography length=${biographyLength}`);
  assert.equal(await detail.locator('.officer-stats progress').count(), 6);
  assert.ok(await detail.locator('.skill-chip').count() > 0);
  assert.ok(await detail.locator('[data-testid^="officer-equipment-slot-"]').count() > 0);
  return detail;
}

async function verifyPortraitsAndFiveCity(t, harness, viewport) {
  await harness.run(t, viewport, async (game) => {
    await game.start('modernized', 1, { scenarioId: 'national-campaign' });
    await game.click('btn-dashboard');
    await game.click('dashboard-tab-officers');
    const portraits = game.page.locator('.officer-card img.officer-portrait[data-portrait-src]');
    assert.equal(await portraits.count(), 96);
    for (let index = 0; index < 96; index += 1) await portraits.nth(index).scrollIntoViewIfNeeded();
    await game.page.waitForTimeout(100);
    const records = await portraits.evaluateAll((nodes) => nodes.map((node) => ({
      complete: node.complete,
      width: node.naturalWidth,
      height: node.naturalHeight,
      signature: node.dataset.portraitSig,
      source: node.dataset.portraitSrc,
    })));
    assert.equal(records.filter(({ complete, width, height }) => complete && width === 256 && height === 256).length, 96);
    assert.equal(new Set(records.map(({ signature }) => signature)).size, 96);
    assert.ok(records.every(({ source }) => /^\.\/portraits\/officer-\d{3}\.webp$/.test(source)));
    const signatures = records.map(({ signature }) => signature);

    await game.page.reload();
    await game.openConfirm({ ruleset: 'v2' });
    await game.click('btn-start-game');
    game.syncState(createGame('modernized', 1, { scenarioId: 'national-campaign' }));
    await game.checkpoint();
    await game.click('btn-dashboard');
    await game.click('dashboard-tab-officers');
    const refreshed = game.page.locator('.officer-card [data-portrait-sig]');
    assert.equal(await refreshed.count(), 96);
    assert.deepEqual(await refreshed.evaluateAll((nodes) => nodes.map((node) => node.dataset.portraitSig)), signatures);
    await game.click('btn-close-dashboard');
    await game.click('btn-new-game');
    await game.start('modernized', 1, { scenarioId: 'five-city' });
    const fiveCityPortraits = game.page.locator('.inspector img.officer-portrait[data-portrait-src]');
    assert.ok(await fiveCityPortraits.count() > 0);
    assert.equal(await game.page.locator('svg.officer-portrait[data-portrait-mode="svg"]').count(), 0);
  });
}

async function verifyStrategicInteractions(t, harness, viewport) {
  await harness.run(t, viewport, async (game) => {
    if (harness.browserName === 'chromium' && viewport === SMALL) {
      await screenshot(harness, game, viewport, '01-campaign.png');
    }
    await game.start('modernized', 1, { scenarioId: 'national-campaign', autoAi: true });
    assert.equal(await game.get('season-income-bar').isVisible(), true);
    const tokenCount = await game.get('command-tokens').locator('i').count();
    assert.ok(tokenCount >= 3 && tokenCount <= 8);
    assert.equal(await game.get('city-tab-domestic').getAttribute('aria-selected'), 'true');
    await assertCityGeometry(game);
    await screenshot(harness, game, viewport, '02-strategic-1280.png');

    const detail = await openOfficerDetail(game);
    await screenshot(harness, game, viewport, '03-officer-detail.png');
    await game.click('officer-detail-close');
    assert.equal(await detail.count(), 0);

    const readyBefore = await game.get('command-tokens').locator('i[data-ready="true"]').count();
    await game.command('action-pacify-city', { type: 'pacifyCity', factionId: game.playerFactionId, cityId: 'city-001' });
    assert.equal(await game.get('command-tokens').locator('i[data-ready="true"]').count(), readyBefore - 1);
    await game.fill('input-market-amount', 10);
    await game.command('action-buy-food', { type: 'tradeFood', factionId: game.playerFactionId, cityId: 'city-001', amount: 10, direction: 'buy' });
    await game.command('action-sell-food', { type: 'tradeFood', factionId: game.playerFactionId, cityId: 'city-001', amount: 10, direction: 'sell' });
    await game.end();
    assert.equal(game.activeFaction, game.playerFactionId);

    await game.click('city-tab-personnel');
    await game.select('input-officer', 'officer-001');
    await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-001', officerId: 'officer-001' });
    await game.fill('input-amount', 10);
    await game.command('action-reward-officer', { type: 'rewardOfficer', factionId: game.playerFactionId, officerId: 'officer-001', reward: 'gold', amount: 10 });
    await game.select('input-troop-type', 'archer');
    await game.command('action-change-troop-type', { type: 'changeTroopType', factionId: game.playerFactionId, officerId: 'officer-001', troopType: 'archer' });
    await game.click('city-tab-military');
    await game.fill('input-amount', 10);
    await game.command('action-assign-troops', { type: 'assignTroops', factionId: game.playerFactionId, cityId: 'city-001', officerId: 'officer-001', delta: 10 });
    await game.end();
    assert.equal(game.activeFaction, game.playerFactionId);

    await game.select('input-target-city', 'city-002');
    await game.select('input-officer', 'officer-001');
    await game.get('input-with-troops').uncheck();
    assert.equal(await game.get('input-with-troops').isChecked(), false);
    await game.command('action-move-officer', { type: 'moveOfficer', factionId: game.playerFactionId, officerId: 'officer-001', toCityId: 'city-002', withTroops: false });
    await game.select('input-transport-resource', 'gold');
    await game.fill('input-amount', 10);
    await game.command('action-transport-supply', { type: 'transportSupply', factionId: game.playerFactionId, fromCityId: 'city-001', toCityId: 'city-002', amount: 10, resource: 'gold' });
    assert.equal(game.state.officers.find(({ id }) => id === 'officer-001').troopType, 'archer');
    assert.equal(game.state.officers.find(({ id }) => id === 'officer-001').troops, 0);
    await assertNoInternalIds(game);
  });
}

async function moveToward(game, actor, target) {
  const point = computeReachableTiles(game.state, actor.id, target)
    .find(({ x, y }) => previewCommand(game.state, { type: 'battleMove', unitId: actor.id, x, y }).valid);
  if (!point) return false;
  await game.click(`unit-btn-${actor.id}`);
  const command = { type: 'battleMove', unitId: actor.id, x: point.x, y: point.y };
  await game.command(`tile-btn-${point.x}-${point.y}`, command);
  return true;
}

async function attackGateThroughUi(game) {
  const gate = game.state.battle.gates.find(({ gateHp }) => gateHp > 0);
  const gateId = `gate:${gate.x},${gate.y}`;
  const gateTile = `tile-btn-${gate.x}-${gate.y}`;
  const digest = await game.digest();
  await game.click(gateTile);
  assert.equal(await game.get('battle-input-target').inputValue(), gateId);
  assert.equal(await game.digest(), digest);

  for (let guard = 0; guard < 20; guard += 1) {
    if (game.state.battle?.pendingDuel) {
      await game.command('duel-decline', { type: 'battleRespondDuel', response: 'decline' });
      continue;
    }
    const battle = game.state.battle;
    assert.ok(battle, 'battle settled before the gate attack');
    if (game.activeFaction !== game.playerFactionId) {
      await game.ai('turn');
      continue;
    }
    const actor = battle.units.find(({ id }) => id === 'unit-attacker');
    const command = { type: 'battleAttack', attackerUnitId: actor.id, defenderUnitId: gateId };
    if (previewCommand(game.state, command).valid) {
      const before = battle.gates.find(({ x, y }) => x === gate.x && y === gate.y).gateHp;
      await game.command(gateTile, command);
      const after = game.state.battle.gates.find(({ x, y }) => x === gate.x && y === gate.y).gateHp;
      assert.ok(after < before, `${before} -> ${after}`);
      assert.match(await game.text('battle-feedback'), /城门|交锋/);
      return;
    }
    if (!actor.acted) assert.equal(await moveToward(game, actor, gate), true);
    if (game.state.battle && game.activeFaction === game.playerFactionId) await game.battleEnd();
  }
  assert.fail('gate attack was not reached');
}

async function verifyFormationAndBattle(t, harness, viewport) {
  await harness.run(t, viewport, async (game) => {
    await game.start('modernized', 1, { scenarioId: 'national-campaign' });
    await game.select('input-target-city', 'city-022');
    await game.click('city-tab-military');
    await game.click('btn-open-formation');
    await game.get('formation-slot-0').locator('input').check();
    await game.get('formation-slot-1').locator('input').check();
    await game.click('formation-commander-officer-002');
    assert.equal(await game.get('formation-commander-officer-002').getAttribute('aria-pressed'), 'true');
    const ownPower = (await game.text('formation-power-player')).match(/兵力 (\d+) · 战力 (\d+)/);
    const targetPower = (await game.text('formation-power-target')).match(/守军 (\d+) · 战力 (\d+)/);
    assert.ok(ownPower && Number(ownPower[1]) > 100);
    assert.ok(targetPower && Number(targetPower[1]) > 100);
    assert.equal(Number(ownPower[2]), 0, 'v2 leaves the v3-only battle force preview empty');
    assert.equal(Number(targetPower[2]), 0, 'v2 leaves the v3-only target force preview empty');
    await screenshot(harness, game, viewport, '04-formation-drawer.png');
    const formation = {
      type: 'dispatchExpedition',
      factionId: game.playerFactionId,
      sourceCityId: 'city-001',
      targetCityId: 'city-022',
      commanderId: 'officer-002',
      officerIds: ['officer-001', 'officer-002'],
      supplyFood: 100,
    };
    await game.command('formation-confirm', formation);
    assert.equal(await game.get('battle-board-9x7').isVisible(), true);
    assert.match(await game.text('battle-map-template'), /中原城关|江东水寨|巴蜀山隘|河朔平原/);
    assert.match(await game.text('battle-supply'), /军粮 100/);
    await assertBattleGeometry(game);
    assert.ok(await game.page.locator('[data-terrain="wall"]').count() > 0);
    assert.ok(await game.page.locator('[data-terrain="gate"]').count() > 0);
    assert.ok(await game.page.locator('[data-terrain="camp"]').count() >= 2);
    const meters = game.page.locator('.unit-meter');
    assert.ok(await meters.count() >= 4);
    assert.equal(await meters.evaluateAll((nodes) => nodes.every((node) => {
      const rect = node.getBoundingClientRect();
      const fill = node.querySelector('i')?.getBoundingClientRect();
      return rect.width > 0 && rect.height >= 5 && fill && fill.width > 0 && fill.height >= 5;
    })), true);

    const descriptions = {
      'tactic-fire': /火攻.*林地.*水域伤害减半.*持续 2 轮/,
      'tactic-flood': /水势.*击退一格.*全局持续两轮迟缓.*持续 2 轮/,
      'tactic-ambush': /山地或林地.*扰乱一轮.*持续 1 轮/,
      'tactic-rockfall': /山地.*较高伤害.*持续 2 轮/,
      'tactic-disrupt': /少量伤害.*两轮.*持续 2 轮/,
      'tactic-feint': /降低士气.*击退一格.*持续 2 轮/,
      'tactic-rally': /三十体力.*十五士气.*持续 2 轮/,
      'tactic-heal': /恢复至多八十兵.*医护装备.*持续 2 轮/,
      'tactic-repair': /修复十点耐久.*持续 2 轮/,
    };
    for (const [id, expected] of Object.entries(descriptions)) {
      await game.select('battle-input-tactic', id);
      const text = await game.text('battle-tactic-description');
      assert.match(text, expected, id);
      assert.doesNotMatch(text, rawKeys);
    }
    await screenshot(harness, game, viewport, '05-battle-9x7.png');
    await attackGateThroughUi(game);
    await assertNoInternalIds(game);
  });
}

async function openActiveDuel(game) {
  await game.city('city-023');
  await game.select('input-target-city', 'city-009');
  await game.click('city-tab-military');
  await game.click('btn-open-formation');
  const officerIds = ['officer-058', 'officer-059', 'officer-060'];
  for (let index = 0; index < officerIds.length; index += 1) await game.get(`formation-slot-${index}`).locator('input').check();
  await game.command('formation-confirm', {
    type: 'dispatchExpedition',
    factionId: game.playerFactionId,
    sourceCityId: 'city-023',
    targetCityId: 'city-009',
    commanderId: officerIds[0],
    officerIds,
    supplyFood: 100,
  });

  for (let guard = 0; guard < 30 && !game.state.battle.pendingDuel; guard += 1) {
    const battle = game.state.battle;
    assert.ok(battle, 'battle settled before a duel offer');
    if (game.activeFaction !== game.playerFactionId) {
      await game.ai('turn');
      continue;
    }
    const own = battle.units.filter(({ factionId, troops }) => factionId === game.playerFactionId && troops > 0);
    const enemies = battle.units.filter(({ factionId, troops }) => factionId !== game.playerFactionId && troops > 0);
    let challenge;
    for (const actor of own) for (const target of enemies) {
      const command = { type: 'battleChallengeDuel', challengerUnitId: actor.id, challengedUnitId: target.id };
      if (previewCommand(game.state, command).valid) challenge ??= { actor, target, command };
    }
    if (challenge) {
      await game.click(`unit-btn-${challenge.actor.id}`);
      await game.click(`unit-btn-${challenge.target.id}`);
      await game.command('battle-action-duel', challenge.command);
      break;
    }
    const actor = own.find(({ acted }) => !acted);
    if (actor) {
      const target = enemies.slice().sort((left, right) => Math.abs(left.x - actor.x) + Math.abs(left.y - actor.y)
        - Math.abs(right.x - actor.x) - Math.abs(right.y - actor.y))[0];
      if (!target || !await moveToward(game, actor, target)) await game.battleEnd();
      else if (game.state.battle && game.activeFaction === game.playerFactionId) await game.battleEnd();
    } else await game.battleEnd();
  }
  assert.equal(await game.get('modal-pending-duel').isVisible(), true);
  await game.page.keyboard.press('Escape');
  assert.equal(await game.get('modal-pending-duel').isVisible(), true);
  const accepted = dispatchCommand(game.state, { type: 'battleRespondDuel', response: 'accept' });
  const probed = dispatchCommand(accepted.state, { type: 'duelAction', factionId: game.playerFactionId, action: 'steady' });
  assert.equal(probed.state.battle?.activeDuel?.status, 'active', `seed=${game.seed} cursor=${game.state.prng.cursor}`);
  await game.command('duel-accept', { type: 'battleRespondDuel', response: 'accept' });
  assert.equal(await game.get('modal-active-duel').isVisible(), true);
}

async function assertDuelLock(game) {
  const digest = await game.digest();
  await game.page.keyboard.press('Escape');
  assert.equal(await game.get('modal-active-duel').isVisible(), true);
  assert.equal(await game.digest(), digest);
  const enabled = await game.page.locator('.hud button, .layout button, .layout input, .layout select').evaluateAll((elements) => elements
    .filter((element) => !element.matches(':disabled'))
    .map((element) => element.getAttribute('data-testid')));
  assert.deepEqual(enabled, []);
}

async function verifyActiveDuel(t, harness, viewport) {
  await harness.run(t, viewport, async (game) => {
    await game.start('modernized', 3, { scenarioId: 'national-campaign' });
    await openActiveDuel(game);
    const modal = game.get('modal-active-duel');
    const duelPortraits = modal.locator('img.officer-portrait[width="140"]');
    assert.equal(await duelPortraits.count(), 2);
    assert.equal(await duelPortraits.evaluateAll((nodes) => nodes.every((node) => node.complete && node.naturalWidth === 256 && node.naturalHeight === 256)), true);
    assert.equal(await modal.locator('svg.officer-portrait[data-portrait-mode="svg"]').count(), 0);
    for (const id of ['duel-round', 'duel-martial-0', 'duel-martial-1', 'duel-stamina-0', 'duel-stamina-1', 'duel-hp-0', 'duel-hp-1']) {
      assert.equal(await modal.getByTestId(id).isVisible(), true, id);
    }
    const staminaLabel = modal.locator('label:has([data-testid="duel-stamina-0"])');
    const hpLabel = modal.locator('label:has([data-testid="duel-hp-0"])');
    assert.equal(await staminaLabel.isVisible(), true);
    assert.equal(await hpLabel.isVisible(), true);
    assert.match(await staminaLabel.innerText(), /体力/);
    assert.match(await hpLabel.innerText(), /体魄/);
    await assertDuelLock(game);
    const logBefore = await modal.locator('.duel-round-log p').count();
    const valuesBefore = await Promise.all(['duel-stamina-0', 'duel-stamina-1', 'duel-hp-0', 'duel-hp-1'].map((id) => game.attr(id, 'value')));
    await game.command('duel-action-steady', { type: 'duelAction', factionId: game.playerFactionId, action: 'steady' });
    const valuesAfter = await Promise.all(['duel-stamina-0', 'duel-stamina-1', 'duel-hp-0', 'duel-hp-1'].map((id) => game.attr(id, 'value')));
    assert.ok(await modal.locator('.duel-round-log p').count() > logBefore);
    const duelLog = await modal.getByTestId('duel-round-log').innerText();
    assert.match(duelLog, /沉稳交锋|奋力猛击|谨慎守御|鸣金退回/);
    assert.doesNotMatch(duelLog, /(?<![A-Za-z])(steady|strike|guard|retreat)(?![A-Za-z])/i);
    assert.notDeepEqual(valuesAfter, valuesBefore);
    await screenshot(harness, game, viewport, '06-active-duel.png');
    await game.command('duel-action-skip', { type: 'duelAction', factionId: game.playerFactionId, action: 'steady', skipToEnd: true });
    assert.equal(await game.get('modal-active-duel').count(), 0);
    assert.equal(game.state.battle?.activeDuel?.status, 'resolved');
    assert.ok(await game.events('event-duel-action').count() >= 2);
    await assertNoInternalIds(game);
  });
}

async function verifyScreenshotDigests(t) {
  const records = [];
  for (const name of shots) {
    const path = resolve(screenshotDir, name);
    const size = (await stat(path)).size;
    const hash = createHash('sha256').update(await readFile(path)).digest('hex');
    assert.ok(size > 10_000, `${name} is only ${size} bytes`);
    records.push({ name, size, hash });
    t.diagnostic(`${name} size=${size} sha256=${hash}`);
  }
  assert.equal(new Set(records.map(({ hash }) => hash)).size, 6);
}

const browserNames = process.env.PLAYWRIGHT_BROWSER ? [process.env.PLAYWRIGHT_BROWSER] : ['chromium', 'firefox'];
for (const browserName of browserNames) test(`v2.0-C2 ${browserName} complete UI and interaction proof`, { timeout: 240_000 }, async (t) => {
  const harness = await startHarness(browserName);
  await mkdir(screenshotDir, { recursive: true });
  try {
    for (const viewport of [SMALL, LARGE]) {
      await verifyPortraitsAndFiveCity(t, harness, viewport);
      await verifyStrategicInteractions(t, harness, viewport);
      await verifyFormationAndBattle(t, harness, viewport);
      await verifyActiveDuel(t, harness, viewport);
      t.diagnostic(`${browserName} ${viewport.width}×${viewport.height}: portraits, strategic commands, 9×7 siege and active duel passed`);
    }
    if (browserName === 'chromium') await verifyScreenshotDigests(t);
  } finally {
    await harness.close();
  }
});
