import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness, threatenedCapitalSave } from './browser-harness.mjs';
import { deserializeSave, dispatchCommand, serializeSave } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function proof(page, directory, name) {
  if (browser !== 'chromium' || !process.env.V3_6_0_PROOF_DIR) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), animations: 'disabled' });
}

async function intersectionArea(page, first, second) {
  return page.evaluate(([a, b]) => {
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const x = rect(a), y = rect(b);
    if (!x || !y) return null;
    return Math.max(0, Math.min(x.right, y.right) - Math.max(x.left, y.left)) * Math.max(0, Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top));
  }, [first, second]);
}

async function assertStagingClearOfHud(page) {
  for (const selector of ['[data-testid="prebattle-title"]', '[data-testid="prebattle-wave"]', '[data-testid="staging-close"]']) {
    assert.equal(await intersectionArea(page, '.hud', selector), 0, `.hud and ${selector} must not overlap`);
  }
  const hit = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="staging-close"]');
    if (!button) return false;
    const rect = button.getBoundingClientRect();
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === button;
  });
  assert.equal(hit, true, 'close button center must hit staging-close');
}

test(`v3.6 prebattle staging active flow and three viewports (${browser})`, { timeout: 120_000 }, async (t) => {
  const proofDir = process.env.V3_6_0_PROOF_DIR ? resolve(process.env.V3_6_0_PROOF_DIR) : null;
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    await game.city('city-001');
    await game.click('dock-military');
    await game.get('military-prebattle-note').waitFor({ state: 'visible' });
    for (const [width, height] of [[1280, 720], [360, 780]]) {
      await game.page.setViewportSize({ width, height });
      assert.equal(await intersectionArea(game.page, '[data-testid="btn-dock-close"]', '.inspector .panel-heading .emblem-label'), 0);
    }
    await game.page.setViewportSize(SMALL);
    await game.select('input-target-city', 'city-016');
    const beforeOrders = game.state.factions.find((item) => item.id === game.playerFactionId)?.commandsRemaining;
    assert.equal(await game.get('military-prebattle-note').isVisible(), true);
    for (const id of ['action-refill-all', 'action-refill-officer', 'action-change-troop-type']) assert.equal(await game.get(id).count(), 0);
    await proof(game.page, proofDir, '01-strategic-military-simplified-1280.png');
    const sourceOfficer = game.state.officers.find((item) => item.cityId === 'city-001' && item.status === 'stationed');
    assert.ok(sourceOfficer);
    const openCommand = { type: 'openPrebattle', factionId: game.playerFactionId, sourceCityId: 'city-001', targetCityId: 'city-016', commanderId: sourceOfficer.id, officerIds: [sourceOfficer.id] };
    await game.click('btn-open-formation');
    const opened = dispatchCommand(game.state, openCommand);
    assert.equal(opened.outcome, 'applied');
    game.state = opened.state;
    game.eventLog.push(...opened.eventLog);
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'active');
    assert.equal(await game.get('staging-confirm').isVisible(), true);
    await assertStagingClearOfHud(game.page);
    const activeText = await game.get('prebattle-enemy-summary').textContent();
    assert.doesNotMatch(activeText, /敌军：曹操军/);
    assert.doesNotMatch(await game.get('prebattle-staging').textContent(), /孤城无退路/);
    const stagingOrders = await game.page.evaluate(() => document.querySelector('[data-testid="hud-orders-available"]')?.textContent);
    assert.equal(Number(stagingOrders), beforeOrders);
    const firstOfficer = game.state.officers.find((item) => item.cityId === 'city-001' && item.status === 'stationed');
    assert.ok(firstOfficer);
    await game.fill('staging-gold', 4);
    await game.fill('staging-food', 8);
    await game.page.locator('[data-testid="staging-troop-type"]').first().selectOption(firstOfficer.troopType === 'archer' ? 'guard' : 'archer');
    await game.click('staging-position-front');
    assert.equal(Number(await game.page.evaluate(() => document.querySelector('[data-testid="hud-orders-available"]')?.textContent)), beforeOrders);
    await proof(game.page, proofDir, '02-prebattle-active-1280.png');
    for (const viewport of [{ width: 360, height: 780, name: '03-prebattle-mobile-360.png' }, { width: 844, height: 390, name: '04-prebattle-landscape-844.png' }]) {
      await game.page.setViewportSize(viewport);
      await assertStagingClearOfHud(game.page);
      assert.equal(await game.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      await game.get('staging-confirm').scrollIntoViewIfNeeded();
      const box = await game.get('staging-confirm').boundingBox();
      t.diagnostic(`confirm-box-${viewport.width}=${JSON.stringify(box)}`);
      assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width && box.y >= 0 && box.y + box.height <= viewport.height);
      if (viewport.width === 844) assert.ok(viewport.height - (box.y + box.height) >= 8);
      if (viewport.width === 360) {
        await game.page.locator('[data-testid="prebattle-body"]').evaluate((body) => { body.scrollTop = body.scrollHeight; });
        await assertStagingClearOfHud(game.page);
      }
      if (viewport.width === 844) {
        const before = await game.page.evaluate(() => ['staging-free-deploy', 'staging-position-grid'].map((id) => {
          const rect = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom };
        }));
        await game.page.locator('[data-testid="staging-roster"]').evaluate((column) => { column.scrollTop = column.scrollHeight; });
        const after = await game.page.evaluate(() => ['staging-free-deploy', 'staging-position-grid'].map((id) => {
          const rect = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, visible: rect.bottom > 0 && rect.top < innerHeight };
        }));
        assert.deepEqual(after.map(({ top, bottom }) => ({ top, bottom })), before);
        assert.equal(after.every((item) => item.visible), true);
      }
      await proof(game.page, proofDir, viewport.name);
    }
    await game.page.setViewportSize(SMALL);
    await game.page.keyboard.press('Escape');
    await game.page.waitForSelector('[data-testid="prebattle-staging"]', { state: 'detached' });
    const cancelled = dispatchCommand(game.state, { type: 'cancelPrebattle' });
    assert.equal(cancelled.outcome, 'applied');
    game.state = cancelled.state;
    game.eventLog.push(...cancelled.eventLog);
    assert.equal(Number(await game.page.evaluate(() => document.querySelector('[data-testid="hud-orders-available"]')?.textContent)), beforeOrders);
    if (await game.get('btn-open-formation').count() === 0) await game.click('dock-military');
    if (await game.get('btn-open-formation').count() === 0) await game.click('dock-military');
    await game.select('input-target-city', 'city-016');
    await game.click('btn-open-formation');
    const reopened = dispatchCommand(game.state, openCommand);
    assert.equal(reopened.outcome, 'applied', reopened.reason);
    game.state = reopened.state;
    game.eventLog.push(...reopened.eventLog);
    const transition = dispatchCommand(game.state, { type: 'confirmPrebattle' });
    assert.equal(transition.outcome, 'applied', transition.reason);
    game.state = transition.state;
    game.eventLog.push(...transition.eventLog);
    t.diagnostic(`reopen staging=${await game.get('prebattle-staging').count()} confirm=${await game.get('staging-confirm').count()} phase=${await game.attr('hud-phase', 'data-phase')}`);
    await game.click('staging-confirm');
    await game.page.waitForSelector('[data-testid="battle-round"]');
    assert.equal(await game.attr('hud-phase', 'data-phase'), 'battle');
  });
});

