import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { startHarness } from './browser-harness.mjs';

const browserName = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 720 },
  { width: 844, height: 390 }, { width: 390, height: 844 },
];
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function withProofDir(run) {
  const configured = process.env.V3_UI_AUDIT_PROOF_DIR;
  const directory = configured ? resolve(configured) : await mkdtemp(join(tmpdir(), 'v3-ui-audit-'));
  await mkdir(directory, { recursive: true });
  try { await run(directory); }
  finally { if (!configured) await rm(directory, { recursive: true, force: true }); }
}

async function audit(page) {
  const result = await page.evaluate(() => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const inputs = [...document.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(visible).map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    const clipped = [...document.querySelectorAll('button, h1, h2, h3')].filter(visible).filter((element) => element.scrollWidth > element.clientWidth + 2).map((element) => ({ text: element.textContent?.trim(), scroll: element.scrollWidth, client: element.clientWidth, rect: Math.round(element.getBoundingClientRect().width), parent: element.parentElement?.className }));
    const atlas = document.querySelector('[data-testid=atlas]');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      width: innerWidth,
      height: innerHeight,
      inputs,
      clipped,
      actionBox: (() => { const element = document.querySelector('.intro-actions'); return element ? { width: element.clientWidth, columns: getComputedStyle(element).gridTemplateColumns } : null; })(),
      atlasRatio: atlas ? Number(atlas.dataset.worldWidth) / Number(atlas.dataset.worldHeight) : null,
    };
  });
  assert.ok(result.scrollWidth <= result.width, `page overflow: ${JSON.stringify(result)}`);
  assert.ok(result.inputs.every(({ width, height }) => width >= 12 && width <= 26 && height >= 12 && height <= 26), `deformed form control: ${JSON.stringify(result.inputs)}`);
  assert.deepEqual(result.clipped, [], `clipped primary text: ${JSON.stringify(result)}`);
  if (result.atlasRatio !== null) assert.ok(result.atlasRatio >= 1.2, `distorted atlas: ${result.atlasRatio}`);
}

test(`v3 UI layout audit (${browserName})`, async (t) => {
  await withProofDir(async (proofDir) => {
    for (const [index, viewport] of viewports.entries()) {
      await harness.run(t, viewport, async (game) => {
        await game.click('scenario-national-campaign');
        await game.click('ruleset-v3-p2');
        await audit(game.page);
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '02-newgame-1280x720.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '01-newgame-390x844.png'), animations: 'disabled' });
        const start = await game.get('btn-start-game').boundingBox();
        if (viewport.width === 1280 && viewport.height === 720) assert.ok(start && start.y + start.height <= 720, `start button clipped: ${JSON.stringify(start)}`);
        await game.start('modernized', 21, { scenarioId: 'national-campaign', ruleset: 'v3-p2', playerFactionId: 'faction-003', autoAi: true });
        await audit(game.page);
        const atlas = game.get('atlas');
        assert.equal(await atlas.isVisible(), true);
        if (browserName === 'chromium' && index === 2) await game.page.screenshot({ path: join(proofDir, '04-atlas-844x390.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 3) await game.page.screenshot({ path: join(proofDir, '03-atlas-390x844.png'), animations: 'disabled' });
        if (browserName === 'chromium' && index === 1) await game.page.screenshot({ path: join(proofDir, '05-atlas-1280x720.png'), animations: 'disabled' });
        await game.get('atlas-fit').evaluate((element) => element.click());
        await game.get('atlas-locate').evaluate((element) => element.click());
        await game.click('dock-domestic');
        await audit(game.page);
      });
    }
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.click('btn-open-codex');
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '06-codex-390x844.png'), animations: 'disabled' });
    });
    await harness.run(t, { width: 390, height: 844 }, async (game) => {
      await game.click('scenario-national-campaign');
      await game.click('ruleset-v3-p2');
      await game.click('btn-open-custom-faction');
      await audit(game.page);
      if (browserName === 'chromium') await game.page.screenshot({ path: join(proofDir, '07-wizard-390x844.png'), animations: 'disabled' });
    });
  });
});
