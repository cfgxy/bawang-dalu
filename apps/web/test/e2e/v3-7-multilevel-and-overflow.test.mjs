import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness, threatenedCapitalSave } from './browser-harness.mjs';
import { computeFactionOrderBudget, deserializeSave, previewLevyV36, serializeSave } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = process.env.V3_7_0_PROOF_DIR ? resolve(process.env.V3_7_0_PROOF_DIR) : null;
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function capture(page, name, width, height) {
  if (browser !== 'chromium' || !proofDir) return;
  await mkdir(proofDir, { recursive: true });
  await page.screenshot({ path: join(proofDir, name), animations: 'disabled' });
  const bytes = await readFile(join(proofDir, name));
  assert.ok(bytes.length > 10_000, `${name} must be larger than 10 KB`);
  assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, `${width}x${height}`);
}

test(`v3.7 enemy city active prebattle end to end (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, { width: 360, height: 780 }, async (game) => {
    await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    await game.city('city-001');
    await game.openAction('military', 'expedition');
    const options = await game.get('expedition-target').locator('option').allTextContents();
    assert.equal(options.some((label) => /许昌|洛阳/.test(label)), false);
    await game.select('expedition-target', 'city-022');
    assert.match(await game.text('expedition-target-meta'), /刘备军/);
    assert.match(await game.text('expedition-target-meta'), /道路|road|守军估算/);
    await capture(game.page, '02-mobile-360-l3-expedition-enemy.png', 360, 780);
    await game.click('btn-open-formation');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'active');
    await capture(game.page, '06-mobile-360-prebattle-active-enemy.png', 360, 780);
    const officerInput = game.page.locator('.prebattle-staging input[type="number"]').first();
    assert.equal(await officerInput.count(), 1, 'active staging troop allocation must be available');
    await officerInput.fill('40');
    assert.ok(await game.get('staging-troop-type').count() > 0, 'active staging troop type must be available');
    await game.get('staging-troop-type').first().selectOption({ index: 1 });
    assert.ok(await game.get('staging-position-front').count() > 0, 'active staging position must be available');
    await game.click('staging-position-front');
    await game.fill('staging-gold', 20);
    await game.fill('staging-food', 40);
    await game.page.keyboard.press('Escape');
    await game.page.waitForSelector('[data-testid="prebattle-staging"]', { state: 'detached' });
    assert.equal(await game.attr('strategic-action', 'data-action'), 'expedition');
    assert.equal(await game.get('expedition-target').inputValue(), 'city-022');
    await game.click('btn-open-formation');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'active');
    await game.click('staging-confirm');
    await game.get('battle-round').waitFor({ state: 'visible' });
    assert.equal(await game.attr('hud-phase', 'data-phase'), 'battle');
    await capture(game.page, '10-mobile-360-tactical-battle.png', 360, 780);
  });
});

test(`v3.7 AI passive defense pending resume defend and retreat (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-001', autoAi: true });
    await game.click('btn-save-load');
    const save = threatenedCapitalSave();
    const expectedDefenders = deserializeSave(save).state.officers.filter((officer) => officer.cityId === 'city-001' && officer.status === 'stationed').map((officer) => officer.name);
    await game.fill('input-import-json', save);
    await game.click('btn-import-json');
    await game.get('action-end-turn').click();
    await game.page.waitForFunction(() => document.querySelector('[data-testid="hud-phase"]')?.dataset.phase === 'prebattle');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'defense');
    const digest = await game.digest();
    const defenders = await game.get('prebattle-roster').innerText().catch(() => game.get('prebattle-staging').innerText());
    assert.ok(expectedDefenders.length > 0 && expectedDefenders.every((name) => defenders.includes(name)), `defending officers must be the city-001 roster: ${expectedDefenders}`);
    assert.doesNotMatch(defenders, /officer-055|officer-056|officer-057/, 'attacking city-022 officers must not appear in the defense roster');
    if (browser === 'chromium') {
      await game.page.setViewportSize({ width: 360, height: 780 });
      await capture(game.page, '07-mobile-360-prebattle-defense-ai.png', 360, 780);
      await game.page.setViewportSize(SMALL);
    }
    await game.page.keyboard.press('Escape');
    await game.get('prebattle-pending').waitFor({ state: 'visible' });
    const pending = await game.attr('prebattle-pending', 'data-pending-id');
    assert.ok(pending);
    assert.equal(await game.get('action-end-turn').isDisabled(), true);
    assert.equal(await game.digest(), digest);
    if (browser === 'chromium') {
      await game.page.setViewportSize({ width: 360, height: 780 });
      assert.equal(await game.page.locator('.inspector:visible').count(), 0);
      await capture(game.page, '07b-mobile-360-prebattle-pending.png', 360, 780);
      await game.page.setViewportSize(SMALL);
    }
    await game.click('prebattle-resume');
    assert.equal(await game.attr('prebattle-staging', 'data-mode'), 'defense');
    await game.click('staging-defend');
    await game.get('battle-round').waitFor({ state: 'visible' });
  });

  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 1, { playerFactionId: 'faction-001', autoAi: true });
    await game.click('btn-save-load');
    const save = threatenedCapitalSave();
    const initial = deserializeSave(save).state;
    const initialDefenders = initial.officers.filter((officer) => officer.cityId === 'city-001' && officer.status === 'stationed').map((officer) => officer.id);
    const initialAttackers = ['officer-056'];
    const attackerOrders = initial.factions.find((faction) => faction.id === 'faction-006').ordersUsedThisTurn;
    await game.fill('input-import-json', save);
    await game.click('btn-import-json');
    await game.get('action-end-turn').click();
    await game.page.waitForFunction(() => document.querySelector('[data-testid="hud-phase"]')?.dataset.phase === 'prebattle');
    await game.get('staging-retreat').waitFor({ state: 'visible' });
    const retreatCityId = await game.get('staging-retreat-select').locator('select').inputValue();
    await game.click('staging-retreat');
    assert.ok(await game.get('staging-retreat-confirm').count() > 0, 'retreat confirmation control is required');
    await game.click('staging-retreat-confirm');
    await game.page.waitForFunction(() => document.querySelector('[data-testid="hud-phase"]')?.dataset.phase !== 'prebattle');
    await game.click('btn-save-load');
    await game.click('btn-save-local');
    const committed = deserializeSave(await game.slot()).state;
    const settled = committed.events.findLast((item) => item.type === 'event-battle-settled');
    assert.equal(committed.cities.find((city) => city.id === 'city-001')?.factionId, 'faction-006');
    assert.ok(initialDefenders.every((id) => committed.officers.find((officer) => officer.id === id)?.cityId === retreatCityId), 'defender officers must migrate to the selected retreat city');
    assert.ok(initialAttackers.every((id) => committed.officers.find((officer) => officer.id === id)?.cityId === 'city-001'), `attacker expedition officers must move into the captured city: ${JSON.stringify(initialAttackers.map((id) => [id, committed.officers.find((officer) => officer.id === id)?.cityId, committed.officers.find((officer) => officer.id === id)?.status]))}`);
    assert.ok(committed.factions.find((faction) => faction.id === 'faction-006').ordersUsedThisTurn > attackerOrders, 'attacker order must be consumed');
    assert.ok(settled?.ledger?.conserved, 'retreat battle ledger must conserve resources');
  });
});

