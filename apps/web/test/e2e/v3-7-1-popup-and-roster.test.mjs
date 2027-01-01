import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = resolve('research/rom-analysis/v3-7-1-proof');
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function capture(page, name, width, height) {
  if (browser !== 'chromium') return;
  await mkdir(proofDir, { recursive: true });
  const path = join(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  console.log(`${name} bytes=${bytes.length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, `${width}x${height}`);
}

async function inspectPopup(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-testid="result-card"]');
    const inspector = document.querySelector('.inspector');
    const hud = document.querySelector('.hud');
    const centerHit = (element) => { const r = element.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === element || element.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
    const rect = card.getBoundingClientRect(); const h = hud.getBoundingClientRect();
    return { bounds: rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      overflow: document.documentElement.scrollWidth > innerWidth,
      hudOverlap: rect.left < h.right && rect.right > h.left && rect.top < h.bottom && rect.bottom > h.top,
      inspectorZ: getComputedStyle(inspector).zIndex,
      hitTitle: centerHit(card.querySelector('.result-heading strong')),
      hitBody: centerHit(card.querySelector('.result-values')),
      hitDismiss: centerHit(card.querySelector('[data-testid=\"result-dismiss\"]')) };
  });
}

test(`v3.7.1 popup layering and prebattle roster (${browser})`, { timeout: 180_000 }, async (t) => {
  for (const [width, height, shot] of [[360,780,'01-mobile-360-search-result-popup.png'],[390,844,null],[844,390,'02-landscape-844-search-result-popup.png'],[1280,720,'03-desktop-1280-search-result-popup.png']]) {
    await harness.run(t, { width, height }, async (game) => {
      await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
      await game.city('city-001'); await game.openAction('personnel', 'search-city');
      await game.command('action-search-city', { type: 'searchCity', factionId: game.playerFactionId, cityId: 'city-001' });
      await game.get('result-card').waitFor({ state: 'visible' });
      const checks = await inspectPopup(game.page);
      assert.equal(checks.bounds, true); assert.equal(checks.overflow, false); assert.equal(checks.hudOverlap, false);
      assert.equal(checks.hitTitle, true); assert.equal(checks.hitBody, true); assert.equal(checks.hitDismiss, true);
      await game.page.keyboard.press('Escape');
      await game.get('result-card').waitFor({ state: 'detached' });
      assert.equal(await game.get('strategic-action').count(), 1, 'L3 drawer remains open after result dismissal');
      await game.openAction('domestic', 'develop-farm');
      await game.command('action-develop-farm', { type: 'developFarm', factionId: game.playerFactionId, cityId: 'city-001' });
      await game.get('result-card').waitFor({ state: 'visible' });
      assert.equal((await inspectPopup(game.page)).hitDismiss, true);
      await game.page.keyboard.press('Escape');
      await game.get('result-card').waitFor({ state: 'detached' });
    });
  }

  for (const [width, height, shot] of [[360,780,'04-mobile-360-prebattle-roster-toggle.png'],[1280,720,'05-desktop-1280-prebattle-roster-toggle.png']]) {
    await harness.run(t, { width, height }, async (game) => {
      await game.start('modernized', 33, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
      await game.city('city-001'); await game.openAction('military', 'expedition');
      await game.select('expedition-target', 'city-022'); await game.click('btn-open-formation');
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.text('staging-count'), '1 / 5');
      const reserve = game.page.locator('.staging-officer.is-reserve').first();
      assert.equal(await reserve.locator('.staging-fields').isVisible(), false);
      await game.get('staging-select-top5').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), String(Math.min(5, await game.page.locator('[data-testid^="staging-officer-check-"]').count())));
      await game.get('staging-select-commander-only').click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '1');
      await game.page.locator('[data-testid^="staging-officer-check-"][aria-pressed="false"]').first().click();
      assert.equal(await game.attr('staging-count', 'data-selected'), '2');
      const deployedNames = await game.page.locator('.staging-officer.is-deployed [data-testid^="staging-officer-check-"]').evaluateAll((els) => els.map((el) => [...el.querySelectorAll(':scope > span')].find((span) => span.querySelector('small'))?.childNodes[0]?.textContent?.trim()));
      const reserveNames = await game.page.locator('.staging-officer.is-reserve [data-testid^="staging-officer-check-"]').evaluateAll((els) => els.map((el) => [...el.querySelectorAll(':scope > span')].find((span) => span.querySelector('small'))?.childNodes[0]?.textContent?.trim()));
      if (shot) await capture(game.page, shot, width, height);
      await game.click('staging-confirm');
      await game.get('battle-round').waitFor({ state: 'visible' });
      const battleRoster = await game.page.locator('.battle-unit-strip').innerText();
      assert.equal(deployedNames.filter((name) => battleRoster.includes(name)).length, 2);
      assert.equal(reserveNames.filter((name) => battleRoster.includes(name)).length, 0);
    });
  }
});
