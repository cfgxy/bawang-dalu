import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { SMALL, startHarness } from './browser-harness.mjs';
import { previewCommand } from '@bawang-dalu/core-sim';

const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

test(`v3-p1 battle canvas fire metadata and wind controls (${browser})`, async (t) => {
  const configuredDir = process.env.V3_P1_PROOF_DIR ?? process.env.V3_STRATEGIC_PROOF_DIR;
  const keep = Boolean(configuredDir);
  const proofDir = configuredDir ? resolve(configuredDir) : await mkdtemp(join(tmpdir(), 'v3-p1-battle-'));
  await mkdir(proofDir, { recursive: true });
  try {
    const shot = join(proofDir, '03-v3-battle-chaisang-fire-1280.png');
    const enterBattle = async (game, officerId) => {
      await game.start('modernized', 2, { scenarioId: 'national-campaign', playerFactionId: 'faction-003', ruleset: 'v3-p1', autoAi: true });
      await game.city('city-009');
      await game.click('dock-military');
      await game.select('input-target-city', 'city-012');
      await game.select('input-officer', officerId);
      await game.fill('input-amount', '100');
      await game.click('btn-open-formation');
      assert.equal(await game.get('formation-drawer').isVisible(), true);
      const preview = game.get('battle-map-preview-city-012');
      assert.equal(await preview.count(), 1, `formation preview count; target=${await game.get('input-target-city').inputValue()} rules=${await game.page.locator('.shell').getAttribute('data-ruleset')} scenario=${await game.page.locator('.shell').getAttribute('data-scenario')}`);
      assert.equal(await preview.isVisible(), true);
      const previewPixels = await preview.evaluate((canvas) => {
        const ctx = canvas.getContext('2d');
        return [...ctx.getImageData(0, 0, canvas.width, canvas.height).data].filter((value, index) => index % 4 !== 3 && value !== 0).length;
      });
      assert.ok(previewPixels > 1000, `formation map should contain painted terrain (${previewPixels})`);
      await game.click('btn-close-formation');
      await game.command('action-dispatch-expedition', { type: 'dispatchExpedition', factionId: game.playerFactionId, sourceCityId: 'city-009', targetCityId: 'city-012', commanderId: officerId, troops: 100 });
    };
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-021');
      assert.equal(await game.get('battle-map-city-012').isVisible(), true);
      const water = game.state.battle.tiles.map((candidate) => ({ candidate, command: { type: 'battleQuenchWater', unitId: game.state.battle.units[0].id, x: candidate.x, y: candidate.y } }))
        .find(({ command }) => previewCommand(game.state, command).valid);
      assert.ok(water, 'seed 2 should allow prewetting a dry target tile');
      await game.click('action-water-quench');
      assert.equal(await game.attr('action-water-quench', 'aria-pressed'), 'true');
      await game.click(`tile-btn-${water.candidate.x}-${water.candidate.y}`);
      assert.equal(await game.attr(`tile-btn-${water.candidate.x}-${water.candidate.y}`, 'data-state'), 'wet');
    });
    await harness.run(t, SMALL, async (game) => {
      await enterBattle(game, 'officer-022');
      assert.equal(await game.get('battle-map-city-012').isVisible(), true);
      assert.equal(await game.get('battle-board-9x7').locator('button').count(), 63);
      for (const id of ['wind-now', 'wind-next', 'supply-left', 'supply-next-cost', 'fire-risk-attacker', 'fire-risk-defender', 'action-wind', 'action-water-quench', 'action-douse']) assert.equal(await game.get(id).isVisible(), true, id);
      const boardBox = await game.get('battle-map-city-012').boundingBox();
      const inspectorBox = await game.get('inspector-panel').boundingBox();
      assert.ok(boardBox.x + boardBox.width <= inspectorBox.x + 1, `board right ${boardBox.x + boardBox.width} overlaps inspector x ${inspectorBox.x}`);
      for (const id of ['action-water-quench', 'action-douse']) {
        const box = await game.get(id).boundingBox();
        assert.ok(box.y + box.height <= await game.page.evaluate(() => innerHeight), `${id} must fit in viewport`);
      }
      assert.equal(await game.get('battle-gate-hp').count(), 0, 'Chaisang has no gate durability summary');
      assert.equal(await game.page.locator('.tile-caption').count(), 0, 'no gate captions on Chaisang map');
      assert.ok((await game.get('wind-override').count()) <= 1);
      const tile = game.get('tile-btn-2-3');
      assert.equal(await tile.getAttribute('data-fuel') !== null, true);
      assert.equal(await tile.getAttribute('data-state') !== null, true);
      await game.select('battle-input-tactic', 'tactic-fire');
      const fireTarget = game.page.locator('[data-testid^="tile-btn-"]:not([disabled])').first();
      assert.ok(await fireTarget.count(), 'a legal empty or enemy fuel tile should be available for fire tactic');
      await fireTarget.click();
      assert.equal(await game.page.locator('[data-testid^="tile-btn-"][data-state="burning"]').count() > 0, true, 'seed 2 fire tactic should start a fire on a legal target');
      assert.ok((await game.get('wind-override').count()) <= 1);
      await game.page.screenshot({ path: shot, animations: 'disabled' });
      const digestBefore = await game.digest();
      if (await game.get('skip-fx').count()) {
        await game.click('skip-fx');
        assert.equal(await game.digest(), digestBefore, 'skip-fx must not issue a simulation command');
      }
    });
    const bytes = await readFile(shot);
    assert.ok((await stat(shot)).size > 10000);
    t.diagnostic(`battle screenshot bytes=${bytes.length} sha256=${createHash('sha256').update(bytes).digest('hex')}`);
  } finally {
    if (!keep) await rm(proofDir, { recursive: true, force: true });
  }
});
