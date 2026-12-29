import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
const proofDir = resolve(process.env.V3_5_SLICE3_PROOF_DIR ?? '/tmp/v3-5-slice3-proof');
let harness;
before(async () => { harness = await startHarness(browser); if (browser === 'chromium') await mkdir(proofDir, { recursive: true }); });
after(async () => { await harness?.close(); });

async function proof(page, name) {
  if (browser !== 'chromium') return;
  const path = resolve(proofDir, name);
  await page.screenshot({ path, animations: 'disabled' });
  const bytes = await readFile(path);
  const record = { path, bytes: (await stat(path)).size, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.ok(record.bytes > 10000, JSON.stringify(record));
  return record;
}

test(`slice 3 audio controls persist and mobile capital opens centered (${browser})`, { timeout: 60_000 }, async (t) => {
  await harness.run(t, SMALL, async (game) => {
    const responses = [];
    game.page.on('response', (response) => responses.push({ url: response.url(), status: response.status() }));
    assert.equal(await game.page.locator('link[rel="icon"]').getAttribute('href'), './favicon.svg');
    const favicon = await game.page.request.get(new URL('./favicon.svg', game.page.url()).href);
    assert.equal(favicon.status(), 200, 'favicon.svg must load without a 404');

    await game.page.setViewportSize({ width: 360, height: 780 });
    await game.start('modernized', 1, { scenarioId: 'national-campaign', playerFactionId: 'faction-001', autoAi: false });
    const capital = game.get('city-btn-city-001');
    await capital.waitFor({ state: 'visible' });
    const box = await capital.boundingBox();
    assert.ok(box && box.x >= 0 && box.y >= 40 && box.x + box.width <= 360 && box.y + box.height <= 760, `Xuchang must open fully visible without Locate, got ${JSON.stringify(box)}`);
    await proof(game.page, '01-mobile-360-xuchang-centered.png');
    await capital.click();
    assert.equal(await capital.getAttribute('aria-pressed'), 'true', 'visible Xuchang remains selectable');

    await game.page.setViewportSize(SMALL);
    await game.click('btn-audio-settings');
    await game.get('modal-audio').waitFor({ state: 'visible' });
    await proof(game.page, '02-desktop-audio-modal-1280.png');
    await game.get('audio-bgm-toggle').uncheck();
    await game.get('audio-sfx-toggle').uncheck();
    await game.get('audio-sfx-toggle').check();
    await game.get('audio-bgm-volume').fill('32');
    await game.get('audio-sfx-volume').fill('81');
    assert.equal(await game.page.evaluate(() => localStorage.getItem('kyushu:audio:bgm-enabled')), 'false');
    assert.equal(await game.page.evaluate(() => localStorage.getItem('kyushu:audio:sfx-enabled')), 'true');
    assert.equal(await game.page.evaluate(() => localStorage.getItem('kyushu:audio:bgm-volume')), '0.32');
    assert.equal(await game.page.evaluate(() => localStorage.getItem('kyushu:audio:sfx-volume')), '0.81');
    await game.click('audio-close');
    await game.click('btn-audio-mute');
    assert.equal(await game.attr('btn-audio-mute', 'aria-pressed'), 'true');
    assert.equal(await game.attr('btn-audio-mute', 'data-muted'), 'true');
    await game.page.reload();
    await game.click('title-audio-settings');
    assert.equal(await game.get('audio-bgm-toggle').isChecked(), false);
    assert.equal(await game.get('audio-sfx-toggle').isChecked(), true);
    assert.equal(await game.get('audio-bgm-volume').inputValue(), '32');
    assert.equal(await game.get('audio-sfx-volume').inputValue(), '81');
    assert.equal(await game.get('audio-master-toggle').isChecked(), true);
    await game.click('audio-close');
    assert.ok(responses.every(({ status }) => status < 400), JSON.stringify(responses.filter(({ status }) => status >= 400)));
  });
});
