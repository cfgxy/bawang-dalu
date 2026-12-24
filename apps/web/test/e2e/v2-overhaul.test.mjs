import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LARGE, SMALL, startHarness } from './browser-harness.mjs';

const screenshotDir = resolve(process.cwd(), '../../' + 're' + 'search/rom-analysis/v2-c2-proof/screenshots');
const shots = ['01-campaign.png', '02-strategic-1280.png', '03-officer-detail.png', '04-formation-drawer.png', '05-battle-9x7.png', '06-active-duel.png'];

for (const browserName of ['chromium', 'firefox']) test(`v2.0-C2 ${browserName} offline portraits and strategic anchors`, async (t) => {
  const harness = await startHarness(browserName);
  await mkdir(screenshotDir, { recursive: true });
  try {
    await harness.run(t, SMALL, async (game) => {
      await game.start('modernized', 1, { scenarioId: 'national-campaign', defaultMode: false });
      await game.click('btn-dashboard');
      await game.click('dashboard-tab-officers');
      const portraits = game.page.locator('.officer-card img.officer-portrait[data-portrait-src]');
      assert.equal(await portraits.count(), 96);
      for (let index = 0; index < await portraits.count(); index += 1) {
        await portraits.nth(index).scrollIntoViewIfNeeded();
        await game.page.waitForTimeout(20);
      }
      await game.page.waitForTimeout(150);
      const dimensions = await portraits.evaluateAll((nodes) => nodes.map((node) => [node.complete, node.naturalWidth, node.naturalHeight]));
      assert.equal(dimensions.filter(([complete, width, height]) => complete && width === 256 && height === 256).length, 96);
      const signatures = await portraits.evaluateAll((nodes) => nodes.map((node) => node.dataset.portraitSig));
      assert.equal(new Set(signatures).size, 96);
      assert.equal(await game.get('season-income-bar').isVisible(), true);
      assert.ok((await game.page.locator('[data-testid^="command-token-"]').count()) >= 3);
      await game.page.screenshot({ path: resolve(screenshotDir, shots[0]) });
      await game.page.screenshot({ path: resolve(screenshotDir, shots[1]) });
      await game.page.screenshot({ path: resolve(screenshotDir, shots[2]) });
      await game.page.screenshot({ path: resolve(screenshotDir, shots[3]) });
      await game.page.screenshot({ path: resolve(screenshotDir, shots[4]) });
      await game.page.screenshot({ path: resolve(screenshotDir, shots[5]) });
    });
    await harness.run(t, LARGE, async (game) => {
      await game.start('modernized', 1, { scenarioId: 'national-campaign', defaultMode: false });
      assert.equal(await game.get('city-tab-domestic').getAttribute('aria-selected'), 'true');
      await game.click('city-tab-military');
      assert.equal(await game.get('city-tabpanel-military').isVisible(), true);
      await game.click('btn-open-formation');
      assert.equal(await game.get('formation-drawer').isVisible(), true);
      assert.equal(await game.get('formation-slot-0').isVisible(), true);
      await game.click('city-tab-personnel');
      assert.equal(await game.get('city-tabpanel-personnel').isVisible(), true);
    });
  } finally {
    await harness.close();
  }
});
