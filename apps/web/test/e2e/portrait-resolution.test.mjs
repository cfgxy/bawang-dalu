import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const requestedProofDir = process.env.PORTRAIT_PROOF_DIR;
const keepProofDir = requestedProofDir !== undefined;
const proofDir = keepProofDir ? resolve(requestedProofDir) : await mkdtemp(join(tmpdir(), 'portrait-resolution-'));
const screenshotNames = ['01-national-hover-and-panel.png', '02-single-engine-roster.png', '03-battle-portraits.png'];

async function assertLoaded(locator, expected) {
  await locator.evaluateAll((nodes) => Promise.all(nodes.map((node) => node.decode())));
  const rows = await locator.evaluateAll((nodes) => nodes.map((node) => ({
    tag: node.tagName.toLowerCase(), complete: node.complete, width: node.naturalWidth, height: node.naturalHeight,
    signature: node.dataset.portraitSig, source: node.dataset.portraitSrc, alt: node.alt,
  })));
  assert.equal(rows.length, expected);
  assert.ok(rows.every((row) => row.tag === 'img' && row.complete && row.width === 256 && row.height === 256), JSON.stringify(rows));
  assert.equal(new Set(rows.map(({ signature }) => signature)).size, expected);
  assert.ok(rows.every(({ alt, source }) => alt && source), JSON.stringify(rows));
  return rows;
}

async function assertNoFallback(page) {
  assert.equal(await page.locator('svg.officer-portrait[data-portrait-mode="svg"]').count(), 0);
}

async function hoverCity(game, cityId) {
  await game.city(cityId);
  const card = game.page.locator('.inspector .roster-chip');
  await card.first().waitFor({ state: 'visible' });
  return card;
}

async function takeShot(harness, game, name) {
  if (harness.browserName === 'chromium') await game.page.screenshot({ path: resolve(proofDir, name), animations: 'disabled' });
}

for (const browserName of process.env.PLAYWRIGHT_BROWSER ? [process.env.PLAYWRIGHT_BROWSER] : ['chromium', 'firefox']) {
  test(`portrait resolution ${browserName}: 24-city roster, battle portraits and fallback`, { timeout: 120_000 }, async (t) => {
    let harness;
    try {
      harness = await startHarness(browserName);
      await mkdir(proofDir, { recursive: true });
      await harness.run(t, SMALL, async (game) => {
        await game.start('modernized', 1);
        const nationalHover = await hoverCity(game, 'city-001');
        await assertLoaded(nationalHover.locator('img.officer-portrait'), 4);
        const nationalPanel = game.page.locator('.inspector .roster-chip img.officer-portrait');
        await assertLoaded(nationalPanel, 4);
        await assertNoFallback(game.page);
        await takeShot(harness, game, screenshotNames[0]);

        await game.click('roster-officer-officer-001');
        await assertLoaded(game.get('officer-detail-portrait').locator('img.officer-portrait'), 1);
        await game.click('officer-detail-close');
        await game.page.locator('.map-art').hover({ position: { x: 1, y: 100 } });

        await game.city('city-001');
        await game.openAction('personnel', 'stationed-officers');
        const stationedOfficer = game.page.locator('[data-testid^="roster-officer-"]').first();
        await stationedOfficer.click();
        await game.get('officer-detail-card').waitFor({ state: 'visible' });
        assert.equal(await game.get('officer-detail-close').count(), 0);
        await game.click('strategic-back');
        await game.get('strategic-action').waitFor({ state: 'visible' });
        await game.click('btn-dock-close');

        const rosterHover = await hoverCity(game, 'city-002');
        const rosterCount = game.state.officers.filter(({ cityId }) => cityId === 'city-002').length;
        await assertLoaded(rosterHover.locator('img.officer-portrait'), rosterCount);
        await assertLoaded(game.page.locator('.inspector .roster-chip img.officer-portrait'), rosterCount);
        await assertNoFallback(game.page);
        await takeShot(harness, game, screenshotNames[1]);

        await game.click('btn-dashboard');
        await game.click('dashboard-tab-officers');
        const allOfficers = game.page.locator('.officer-card img.officer-portrait');
        for (let index = 0; index < 96; index += 3) await allOfficers.nth(index).scrollIntoViewIfNeeded();
        await allOfficers.last().scrollIntoViewIfNeeded();
        await assertLoaded(allOfficers, 96);
        await game.click('btn-close-dashboard');
        await game.page.locator('.map-art').hover({ position: { x: 1, y: 100 } });
        const edge = game.state.edges.find(({ from, to }) => (from === 'city-001' || to === 'city-001') && game.state.cities.find(({ id }) => id === (from === 'city-001' ? to : from))?.factionId !== game.playerFactionId);
        assert.ok(edge, 'city-001 must have a real adjacent enemy city');
        const targetCityId = edge.from === 'city-001' ? edge.to : edge.from;
        const commander = game.state.officers.find(({ cityId, troops }) => cityId === 'city-001' && troops > 0);
        assert.ok(commander, 'city-001 must have a field commander');
        await game.expedition('city-001', targetCityId, commander.id, Math.min(100, commander.troops));
        assert.equal(game.state.phase, 'battle');
        const battlePortraits = game.page.locator('.battle-unit-strip img.officer-portrait');
        assert.ok(await battlePortraits.count() >= 1, `battle unit strip must render officer portraits (${await game.page.locator('.battle-unit-strip').count()} strips, ${await game.page.locator('.battle-unit-strip').innerText().catch(() => '')})`);
        const battleRows = await battlePortraits.evaluateAll((nodes) => nodes.map((node) => ({ complete: node.complete, width: node.naturalWidth, height: node.naturalHeight, signature: node.dataset.portraitSig })));
        assert.ok(battleRows.every((row) => row.complete && row.width === 256 && row.height === 256), JSON.stringify(battleRows));
        assert.equal(new Set(battleRows.map(({ signature }) => signature)).size, battleRows.length);
        await assertNoFallback(game.page);
        await takeShot(harness, game, screenshotNames[2]);
      });

      await harness.run(t, SMALL, async (game) => {
        await game.page.route('**/portraits/officer-001.webp', (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: 'invalid-webp' }));
        await game.start('modernized', 1);
        await game.page.locator('svg.officer-portrait[data-officer-id="officer-001"][data-portrait-mode="svg"]').waitFor();
        assert.ok(await game.page.locator('svg.officer-portrait[data-portrait-mode="svg"]').count() >= 1);
      });
      if (browserName === 'chromium') {
        const records = [];
        for (const name of screenshotNames) {
          const path = resolve(proofDir, name);
          const bytes = await stat(path);
          const sha256 = createHash('sha256').update(await readFile(path)).digest('hex');
          assert.ok(bytes.size > 10_000, `${name} has ${bytes.size} bytes`);
          records.push(sha256);
          t.diagnostic(`${name} bytes=${bytes.size} sha256=${sha256}`);
        }
        assert.equal(new Set(records).size, screenshotNames.length);
      }
    } finally {
      try {
        await harness?.close();
      } finally {
        if (!keepProofDir) await rm(proofDir, { recursive: true, force: true });
      }
    }
  });
}