test(`v3.7 multilevel strategic orders and readonly city (${browser})`, { timeout: 120_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    await game.start('modernized', 736, { playerFactionId: 'faction-001', autoAi: false });
    for (const category of ['domestic', 'personnel', 'military', 'diplomacy', 'intel']) {
      await game.click(`dock-${category}`);
      assert.equal(await game.get('strategic-submenu').isVisible(), true);
      assert.equal(await game.page.evaluate(() => document.documentElement.scrollHeight <= document.documentElement.clientHeight), true);
    }
    await game.city('city-001');
    await game.openAction('military', 'levy');
    const officers = game.state.officers.filter((item) => item.cityId === 'city-001' && item.status === 'stationed');
    assert.ok(officers.length);
    await game.select('levy-officer-select', officers[0].id);
    for (const amount of [60, 120]) {
      await game.fill('levy-amount', amount);
      const preview = previewLevyV36(game.state.cities.find((city) => city.id === 'city-001'), game.state.officers.find((officer) => officer.id === officers[0].id), 10000, amount);
      assert.equal(Number(await game.text('levy-population')), game.state.cities.find((city) => city.id === 'city-001').population);
      assert.equal(Number(await game.text('levy-loyalty')), game.state.cities.find((city) => city.id === 'city-001').order ?? 50);
      assert.equal(Number(await game.text('levy-cap')), preview.levyCap);
      assert.equal(Number(await game.text('levy-cost-gold')), preview.goldCost);
      assert.equal(Number(await game.text('levy-cost-food')), preview.foodCost);
      assert.equal(Number(await game.text('levy-cost-loyalty')), -preview.orderDelta);
    }
    await game.fill('levy-amount', 60);
    const levyBefore = structuredClone(game.state.cities.find((city) => city.id === 'city-001'));
    const levyPreview = previewLevyV36(levyBefore, game.state.officers.find((officer) => officer.id === officers[0].id), 10000, 60);
    const beforeLevyDigest = await game.digest();
    await game.click('action-levy-troops');
    assert.notEqual(await game.digest(), beforeLevyDigest);
    await game.click('btn-save-load');
    await game.click('btn-save-local');
    const levyCommitted = deserializeSave(await game.slot()).state;
    const levyAfter = levyCommitted.cities.find((city) => city.id === 'city-001');
    assert.equal(levyAfter.population - levyBefore.population, levyPreview.populationDelta);
    assert.equal(levyAfter.gold - levyBefore.gold, -levyPreview.goldCost);
    assert.equal(levyAfter.food - levyBefore.food, -levyPreview.foodCost);
    assert.equal(levyAfter.order - levyBefore.order, -levyPreview.orderDelta);
    assert.equal(levyAfter.garrison - levyBefore.garrison, 60);
    await game.click('btn-close-save-load');
    await game.openAction('military', 'levy');
    await game.fill('levy-amount', 15);
    assert.match(await game.text('strategic-action'), /征募需按 10 人递增/);
    assert.equal(await game.get('action-levy-troops').isDisabled(), true);
    await game.page.setViewportSize({ width: 360, height: 780 });
    await capture(game.page, '03-mobile-360-l3-levy-2x2.png', 360, 780);
    const levyGap = await game.page.evaluate(() => {
      const input = document.querySelector('[data-testid="levy-amount"]')?.getBoundingClientRect();
      const preview = document.querySelector('[data-testid="levy-preview"]')?.getBoundingClientRect();
      return input && preview ? preview.top - input.bottom : null;
    });
    assert.ok(levyGap > 0, `levy input and preview need a positive gap, got ${levyGap}`);
    await game.page.setViewportSize(SMALL);
    await game.openAction('military', 'transport');
    assert.ok(await game.get('transport-target').locator('option').count() > 1);
    await game.openAction('personnel', 'move-officer');
    assert.ok(await game.get('move-target').locator('option').count() > 1);
    await game.city('city-001');
    await game.openAction('domestic', 'develop-farm');
    await game.click('action-develop-farm');
    await game.openAction('domestic', 'undo');
    assert.equal(await game.get('action-undo').isDisabled(), false);
    await game.click('action-undo');
    if (await game.get('result-dismiss').count()) await game.click('result-dismiss');
    for (const cityId of ['city-010', 'city-016']) {
      assert.equal(await game.get(`city-btn-${cityId}`).count(), 1, `${cityId} must be present for the readonly audit`);
      await game.city(cityId);
      await game.click('dock-military');
      assert.equal(await game.get('city-readonly-summary').count(), 1);
      assert.equal(await game.page.locator('.inspector input:not(:disabled), .inspector select:not(:disabled), .inspector textarea:not(:disabled), .inspector button[data-testid^="action-"]:not(:disabled), .inspector button[data-testid^="submenu-action-"]:not(:disabled), .inspector [data-testid="btn-open-formation"]:not(:disabled)').count(), 0);
      await game.click('dock-domestic');
      assert.equal(await game.get('city-readonly-summary').count(), 1);
      assert.equal(await game.page.locator('.inspector input:not(:disabled), .inspector select:not(:disabled), .inspector textarea:not(:disabled), .inspector button[data-testid^="action-"]:not(:disabled), .inspector button[data-testid^="submenu-action-"]:not(:disabled), .inspector [data-testid="btn-open-formation"]:not(:disabled)').count(), 0);
      await game.click('btn-dock-close');
    }
  });
});