test(`v3.6 prebattle staging defense decision (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-001', autoAi: false });
    const saved = deserializeSave(threatenedCapitalSave()).state;
    await game.click('btn-save-load');
    await game.fill('input-import-json', threatenedCapitalSave());
    await game.click('btn-import-json');
    game.syncState(saved);
    await game.checkpoint();
    const source = saved.cities.find((city) => city.id === 'city-022');
    const commander = saved.officers.find((officer) => officer.cityId === source.id && officer.status === 'stationed');
    assert.ok(source && commander);
    const defenseBase = { ...saved, activeFactionId: source.factionId };
    const defenseState = dispatchCommand(defenseBase, { type: 'openPrebattle', factionId: source.factionId, sourceCityId: source.id, targetCityId: 'city-001', commanderId: commander.id }).state;
    await game.click('btn-save-load');
    await game.fill('input-import-json', serializeSave(defenseState));
    await game.click('btn-import-json');
    game.syncState(defenseState);
    await game.checkpoint();
    assert.equal(game.state.phase, 'prebattle');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'defense');
    const digest = await game.digest();
    await game.page.keyboard.press('Escape');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'defense');
    assert.equal(await game.digest(), digest);
    assert.equal(await game.get('staging-retreat-select').isVisible(), true);
    const options = await game.page.locator('[data-testid="staging-retreat-select"] option').count();
    assert.ok(options > 0);
    await game.click('staging-defend');
    await game.page.waitForSelector('[data-testid="battle-round"]');
  });
});

test(`v3.6 proof PNG metadata (${browser})`, async (t) => {
  if (browser !== 'chromium' || !process.env.V3_6_0_PROOF_DIR) return;
  const dir = resolve(process.env.V3_6_0_PROOF_DIR);
  const names = ['01-strategic-military-simplified-1280.png', '02-prebattle-active-1280.png', '03-prebattle-mobile-360.png', '04-prebattle-landscape-844.png'];
  const files = [];
  for (const name of names) {
    const path = join(dir, name); const bytes = await readFile(path); const size = (await stat(path)).size;
    assert.ok(size > 10_000, `${name} should exceed 10 KB`);
    const pngSize = bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20);
    files.push({ name, size, sha256: createHash('sha256').update(bytes).digest('hex'), pngSize });
  }
  assert.equal(new Set(files.map((item) => item.sha256)).size, files.length);
  t.diagnostic(JSON.stringify(files));
});
