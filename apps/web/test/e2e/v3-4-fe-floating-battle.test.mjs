import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { computeReachableTiles, deserializeSave, dispatchCommand, previewAttackForecast, stateDigest } from '@bawang-dalu/core-sim';
import { startHarness, SMALL, threatenedCapitalSave } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_4_PROOF_DIR && browser === 'chromium' ? resolve(process.env.V3_4_PROOF_DIR) : null;
let harness;
before(async () => { harness = await startHarness(browser); if (proofDir) await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

function screenshot(game, name) {
  return proofDir ? game.page.screenshot({ path: join(proofDir, name), animations: 'disabled' }) : Promise.resolve();
}

async function assertProofs(names) {
  const records = await Promise.all(names.map(async (name) => {
    const path = join(proofDir, name); const bytes = await readFile(path);
    return { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  }));
  assert.ok(records.every(({ bytes }) => bytes > 10000), JSON.stringify(records));
  assert.equal(new Set(records.map(({ sha256 }) => sha256)).size, records.length, JSON.stringify(records));
  for (const [index, record] of records.entries()) assert.deepEqual({ width: record.width, height: record.height }, index < 4 ? { width: 1280, height: 720 } : { width: 360, height: 780 }, record.path);
  return records;
}

test(`FE floating battle flow and viewport geometry (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.openConfirm({ playerFactionId: 'faction-003' });
    assert.equal(await game.page.locator('[data-testid="version-switch"]').count(), 0);
    await screenshot(game, '01-newgame-single-1280.png');
    await game.start('modernized', 1, { playerFactionId: 'faction-003', autoAi: false });

    const commander = game.state.officers.find((officer) => officer.id === 'officer-022' && officer.cityId === 'city-009' && officer.troops > 0);
    assert.ok(commander);
    await game.city('city-009');
    await game.click('dock-military');
    await game.select('input-target-city', 'city-023');
    await game.select('input-officer', commander.id);
    await game.fill('input-amount', String(Math.min(180, commander.troops)));
    await game.expedition('city-009', 'city-023', commander.id, Math.min(180, commander.troops));
    assert.ok(game.state.battle);
    if (game.activeFaction !== game.playerFactionId) await game.aiSkipAll();
    for (const id of ['battle-input-target', 'battle-input-tactic', 'battle-mode-move']) assert.equal(await game.get(id).count(), 0, `${id} must be absent`);
    assert.equal(await game.page.locator('.battle-fe-layout .inspector').count(), 0);
    for (const id of ['battle-gate-hp-6-1', 'battle-gate-hp-6-5']) {
      const caption = await game.get(id).boundingBox();
      const tile = await game.get(id.replace('battle-gate-hp-', 'tile-btn-')).boundingBox();
      assert.ok(caption && tile && caption.x >= tile.x - 1 && caption.y >= tile.y - 1 && caption.x + caption.width <= tile.x + tile.width + 1 && caption.y + caption.height <= tile.y + tile.height + 1, `${id} must stay within its gate tile`);
    }

    let battle = game.state.battle;
    const actor = battle.units.find((unit) => unit.factionId === battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated);
    assert.ok(actor);
    const points = computeReachableTiles(game.state, actor.id).filter((point) => !battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y));
    const step = game.state.step;
    await game.click(`unit-btn-${actor.id}`);
    await game.click(`tile-btn-${points[0].x}-${points[0].y}`);
    const menu = await game.get('battle-float-menu').boundingBox();
    assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= 1280 && menu.y + menu.height <= 720);
    const overlap = await game.page.evaluate(({ x, y }) => {
      const menuRect = document.querySelector('[data-testid="battle-float-menu"]').getBoundingClientRect();
      const tileRect = document.querySelector(`[data-testid="tile-btn-${x}-${y}"]`).getBoundingClientRect();
      return menuRect.left < tileRect.right - 1 && menuRect.right > tileRect.left + 1 && menuRect.top < tileRect.bottom - 1 && menuRect.bottom > tileRect.top + 1;
    }, points[0]);
    assert.equal(overlap, false, 'desktop menu must stay outside the hovered destination tile');
    assert.doesNotMatch(await game.text('battle-float-menu'), /invalid |missing |insufficient |not enough /i);
    await screenshot(game, '02-fe-battle-move-menu-1280.png');
    await game.click('float-action-cancel');
    assert.equal(game.state.step, step, 'cancel must not dispatch a move');
    await game.battleEnd();
    await game.aiSkipAll();
    const gatekeeper = game.state.battle.units.find((unit) => unit.factionId !== game.state.battle.activeFactionId && unit.troops > 0 && !unit.eliminated && game.state.battle.gates.some((gate) => gate.x === unit.x && gate.y === unit.y && gate.gateHp > 0));
    assert.ok(gatekeeper, 'defender AI must station a living unit on an intact city gate');

    const findAttackPlan = () => game.state.battle.units.filter((unit) => unit.factionId === game.state.battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated)
      .flatMap((unit) => computeReachableTiles(game.state, unit.id).filter((point) => !game.state.battle.units.some((other) => other.troops > 0 && !other.eliminated && other.x === point.x && other.y === point.y))
        .flatMap((moveTo) => game.state.battle.units.filter((target) => target.factionId !== game.state.battle.activeFactionId && target.troops > 0 && !target.eliminated && game.state.battle.gates.some((gate) => gate.x === target.x && gate.y === target.y && gate.gateHp > 0))
          .filter((target) => Math.abs(target.x - moveTo.x) + Math.abs(target.y - moveTo.y) === 1 && previewAttackForecast(game.state, unit.id, target.id, moveTo).valid).map((target) => ({ actor: unit, moveTo, target }))));
    let attackPlan = findAttackPlan()[0];
    for (let round = 0; !attackPlan && game.state.battle && round < 12; round++) {
      if (game.activeFaction !== game.playerFactionId) { await game.aiSkipAll(); attackPlan = findAttackPlan()[0]; continue; }
      battle = game.state.battle;
      const ready = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated);
      for (const unit of ready) {
        const enemies = battle.units.filter((target) => target.factionId !== battle.activeFactionId && target.troops > 0 && !target.eliminated);
        const destination = computeReachableTiles(game.state, unit.id).filter((point) => !battle.units.some((other) => other.troops > 0 && !other.eliminated && other.x === point.x && other.y === point.y))
          .sort((a, b) => Math.min(...enemies.map((enemy) => Math.abs(enemy.x - a.x) + Math.abs(enemy.y - a.y))) - Math.min(...enemies.map((enemy) => Math.abs(enemy.x - b.x) + Math.abs(enemy.y - b.y))))[0];
        await game.click(`unit-btn-${unit.id}`);
        if (destination) {
          await game.click(`tile-btn-${destination.x}-${destination.y}`);
          await game.command('float-action-wait', { type: 'battleMove', unitId: unit.id, x: destination.x, y: destination.y });
        } else await game.command('float-action-wait', { type: 'battleWait', unitId: unit.id });
        attackPlan = findAttackPlan()[0];
        if (attackPlan) break;
      }
      if (!attackPlan && game.state.battle) await game.battleEnd();
    }
    assert.ok(attackPlan, 'battle turns must yield an attack target after advancing along reachable tiles');

    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    const tacticButton = game.get('float-action-tactic');
    assert.equal(await tacticButton.isEnabled(), true, 'fixture must expose a legal tactic target');
    await game.click('float-action-tactic');
    assert.ok(await game.page.locator('[data-testid^="float-tactic-"]').count() > 0, 'tactic submenu must list learned tactics');
    assert.doesNotMatch(await game.text('battle-float-menu'), /invalid |missing |insufficient |not enough /i);
    await screenshot(game, '03-fe-battle-tactic-submenu-1280.png');
    const windButton = game.get('float-tactic-wind');
    assert.equal(await windButton.isEnabled(), true, 'borrow wind must be a legal submenu');
    await game.click('float-tactic-wind');
    assert.ok(await game.page.locator('[data-testid^="float-wind-"]').count() > 0);
    const escapeStep = game.state.step;
    await game.page.keyboard.press('Escape');
    assert.ok(await game.get('float-action-attack').isVisible(), 'Escape from the wind submenu returns to the main menu');
    await game.page.keyboard.press('Escape');
    assert.equal(game.state.step, escapeStep, 'Escape cancels the move preview without dispatching a command');
    assert.equal(await game.get('battle-float-menu').count(), 0);
    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    assert.ok(await game.get('battle-float-menu').isVisible());
    await game.click('float-menu-close');
    await game.get('battle-float-menu').waitFor({ state: 'hidden' });
    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    await game.click('battle-formation-toggle');
    assert.ok(await game.page.locator('.battle-formation-menu').isVisible());
    await game.click('battle-formation-close');
    await game.page.locator('.battle-formation-menu').waitFor({ state: 'hidden' });
    await game.click('battle-formation-toggle');
    await game.page.keyboard.press('Escape');
    await game.page.locator('.battle-formation-menu').waitFor({ state: 'hidden' });
    await game.click('battle-formation-toggle');
    assert.equal(await game.get('battle-action-retreat').count(), 1);
    assert.equal(await game.get('battle-action-end-turn').count(), 1);
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.page.waitForFunction(() => {
      const menu = document.querySelector('[data-testid="battle-float-menu"]')?.getBoundingClientRect();
      return innerWidth === 360 && document.documentElement.scrollWidth <= 360 && menu && menu.left >= 0 && menu.right <= innerWidth && menu.top >= 0 && menu.bottom <= innerHeight;
    });
    const mobile = await game.page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    const mobileMenu = await game.get('battle-float-menu').boundingBox();
    assert.ok(mobile.scroll <= mobile.width);
    assert.ok(mobileMenu && mobileMenu.x >= 0 && mobileMenu.x + mobileMenu.width <= 360 && mobileMenu.y >= 0 && mobileMenu.y + mobileMenu.height <= 780, JSON.stringify(mobileMenu));
    const mobileButtons = await game.page.locator('[data-testid^="float-action-"]').evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { height: rect.height, visible: rect.width > 0 && rect.height > 0 };
    }));
    assert.equal(mobileButtons.length, 7);
    assert.ok(mobileButtons.every((button) => button.visible && button.height >= 40), JSON.stringify(mobileButtons));
    const mobileBoard = await game.get('game-canvas').boundingBox();
    const exposedGate = await game.get('tile-btn-6-1').boundingBox();
    assert.ok(mobileBoard && mobileBoard.y < mobileMenu.y, 'the tactical board top stays visible above the bottom drawer');
    assert.ok(exposedGate && exposedGate.y + exposedGate.height <= mobileMenu.y + 1, 'the upper gate tile remains exposed above the drawer');
    await screenshot(game, '05-fe-battle-menu-360x780.png');
    await game.page.setViewportSize({ width: 844, height: 390 });
    await game.page.waitForFunction(() => {
      const menu = document.querySelector('[data-testid="battle-float-menu"]')?.getBoundingClientRect();
      return menu && menu.left >= 0 && menu.right <= innerWidth && menu.top >= 0 && menu.bottom <= innerHeight;
    });
    const landscapeMenu = await game.get('battle-float-menu').boundingBox();
    const landscapeButtons = await game.page.locator('[data-testid^="float-action-"]').evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      const menu = document.querySelector('[data-testid="battle-float-menu"]').getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, menuLeft: menu.left, menuRight: menu.right, menuTop: menu.top, menuBottom: menu.bottom, visible: rect.width > 0 && rect.height > 0 };
    }));
    assert.ok(landscapeMenu && landscapeMenu.x >= 0 && landscapeMenu.x + landscapeMenu.width <= 844 && landscapeMenu.y >= 0 && landscapeMenu.y + landscapeMenu.height <= 390);
    assert.equal(landscapeButtons.length, 7);
    assert.ok(landscapeButtons.every((button) => button.visible && button.left >= button.menuLeft && button.right <= button.menuRight && button.top >= button.menuTop && button.bottom <= button.menuBottom && button.bottom <= 390), JSON.stringify(landscapeButtons));
    assert.equal(await game.get('btn-hud-expand').isVisible(), false, 'expanded HUD must not show the duplicate expand button');
    assert.equal(await game.get('btn-hud-collapse').isVisible(), true);
    const globalGeometry = await game.page.evaluate(() => ({
      shell: document.querySelector('.shell')?.getBoundingClientRect().toJSON(),
      layout: document.querySelector('.battle-fe-layout')?.getBoundingClientRect().toJSON(),
      stage: document.querySelector('.battle-fe-layout .stage')?.getBoundingClientRect().toJSON(),
      bar: document.querySelector('.battle-global-bar')?.getBoundingClientRect().toJSON(),
      buttons: [...document.querySelectorAll('.battle-global-bar > button')].map((button) => button.getBoundingClientRect().toJSON()),
    }));
    assert.ok(globalGeometry.buttons.every(({ bottom }) => bottom <= 390), JSON.stringify(globalGeometry));
    const landscapeCancelStep = game.state.step;
    await game.click('float-action-cancel');
    assert.equal(game.state.step, landscapeCancelStep, 'landscape cancel is clickable and has no command side effect');
    assert.equal(await game.get('battle-float-menu').count(), 0);
    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    await game.page.setViewportSize(SMALL);
    await game.click('float-action-attack');
    await game.click(`tile-btn-${attackPlan.target.x}-${attackPlan.target.y}`);
    await game.get('battle-float-forecast').waitFor({ state: 'visible' });
    const gateForecastText = await game.text('battle-float-forecast');
    assert.match(gateForecastText, /城门守将/);
    assert.match(gateForecastText, /破门溅射/);
    assert.doesNotMatch(gateForecastText, /invalid |missing |insufficient |not enough /i);
    await game.page.keyboard.press('Escape');
    await game.get('battle-float-forecast').waitFor({ state: 'hidden' });
    await game.page.keyboard.press('Escape');
    await game.get('battle-float-menu').waitFor({ state: 'hidden' });
    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    await game.click('float-action-attack');
    await game.click(`tile-btn-${attackPlan.target.x}-${attackPlan.target.y}`);
    await game.get('battle-float-forecast').waitFor({ state: 'visible' });
    await game.click('float-forecast-close');
    await game.get('battle-float-forecast').waitFor({ state: 'hidden' });
    await game.page.keyboard.press('Escape');
    await game.get('battle-float-menu').waitFor({ state: 'hidden' });
    await game.click(`unit-btn-${attackPlan.actor.id}`);
    await game.click(`tile-btn-${attackPlan.moveTo.x}-${attackPlan.moveTo.y}`);
    await game.click('float-action-attack');
    await game.click(`tile-btn-${attackPlan.target.x}-${attackPlan.target.y}`);
    await game.get('battle-float-forecast').waitFor({ state: 'visible' });
    await game.page.keyboard.press('Escape');
    await game.get('battle-float-forecast').waitFor({ state: 'hidden' });
    await game.click(`tile-btn-${attackPlan.target.x}-${attackPlan.target.y}`);
    await game.get('battle-float-forecast').waitFor({ state: 'visible' });
    const gateForecastBox = await game.get('battle-float-forecast').boundingBox();
    assert.ok(gateForecastBox && gateForecastBox.x >= 0 && gateForecastBox.x + gateForecastBox.width <= 1280 && gateForecastBox.y >= 0 && gateForecastBox.y + gateForecastBox.height <= 720);
    await screenshot(game, '04-fe-battle-gatekeeper-forecast-1280.png');
    await game.page.setViewportSize({ width: 360, height: 780 });
    const forecast = await game.get('battle-float-forecast').boundingBox();
    assert.ok(forecast && forecast.x >= 0 && forecast.x + forecast.width <= 360 && forecast.y >= 0 && forecast.y + forecast.height <= 780);
    await screenshot(game, '06-fe-battle-forecast-360x780.png');
    await game.page.setViewportSize({ width: 844, height: 390 });
    const landscape = await game.page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    const landscapeForecast = await game.get('battle-float-forecast').boundingBox();
    assert.ok(landscape.scroll <= landscape.width);
    assert.ok(landscapeForecast && landscapeForecast.x >= 0 && landscapeForecast.x + landscapeForecast.width <= 844 && landscapeForecast.y >= 0 && landscapeForecast.y + landscapeForecast.height <= 390, `landscape forecast out of viewport: ${JSON.stringify(landscapeForecast)}`);
    const beforeAttack = game.state.step;
    const attackCommand = { type: 'battleAttack', attackerUnitId: attackPlan.actor.id, defenderUnitId: attackPlan.target.id, moveTo: attackPlan.moveTo };
    const expected = dispatchCommand(game.state, attackCommand);
    assert.equal(expected.outcome, 'applied');
    await game.page.keyboard.press('Enter');
    await game.page.waitForFunction((digest) => document.querySelector('[data-testid="hud-digest"]')?.textContent?.trim() === digest, stateDigest(expected.state));
    assert.equal(expected.state.step, beforeAttack + 1, 'Enter commits one atomic forecast command');
    assert.equal(await game.digest(), stateDigest(expected.state));
    const resolvedStep = game.state.step;
    await game.get('melee-stage').waitFor({ state: 'visible' });
    await game.click('skip-fx');
    assert.equal(await game.get('melee-stage').count(), 0, 'skip must unmount the stage immediately');
    assert.equal(game.state.step, resolvedStep, 'dismissing VFX must not submit another command');

  });
  if (proofDir) {
    const names = ['01-newgame-single-1280.png', '02-fe-battle-move-menu-1280.png', '03-fe-battle-tactic-submenu-1280.png', '04-fe-battle-gatekeeper-forecast-1280.png', '05-fe-battle-menu-360x780.png', '06-fe-battle-forecast-360x780.png'];
    t.diagnostic(JSON.stringify(await assertProofs(names)));
  }
});

test(`capital defense, ally traversal, and gate selection (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-001', autoAi: false });
    const saved = deserializeSave(threatenedCapitalSave()).state;
    await game.click('btn-save-load');
    await game.fill('input-import-json', threatenedCapitalSave());
    await game.click('btn-import-json');
    game.syncState(saved);
    await game.checkpoint();
    await game.end();
    if (game.activeFaction !== game.playerFactionId && !game.state.battle) await game.aiSkipAll();
    assert.equal(game.state.battle?.targetCityId, 'city-001', 'threatened capital save must enter the city-001 siege');
    if (game.activeFaction !== game.playerFactionId) await game.aiSkipAll();
    let battle = game.state.battle;
    assert.ok(battle && battle.gates?.some((gate) => gate.x === 6 && gate.y === 2 && gate.gateHp > 0));

    const actor = battle.units.find((unit) => unit.factionId === game.playerFactionId && unit.troops > 0 && !unit.eliminated && !unit.acted);
    assert.ok(actor);
    await game.click(`unit-btn-${actor.id}`);
    const reachable = computeReachableTiles(game.state, actor.id);
    const friendly = battle.units.find((unit) => unit.id !== actor.id && unit.factionId === actor.factionId && unit.troops > 0 && !unit.eliminated && reachable.some((point) => Math.abs(point.x - unit.x) + Math.abs(point.y - unit.y) > 1));
    assert.ok(friendly, 'fixture must contain a living ally with traversable tiles behind it');
    const behind = reachable.find((point) => Math.abs(point.x - friendly.x) + Math.abs(point.y - friendly.y) > 1 && !battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y));
    assert.ok(behind);
    assert.equal(await game.attr(`tile-btn-${friendly.x}-${friendly.y}`, 'data-reachable'), 'false');
    assert.equal(await game.attr(`tile-btn-${behind.x}-${behind.y}`, 'data-reachable'), 'true');

    const gate = battle.gates.find((item) => item.x === 6 && item.y === 2 && item.gateHp > 0);
    const gateReach = reachable.find((point) => point.x === gate.x && point.y === gate.y);
    if (gateReach) {
      await game.click(`tile-btn-${gate.x}-${gate.y}`);
      await game.command('float-action-wait', { type: 'battleMove', unitId: actor.id, x: gate.x, y: gate.y });
    } else {
      await game.click(`tile-btn-${behind.x}-${behind.y}`);
      await game.command('float-action-wait', { type: 'battleMove', unitId: actor.id, x: behind.x, y: behind.y });
    }
    await game.battleEnd();
    while (game.activeFaction !== game.playerFactionId && game.state.battle) await game.aiSkipAll();
    battle = game.state.battle;
    const gateUnit = battle.units.find((unit) => unit.factionId === game.playerFactionId && unit.x === gate.x && unit.y === gate.y && unit.troops > 0 && !unit.eliminated);
    assert.ok(gateUnit, 'defender must hold an intact gate tile');
    await game.click(`tile-btn-${gate.x}-${gate.y}`);
    assert.equal(await game.attr(`unit-btn-${gateUnit.id}`, 'aria-pressed'), 'true');
    await game.click(`tile-btn-${gate.x}-${gate.y}`);
    await game.command('float-action-wait', { type: 'battleWait', unitId: gateUnit.id });
    assert.equal(await game.digest(), stateDigest(game.state));

  });
});