test(`v3.7 four viewport overflow and surface audit (${browser})`, { timeout: 180_000 }, async (t) => {
  const viewports = [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 720 }];
  const assertSurface = async (page, viewport, label) => {
    const result = await page.evaluate(() => {
      const selectors = ['.officer-detail', '.officer-stats', 'progress', '.dashboard-card', '.officer-card', '.codex-controls fieldset', '.codex-entry small', '.audio-dialog .field'];
      const clipped = selectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => {
        const parent = element.parentElement?.getBoundingClientRect(); const rect = element.getBoundingClientRect();
        return parent && rect.width && (rect.left < parent.left - 1 || rect.right > parent.right + 1) ? `${selector}:${rect.left}-${rect.right}/${parent.left}-${parent.right}` : null;
      }).filter(Boolean));
      return { scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth, clipped };
    });
    assert.ok(result.scroll <= result.width, `${label} ${viewport.width}: ${JSON.stringify(result)}`);
    assert.deepEqual(result.clipped, [], `${label} ${viewport.width}: ${JSON.stringify(result.clipped)}`);
  };
  const openHudAction = async (game, id) => {
    if (!(await game.get(id).isVisible().catch(() => false))) await game.click('btn-hud-menu');
    await game.click(id);
  };
  await harness.run(t, SMALL, async (game) => {
    await game.page.setViewportSize({ width: 844, height: 390 });
    const titleFit = await game.page.evaluate(() => {
      const buttons = [...document.querySelectorAll('.title-menu button')];
      const bottom = buttons.at(-1)?.getBoundingClientRect();
      return { scrollHeight: document.documentElement.scrollHeight, bottom: bottom ? { top: bottom.top, bottom: bottom.bottom } : null };
    });
    assert.ok(titleFit.scrollHeight <= 390, `title document overflowed: ${JSON.stringify(titleFit)}`);
    assert.ok(titleFit.bottom && titleFit.bottom.top >= 0 && titleFit.bottom.bottom <= 390, `bottom menu button clipped: ${JSON.stringify(titleFit)}`);
    await capture(game.page, '11-landscape-844-title.png', 844, 390);
    await game.page.setViewportSize(SMALL);
    await game.start('modernized', 21, { playerFactionId: 'faction-001', autoAi: false });
    for (const viewport of viewports) {
      await game.page.setViewportSize(viewport);
      const audit = await game.page.evaluate(() => {
        const selectors = ['.officer-detail', '.officer-stats', 'progress', '.dashboard-card', '.officer-card', '.codex-controls fieldset', '.codex-entry small', '.audio-dialog .field'];
        const clipped = selectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => {
          const parent = element.parentElement?.getBoundingClientRect(); const rect = element.getBoundingClientRect();
          return parent && rect.width && (rect.left < parent.left - 1 || rect.right > parent.right + 1) ? `${selector}:${rect.left}-${rect.right}/${parent.left}-${parent.right}` : null;
        }).filter(Boolean));
        return { scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth, clipped };
      });
      assert.ok(audit.scroll <= audit.width, JSON.stringify(audit));
      assert.deepEqual(audit.clipped, []);
      for (const selector of ['.inspector', '.dialog', '.prebattle-staging']) {
        if (!(await game.page.locator(selector).count())) continue;
        const widths = await game.page.locator(selector).first().evaluate((element) => { const before = element.scrollLeft; element.scrollLeft = 20; const attempted = element.scrollLeft; element.scrollLeft = before; return [element.scrollWidth, element.clientWidth, attempted]; });
        assert.ok(widths[0] <= widths[1] && widths[2] === 0, `${selector}: ${widths}`);
      }
    }
    for (const viewport of viewports) {
      await game.page.setViewportSize(SMALL);
      await openHudAction(game, 'btn-dashboard');
      for (const tab of ['cities', 'officers', 'diplomacy']) {
        await game.click(`dashboard-tab-${tab}`);
        await game.page.setViewportSize(viewport);
        await assertSurface(game.page, viewport, `dashboard-${tab}`);
      }
      await game.page.setViewportSize(SMALL);
      await game.click('btn-close-dashboard');

      await openHudAction(game, 'btn-open-codex-session');
      await game.page.setViewportSize(viewport);
      await game.get('codex-filter').waitFor({ state: 'visible' });
      await game.get('codex-search').fill('曹操');
      await game.get('codex-search').fill('');
      await game.get('codex-entry-officer-001').waitFor({ state: 'visible' }).catch(() => {});
      await game.page.locator('.codex-grid').evaluate((grid) => { grid.scrollTop = grid.scrollHeight; });
      await assertSurface(game.page, viewport, 'codex');
      const codexOverlap = await game.page.locator('.dialog-sticky-header').evaluate((header) => {
        const content = header.closest('.dialog')?.querySelector('.dialog-body');
        if (!content) return false;
        const a = header.getBoundingClientRect(), b = content.getBoundingClientRect();
        return a.bottom > b.top + 1;
      });
      assert.equal(codexOverlap, false, `codex sticky header overlap at ${viewport.width}`);
      await game.page.setViewportSize(SMALL);
      await game.click('modal-codex-close');

      await openHudAction(game, 'btn-audio-settings');
      await game.page.setViewportSize(viewport);
      await assertSurface(game.page, viewport, 'audio');
      await game.page.setViewportSize(SMALL);
      await game.click('audio-close');
    }
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.city('city-001');
    await game.openAction('domestic', 'develop-farm');
    const state = game.state;
    const jiaxu = state.officers.find((officer) => officer.name === '贾诩');
    assert.ok(jiaxu, '贾诩 must exist in the campaign roster');
    const oldCity = state.cities.find((city) => city.id === jiaxu.cityId);
    if (oldCity) oldCity.stationedOfficers = oldCity.stationedOfficers.filter((id) => id !== jiaxu.id);
    jiaxu.cityId = 'city-001'; jiaxu.status = 'stationed'; jiaxu.factionId = 'faction-001';
    const capital = state.cities.find((city) => city.id === 'city-001');
    if (!capital.stationedOfficers.includes(jiaxu.id)) capital.stationedOfficers.push(jiaxu.id);
    for (const faction of state.factions) {
      const budget = computeFactionOrderBudget(state, faction.id);
      faction.orderCap = budget.orderCap;
      faction.commandsRemaining = budget.availableOrders;
    }
    await game.page.setViewportSize(SMALL);
    await game.click('btn-save-load');
    await game.fill('input-import-json', serializeSave(state));
    await game.click('btn-import-json');
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.city('city-001');
    await game.openAction('personnel', 'stationed-officers');
    await game.page.getByTestId(`roster-officer-${jiaxu.id}`).click();
    await game.get('officer-detail-card').waitFor({ state: 'visible' });
    await game.page.waitForFunction(() => { const img = document.querySelector('[data-testid="officer-detail-portrait"] img'); return img?.complete && img.naturalWidth > 0; });
    assert.equal(await game.get('officer-detail-close').count(), 0);
    await capture(game.page, '04-mobile-360-officer-jiaxu.png', 360, 780);
    await game.page.locator('.officer-stats').scrollIntoViewIfNeeded();
    await capture(game.page, '04b-mobile-360-officer-jiaxu-stats.png', 360, 780);
    await game.click('strategic-back');
    await game.click('btn-dock-close');
    await game.page.setViewportSize(SMALL);
    await game.click('btn-dashboard');
    await game.click('dashboard-tab-officers');
    await game.page.setViewportSize({ width: 360, height: 780 });
    const dashboardTabLines = await game.page.locator('[data-testid^="dashboard-tab-"]').evaluateAll((buttons) => buttons.map((button) => button.getClientRects().length));
    assert.deepEqual(dashboardTabLines, [1, 1, 1]);
    await game.page.locator('.dialog-body').evaluate((body) => { body.scrollTop = body.scrollHeight; });
    await capture(game.page, '05-mobile-360-dashboard-officers.png', 360, 780);
    await game.click('btn-close-dashboard');
    await game.city('city-001');
    await game.click('dock-domestic');
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.get('strategic-submenu').waitFor({ state: 'visible' });
    assert.equal(await game.attr('strategic-submenu', 'data-category'), 'domestic');
    await capture(game.page, '01-mobile-360-l2-domestic.png', 360, 780);
    await game.openAction('domestic', 'develop-farm');
    await game.page.setViewportSize({ width: 844, height: 390 });
    await game.openAction('military', 'expedition');
    await capture(game.page, '08-landscape-844-l3-expedition.png', 844, 390);
    await game.page.setViewportSize({ width: 1280, height: 720 });
    await game.page.keyboard.press('Escape');
    await game.click('hud-orders-help');
    await capture(game.page, '09-desktop-1280-l2-and-orders-help.png', 1280, 720);
  });
});

