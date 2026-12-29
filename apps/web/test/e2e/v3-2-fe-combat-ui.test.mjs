import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { computeReachableTiles, previewCommand } from '@bawang-dalu/core-sim';
import { startHarness, SMALL } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(browser); });
after(async () => { await harness?.close(); });

test(`single-engine FE floating combat UI (${browser})`, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 2, { playerFactionId: 'faction-003', autoAi: true });
    const sourceCityId = 'city-009';
    const source = game.state.cities.find(({ id }) => id === sourceCityId);
    const commander = game.state.officers.find((officer) => officer.cityId === sourceCityId && officer.troops > 0);
    const target = game.state.cities.find((city) => city.factionId !== game.playerFactionId && city.id !== sourceCityId
      && previewCommand(game.state, { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId, targetCityId: city.id, commanderId: commander?.id ?? '', troops: Math.min(180, commander?.troops ?? 0) }).valid);
    assert.ok(source && commander && target, '24-city fixture must have a legal expedition');
    await game.city(sourceCityId);
    await game.click('dock-military');
    await game.select('input-target-city', target.id);
    await game.select('input-officer', commander.id);
    await game.fill('input-amount', Math.min(180, commander.troops));
    await game.expedition(sourceCityId, target.id, commander.id, Math.min(180, commander.troops));
    assert.ok(game.state.battle);
    assert.equal(await game.get('battle-input-target').count(), 0);
    assert.equal(await game.get('battle-input-tactic').count(), 0);
    assert.equal(await game.get('battle-mode-move').count(), 0);
    assert.equal(await game.page.locator('.battle-fe-layout .inspector').count(), 0);

    const actor = game.state.battle.units.find((unit) => unit.factionId === game.state.battle.activeFactionId && !unit.acted && unit.troops > 0 && !unit.eliminated);
    assert.ok(actor, 'attacking faction must have a ready unit');
    const reachable = computeReachableTiles(game.state, actor.id).find((point) => !game.state.battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y));
    assert.ok(reachable, 'ready unit must have an unoccupied reachable tile');
    const step = game.state.step;
    await game.click(`unit-btn-${actor.id}`);
    await game.click(`tile-btn-${reachable.x}-${reachable.y}`);
    assert.equal(await game.get('battle-float-menu').isVisible(), true);
    const menu = await game.get('battle-float-menu').boundingBox();
    assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= 1280 && menu.y + menu.height <= 720, `menu must fit: ${JSON.stringify(menu)}`);
    assert.equal(await game.get('float-action-wait').isEnabled(), true);
    await game.click('float-action-cancel');
    assert.equal(game.state.step, step, 'cancelling the proposed move must not commit a command');
    assert.equal(await game.get('battle-float-menu').count(), 0);

    const mobilePoint = computeReachableTiles(game.state, actor.id).find((point) => !game.state.battle.units.some((unit) => unit.troops > 0 && !unit.eliminated && unit.x === point.x && unit.y === point.y));
    assert.ok(mobilePoint);
    await game.click(`tile-btn-${mobilePoint.x}-${mobilePoint.y}`);
    assert.equal(await game.get('battle-float-menu').isVisible(), true);
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.page.waitForFunction(() => {
      const menu = document.querySelector('[data-testid="battle-float-menu"]')?.getBoundingClientRect();
      return innerWidth === 360 && menu && menu.left >= 0 && menu.right <= innerWidth && menu.top >= 0 && menu.bottom <= innerHeight;
    });
    const size = await game.page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(size.scroll <= size.width, `battle layout overflows: ${JSON.stringify(size)}`);
    const mobileMenu = await game.get('battle-float-menu').boundingBox();
    assert.ok(mobileMenu && mobileMenu.x >= 0 && mobileMenu.x + mobileMenu.width <= 360 && mobileMenu.y + mobileMenu.height <= 780,
      `mobile menu must fit: ${JSON.stringify(mobileMenu)}`);
    await game.page.setViewportSize({ width: 844, height: 390 });
    const landscape = await game.page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(landscape.scroll <= landscape.width, `landscape battle layout overflows: ${JSON.stringify(landscape)}`);
    await game.click('float-action-cancel');
  });
});
