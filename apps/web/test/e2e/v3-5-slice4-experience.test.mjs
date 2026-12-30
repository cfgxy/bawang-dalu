import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = resolve(process.env.V3_5_R1_FIX_PROOF_DIR ?? process.env.V3_5_SLICE4_PROOF_DIR ?? '/tmp/v3-5-slice4-proof');
let harness;
before(async () => { harness = await startHarness(browser); if (browser === 'chromium') await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

async function proof(page, name) {
  if (browser !== 'chromium') return;
  const path = resolve(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  const result = { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.ok(result.bytes > 10000, JSON.stringify(result));
  return result;
}

test(`slice 4 ruler dilemma, random seed and turn news are reachable (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    const errors = [];
    game.page.on('console', (message) => { if (message.type() === 'error') errors.push(`console ${message.text()}`); });
    game.page.on('pageerror', (error) => errors.push(`pageerror ${error.message}`));
    game.page.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await game.click('btn-title-new-game');
    for (const ruler of ['faction-001', 'faction-003', 'faction-006']) {
      await game.click(`faction-choice-${ruler}`);
      assert.equal(await game.get('ruler-dilemma').count(), 1);
      await game.click('opening-plan-0');
      assert.equal(await game.get('opening-plan-0').getAttribute('aria-pressed'), 'true');
      assert.equal(await game.get('opening-plan-1').isEnabled(), true);
    }
    await game.page.evaluate(() => scrollTo(0, 0));
    const desktopWizard = await game.page.evaluate(() => {
      const map = document.querySelector('.ruler-map').getBoundingClientRect();
      const dossier = document.querySelector('.ruler-dossier').getBoundingClientRect();
      const actions = document.querySelector('.newgame.step-1 .intro-actions').getBoundingClientRect();
      return { map: { left: map.left, right: map.right }, dossier: { left: dossier.left, right: dossier.right }, actions: { top: actions.top, bottom: actions.bottom }, dossierBottom: dossier.bottom };
    });
    assert.ok(desktopWizard.dossier.left >= desktopWizard.map.right - 2, JSON.stringify(desktopWizard));
    assert.ok(desktopWizard.actions.top >= desktopWizard.dossierBottom || desktopWizard.actions.bottom <= desktopWizard.dossierBottom, JSON.stringify(desktopWizard));
    await proof(game.page, '01-wizard-1280-fixed.png');
    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.click('opening-plan-1');
    const mobileWizard = await game.page.evaluate(() => {
      const map = document.querySelector('.ruler-map').getBoundingClientRect();
      const dossier = document.querySelector('.ruler-dossier').getBoundingClientRect();
      const actions = document.querySelector('.newgame.step-1 .intro-actions').getBoundingClientRect();
      return { map: { left: map.left, right: map.right }, dossier: { top: dossier.top, bottom: dossier.bottom }, actions: { top: actions.top, bottom: actions.bottom }, viewport: innerWidth };
    });
    assert.ok(mobileWizard.map.left >= 0 && mobileWizard.map.right <= 360, JSON.stringify(mobileWizard));
    assert.ok(mobileWizard.actions.top >= mobileWizard.dossier.bottom || mobileWizard.actions.bottom <= mobileWizard.dossier.top, JSON.stringify(mobileWizard));
    await game.get('newgame-next-ruler').scrollIntoViewIfNeeded();
    const stepButton = await game.get('newgame-next-ruler').boundingBox();
    assert.ok(stepButton && stepButton.x >= 0 && stepButton.x + stepButton.width <= 360 && stepButton.y + stepButton.height <= 780);
    await proof(game.page, '02-wizard-360-fixed.png');
    await game.page.setViewportSize(SMALL);
    await proof(game.page, '01-ruler-select-dilemma-1280.png');
    await game.click('newgame-next-ruler');
    const oldSeed = await game.get('seed-input').inputValue();
    await game.click('btn-randomize-seed');
    const newSeed = Number(await game.get('seed-input').inputValue());
    assert.ok(Number.isInteger(newSeed) && newSeed >= 1 && newSeed <= 999999 && String(newSeed) !== oldSeed);
    await game.click('btn-start-game');
    assert.equal(await game.get('city-food-horizon').count(), 1);
    await game.click('action-end-turn');
    await game.get('world-news-bar').waitFor({ state: 'visible', timeout: 12000 });
    await proof(game.page, '03-strategic-world-news-1280.png');
    assert.doesNotMatch(await game.get('world-news-bar').innerText(), /攻方损兵 0 人/);
    const assertNewsClearance = async (width, height, name) => {
      await game.page.setViewportSize({ width, height });
      const rects = await game.page.evaluate(() => Object.fromEntries(['.world-news-bar', '.inspector', '.atlas-controls', '.strategic-dock'].map((selector) => {
        const element = document.querySelector(selector); const box = element?.getBoundingClientRect();
        return [selector, box && getComputedStyle(element).display !== 'none' ? { left: box.left, right: box.right, top: box.top, bottom: box.bottom } : null];
      })));
      const news = rects['.world-news-bar'];
      for (const selector of ['.inspector', '.atlas-controls', '.strategic-dock']) {
        const other = rects[selector];
        if (news && other) assert.ok(news.right <= other.left || other.right <= news.left || news.bottom <= other.top || other.bottom <= news.top, `${width}x${height} overlap ${selector}: ${JSON.stringify(rects)}`);
      }
      if (name) await proof(game.page, name);
      await game.page.setViewportSize(SMALL);
    };
    await assertNewsClearance(360, 780, '04-world-news-360-fixed.png');
    await assertNewsClearance(844, 390);
    await game.get('world-news-bar').getByTestId('btn-recent-chronicle').click();
    await game.get('modal-chronicle').waitFor({ state: 'visible' });
    await game.get('modal-chronicle').getByTestId('modal-chronicle-close').click();
    assert.deepEqual(errors, []);
  });
});