test(`v3.7 proof PNG unique checks (${browser})`, async (t) => {
  if (browser !== 'chromium' || !proofDir) return;
  const dimensions = new Map([
    ['01-mobile-360-l2-domestic.png', '360x780'], ['02-mobile-360-l3-expedition-enemy.png', '360x780'], ['03-mobile-360-l3-levy-2x2.png', '360x780'],
    ['04-mobile-360-officer-jiaxu.png', '360x780'], ['04b-mobile-360-officer-jiaxu-stats.png', '360x780'], ['05-mobile-360-dashboard-officers.png', '360x780'],
    ['06-mobile-360-prebattle-active-enemy.png', '360x780'], ['07-mobile-360-prebattle-defense-ai.png', '360x780'], ['07b-mobile-360-prebattle-pending.png', '360x780'],
    ['08-landscape-844-l3-expedition.png', '844x390'], ['09-desktop-1280-l2-and-orders-help.png', '1280x720'], ['10-mobile-360-tactical-battle.png', '360x780'],
  ]);
  const names = [...dimensions.keys()];
  const files = [];
  for (const name of names) {
    const bytes = await readFile(join(proofDir, name));
    const info = { name, size: (await stat(join(proofDir, name))).size, dimensions: `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, sha256: createHash('sha256').update(bytes).digest('hex') };
    assert.ok(info.size > 10_000);
    assert.equal(info.dimensions, dimensions.get(name));
    files.push(info);
  }
  assert.equal(new Set(files.map((item) => item.sha256)).size, 12);
  t.diagnostic(JSON.stringify(files));
});
