import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { computeReachableTiles, previewAttackForecast, stateDigest, dispatchCommand } from '@bawang-dalu/core-sim';
import { startHarness, SMALL, threatenedCapitalSave } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_4_PROOF_DIR && browser === 'chromium' ? resolve(process.env.V3_4_PROOF_DIR) : null;
let harness;
before(async () => { harness = await startHarness(browser); if (proofDir) await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

function screenshot(game, name) {
  return proofDir ? game.page.screenshot({ path: join(proofDir, name), animations: 'disabled' }) : Promise.resolve();
}

test(`FE floating battle flow and viewport geometry (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.openConfirm({ playerFactionId: 'faction-003' });
    assert.equal(await game.get('ruleset-choice').count(), 0);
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

    let battle = game.state.battle;
    const actor = battle.units.find((unit) => unit.factionId === battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated);
    assert.ok(actor);
    const points = computeReachableTiles(game.state, actor.id).filter((point) => !battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y));
    const step = game.state.step;
    await game.click(`unit-btn-${actor.id}`);
    await game.click(`tile-btn-${points[0].x}-${points[0].y}`);
    const menu = await game.get('battle-float-menu').boundingBox();
    assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= 1280 && menu.y + menu.height <= 720);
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
    await screenshot(game, '03-fe-battle-tactic-submenu-1280.png');
    const windButton = game.get('float-tactic-wind');
    assert.equal(await windButton.isEnabled(), true, 'borrow wind must be a legal submenu');
    await game.click('float-tactic-wind');
    assert.ok(await game.page.locator('[data-testid^="float-wind-"]').count() > 0);
    await game.click('float-menu-back');
    await game.click('battle-formation-toggle');
    assert.ok(await game.page.locator('.battle-formation-menu').isVisible());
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
    await screenshot(game, '05-fe-battle-menu-360x780.png');
    await game.page.setViewportSize(SMALL);
    await game.click('float-action-attack');
    await game.click(`tile-btn-${attackPlan.target.x}-${attackPlan.target.y}`);
    await game.get('battle-float-forecast').waitFor({ state: 'visible' });
    const gateForecastText = await game.text('battle-float-forecast');
    assert.match(gateForecastText, /城门守将/);
    assert.match(gateForecastText, /破门溅射/);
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
    assert.ok(landscapeForecast && landscapeForecast.x >= 0 && landscapeForecast.x + landscapeForecast.width <= 844 && landscapeForecast.y >= 0 && landscapeForecast.y + landscapeForecast.height <= 390);
    const beforeAttack = game.state.step;
    await game.page.setViewportSize(SMALL);
    await game.command('float-confirm-action', { type: 'battleAttack', attackerUnitId: attackPlan.actor.id, defenderUnitId: attackPlan.target.id, moveTo: attackPlan.moveTo });
    assert.equal(game.state.step, beforeAttack + 1, 'forecast confirmation commits one atomic command');
    assert.equal(await game.digest(), stateDigest(game.state));

  });
  if (proofDir) {
    const names = ['01-newgame-single-1280.png', '02-fe-battle-move-menu-1280.png', '03-fe-battle-tactic-submenu-1280.png', '04-fe-battle-gatekeeper-forecast-1280.png', '05-fe-battle-menu-360x780.png', '06-fe-battle-forecast-360x780.png'];
    const records = await Promise.all(names.map(async (name) => {
      const path = join(proofDir, name); const bytes = await readFile(path);
      return { path, bytes: (await stat(path)).size, sha256: createHash('sha256').update(bytes).digest('hex') };
    }));
    assert.ok(records.every(({ bytes }) => bytes > 10000), JSON.stringify(records));
    t.diagnostic(JSON.stringify(records));
  }
});