test(`first-turn empty gate attack forecast (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-001', autoAi: false });
    await game.city('city-001');
    await game.click('dock-military');
    await game.select('input-target-city', 'city-016');
    await game.select('input-officer', 'officer-001');
    await game.fill('input-amount', '200');
    await game.command('action-dispatch-expedition', {
      type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-001', targetCityId: 'city-016', commanderId: 'officer-001', troops: 200,
    });
    assert.equal(game.state.battle?.targetCityId, 'city-016');
    assert.equal(game.activeFaction, game.playerFactionId);

    await game.click('unit-btn-unit-attacker');
    await game.click('tile-btn-5-3');
    await game.click('float-action-attack');
    await game.click('tile-btn-6-3');
    const forecast = game.get('battle-float-forecast');
    await forecast.waitFor({ state: 'visible' });
    const forecastText = await forecast.innerText();
    assert.match(forecastText, /攻门预测/);
    assert.match(forecastText, /城门耐久 91\/91/);
    assert.match(forecastText, /破门 · 无箭雨反击|邻近守军箭雨/);
    assert.doesNotMatch(forecastText, /invalid |missing |insufficient |not enough /i);

    const gate = game.state.battle.gates.find(({ x, y }) => x === 6 && y === 3);
    assert.equal(gate?.gateHp, 91);
    const before = game.digest();
    await game.command('float-confirm-action', {
      type: 'battleAttack', attackerUnitId: 'unit-attacker', defenderUnitId: 'gate:6,3', moveTo: { x: 5, y: 3 },
    });
    assert.notEqual(game.state.battle.gates.find(({ x, y }) => x === 6 && y === 3)?.gateHp, gate.gateHp);
    assert.equal(await game.digest(), stateDigest(game.state));
    assert.notEqual(await game.digest(), before);
  });
});
